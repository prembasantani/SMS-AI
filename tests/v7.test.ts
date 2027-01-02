import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { SQLiteDatabase } from './shims/expo-sqlite';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import {
  CASH_ACCOUNT_KEY,
  computeMonthNet,
  computePortfolioSummary,
  computeSectionTotals,
  summarize,
} from '../src/db/ledger';
import { buildParserReport } from '../src/db/report';
import * as repo from '../src/db/repo';
import { MIGRATIONS } from '../src/db/schema';
import { importMessages } from '../src/db/sync';
import { APP_NAME, BRAND, logoContrast, resolveMarkColors } from '../src/ui/brand/logo';

const ROOT = join(__dirname, '..');
const DAY = 86_400_000;

async function freshDb(): Promise<SQLiteDatabase> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
  return d;
}

describe('v7 Pawket rename & update identity', () => {
  it('exposes Pawket in user-facing config/report while keeping com.prem.khata update identity unchanged', async () => {
    expect(APP_NAME).toBe('Pawket');
    const appJson = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8'));
    expect(appJson.expo.name).toBe('Pawket');
    expect(appJson.expo.web.name).toBe('Pawket');
    expect(appJson.expo.web.shortName).toBe('Pawket');
    expect(appJson.expo.android.package).toBe('com.prem.khata');
    expect(appJson.expo.slug).toBe('sms-ai');

    const workflow = readFileSync(join(ROOT, '.github/workflows/build-apk.yml'), 'utf8');
    expect(workflow).toContain('--title "Pawket ${KHATA_VERSION_NAME}"');

    await freshDb();
    const report = await buildParserReport();
    expect(report.startsWith('Pawket parser report\n')).toBe(true);
  });
});

describe('v7 append-only audit log (Migration #5)', () => {
  it('upgrades a v4 DB cleanly, logs balance/txn/cash edits, preserves history across re-sync, and excludes audit rows from totals', async () => {
    const d = new SQLiteDatabase();
    for (let i = 0; i < 4; i++) await d.execAsync(MIGRATIONS[i]);
    await d.execAsync('PRAGMA user_version = 4');
    await migrate(d as unknown as Db);
    __setDbForTests(d as unknown as Db);

    const t0 = Date.UTC(2027, 0, 2, 10, 0);
    await importMessages(
      [
        {
          id: 'b1',
          address: 'VK-HDFCBK',
          body: 'Rs.1,122.00 debited from A/c XX4321 on 02-01-27 to ZOMATO (UPI Ref 123456789001). Avl Bal Rs.234.00',
          date: t0,
          box: 'inbox',
          read: true,
        },
      ],
      'device',
    );

    const accts = await repo.listAccounts();
    expect(accts.length).toBe(1);
    const key = accts[0].key;

    // Ordinary sync must never fabricate audit rows.
    expect(await repo.listAuditForAccount(key)).toHaveLength(0);

    // Balance set -> update -> clear all append without deleting earlier entries.
    await repo.setUserBalance(key, 412_00, t0 + 1000);
    await repo.setUserBalance(key, 500_00, t0 + 2000);
    await repo.clearUserBalance(key);

    const txns = await repo.statement(key, 10);
    expect(txns.length).toBe(1);
    await repo.saveTxnEdits(txns[0].id, {
      categoryId: 'entertainment',
      excluded: true,
    });

    const hist = await repo.listAuditForAccount(key);
    const kinds = hist.map((h) => h.kind);
    expect(kinds).toContain('balance_update');
    expect(kinds).toContain('balance_clear');
    expect(kinds).toContain('txn_category');
    expect(kinds).toContain('txn_excluded');
    expect(hist.length).toBe(5);

    // Cash create -> edit -> delete logged separately.
    const cid = await repo.saveCash({ direction: 'debit', amountPaise: 100_00, categoryId: 'food', note: 'Lunch', occurredAt: t0 + 5000 });
    await repo.saveCash({ direction: 'debit', amountPaise: 150_00, categoryId: 'food', note: 'Lunch', occurredAt: t0 + 5000 }, cid);
    await repo.deleteCash(cid);
    const cashHist = await repo.listAuditForAccount(CASH_ACCOUNT_KEY);
    expect(cashHist.map((h) => h.kind)).toEqual(['cash_delete', 'cash_edit', 'cash_create']);
    expect(cashHist.find((h) => h.kind === 'cash_edit')).toMatchObject({ before_paise: 100_00, after_paise: 150_00 });

    // Re-import / re-sync keeps audit rows intact.
    await importMessages(
      [
        {
          id: 'b2',
          address: 'VK-HDFCBK',
          body: 'Rs.100.00 debited from A/c XX4321 on 02-01-27 to SWIGGY (UPI Ref 123456789002).',
          date: t0 + DAY,
          box: 'inbox',
          read: true,
        },
      ],
      'device',
    );
    expect((await repo.listAuditForAccount(key)).length).toBe(5);

    // Audit rows never inflate spend/income counts or balances.
    const ledger = await repo.ledgerBetween(t0 - DAY, t0 + 2 * DAY);
    expect(ledger.length).toBe(2); // only b1 (excluded) and b2
    const sum = summarize(ledger);
    expect(sum.spentPaise).toBe(100_00);
    expect(sum.incomePaise).toBe(0);
  });
});

describe('v7 monthly net movement reconciliation', () => {
  it('reconciles Opening ₹234 + Received ₹1,300 − Spent ₹1,122 = Closing ₹412 with Net +₹178', () => {
    const res = computeMonthNet(234_00, 412_00, 1_122_00, 1_300_00);
    expect(res).toEqual({ netPaise: 178_00, reconciled: true, adjustmentPaise: null });
  });

  it('flags an adjustment note when manual balance edits or transfers shift closing balance', () => {
    const res = computeMonthNet(234_00, 500_00, 1_122_00, 1_300_00);
    expect(res).toEqual({ netPaise: 178_00, reconciled: false, adjustmentPaise: 88_00 });
  });
});

describe('v7 credit card liabilities (never assets)', () => {
  it('keeps card available limits out of assets and never nets liabilities across cards', () => {
    const items = [
      { kind: 'bank' as const, balancePaise: 10_000_00 },
      { kind: 'credit_card' as const, balancePaise: 80_000_00, outstandingPaise: 20_000_00, liabilityKind: 'limit' as const },
      { kind: 'credit_card' as const, balancePaise: 1_05_000_00, outstandingPaise: 0, liabilityKind: 'limit' as const },
      { kind: 'credit_card' as const, balancePaise: 50_000_00, outstandingPaise: null, liabilityKind: 'unknown' as const }, // unknown outstanding
      { kind: 'loan' as const, balancePaise: 15_000_00 },
    ];
    expect(computePortfolioSummary(items)).toEqual({
      totalAssetsPaise: 10_000_00,
      totalLiabilitiesPaise: 35_000_00, // 20k owed + 15k loan
      netWorthPaise: -25_000_00,
      accountsWithoutBalance: 1, // unknown-outstanding card
      estimatedAccountCount: 0,
      unknownLiabilityCount: 1,
      liabilitiesPartial: true,
      hasStatementDueFallback: false,
    });
    expect(computeSectionTotals(items)).toEqual({
      bankPaise: 10_000_00,
      cardOwedPaise: 20_000_00,
      cardUnknownCount: 1,
      cardHasStatementDueFallback: false,
      loanOwedPaise: 15_000_00,
      walletPaise: null,
    });
  });
});

describe('v7 exact source message navigation', () => {
  it('resolves exact message windows past page 1 for repeated opens from the same thread', async () => {
    await freshDb();
    const base = Date.UTC(2027, 0, 2, 12, 0);
    const msgs = Array.from({ length: 140 }, (_, i) => ({
      id: `src${i}`,
      address: 'VM-HDFCBK',
      body: `Rs.${100 + i}.00 debited from A/c XX4321 on 02-01-27 to MERCHANT${i} (UPI Ref 90000000${String(i).padStart(4, '0')}).`,
      date: base - i * 60_000,
      box: 'inbox' as const,
      read: true,
    }));
    await importMessages(msgs, 'device');
    const txns = await repo.statement('hdfc:bank:4321', 200);
    expect(txns.length).toBe(140);
    const oldTxn = txns[txns.length - 1];
    const recentTxn = txns[0];
    expect(oldTxn.message_id).toBeTruthy();
    expect(oldTxn.thread_key).toBeTruthy();
    const neededOld = await repo.messageWindowForTarget(oldTxn.thread_key!, oldTxn.message_id!, 100);
    expect(neededOld).toBeGreaterThanOrEqual(140);
    const loadedOld = await repo.listMessages(oldTxn.thread_key!, neededOld);
    expect(loadedOld.some((m) => m.id === oldTxn.message_id)).toBe(true);
    expect(loadedOld.some((m) => m.id === recentTxn.message_id)).toBe(true);
  });
});

describe('v7 rupee-logo contrast', () => {
  it('guarantees >= 4.5:1 glyph-vs-bubble contrast on light, dark, and inverted inputs', () => {
    const cases = [
      { bubble: BRAND.paper, glyph: BRAND.ink, dot: BRAND.marigold, ring: BRAND.ink },
      { bubble: BRAND.ink, glyph: BRAND.ink, dot: BRAND.marigold, ring: BRAND.ink }, // bad caller input auto-fixed!
      { bubble: BRAND.ink, glyph: '#000000', dot: BRAND.marigold, ring: BRAND.marigold },
      { bubble: '#FFFFFF', glyph: '#EEEEEE', dot: BRAND.marigold, ring: BRAND.paper },
      { bubble: '#000000', glyph: '#111111', dot: BRAND.marigold, ring: '#000000' },
    ];
    for (const c of cases) {
      const safe = resolveMarkColors(c);
      expect(logoContrast(safe.glyph, safe.bubble)).toBeGreaterThanOrEqual(4.5);
      expect(logoContrast(safe.ring, safe.dot)).toBeGreaterThanOrEqual(1.8);
    }

    // Verify generated brand SVG assets keep dark-forest rupee on warm-paper bubble (>= 4.5:1).
    for (const file of ['icon.svg', 'logo.svg', 'adaptive-foreground.svg', 'splash-icon.svg', 'favicon.svg']) {
      const svg = readFileSync(join(ROOT, 'tools/brand', file), 'utf8');
      expect(svg).toContain(`fill="${BRAND.paper}"`);
      expect(svg).toContain(`stroke="${BRAND.ink}"`);
      expect(logoContrast(BRAND.ink, BRAND.paper)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

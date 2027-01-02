import { describe, expect, it } from 'vitest';

import { SQLiteDatabase } from './shims/expo-sqlite';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import {
  buildAccountTimeline,
  computeBalance,
  computeMonthNet,
  computePortfolioSummary,
  computeSectionTotals,
  summarize,
  type BalanceTxn,
} from '../src/db/ledger';
import * as repo from '../src/db/repo';
import { MIGRATIONS } from '../src/db/schema';
import { importMessages } from '../src/db/sync';

const DAY = 86_400_000;
const T0 = Date.UTC(2027, 0, 2, 10, 0);
const month = { start: Date.UTC(2027, 0, 1), end: Date.UTC(2027, 1, 1) };

let seq = 0;
const cardTx = (direction: 'debit' | 'credit', amountPaise: number, occurredAt: number, availableLimitPaise: number | null = null): BalanceTxn => ({
  id: `ct${++seq}`,
  direction,
  amountPaise,
  occurredAt,
  counts: true,
  spend: direction === 'debit',
  balancePaise: null,
  availableLimitPaise,
});

async function freshDb(): Promise<SQLiteDatabase> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
  return d;
}

describe('v8 credit-card liability regression cases (no excess credit)', () => {
  it('case 1: available ₹35,254.93, total limit unknown, credits exceed spends by ₹4,581.17, statement due ₹1,002', () => {
    const r = computeBalance({
      isCard: true,
      totalLimitPaise: null,
      statementDuePaise: 1_002_00,
      user: null,
      stated: [{ kind: 'limit', paise: 35_254_93, at: T0 }],
      txns: [
        cardTx('debit', 2_000_00, T0 - 2 * DAY),
        cardTx('credit', 6_581_17, T0 - DAY), // net = +4,581.17 credits > spends
      ],
      month,
    });
    expect(r.availableLimitPaise).toBe(35_254_93);
    expect(r.outstandingPaise).toBe(1_002_00);
    expect(r.liabilityKind).toBe('statement_due');
    expect((r as unknown as Record<string, unknown>).excessCreditPaise).toBeUndefined();
  });

  it('case 2: available ₹27,495.44, total limit unknown, credits exceed spends by ₹30,955.54, no statement due', () => {
    const r = computeBalance({
      isCard: true,
      totalLimitPaise: null,
      statementDuePaise: null,
      user: null,
      stated: [{ kind: 'limit', paise: 27_495_44, at: T0 }],
      txns: [
        cardTx('debit', 5_000_00, T0 - 2 * DAY),
        cardTx('credit', 35_955_54, T0 - DAY), // net = +30,955.54 credits > spends
      ],
      month,
    });
    expect(r.availableLimitPaise).toBe(27_495_44);
    expect(r.outstandingPaise).toBeNull();
    expect(r.liabilityKind).toBe('unknown');

    const port = computePortfolioSummary([
      { kind: 'credit_card', balancePaise: r.availableLimitPaise, outstandingPaise: r.outstandingPaise, liabilityKind: r.liabilityKind },
    ]);
    expect(port.totalAssetsPaise).toBe(0);
    expect(port.totalLiabilitiesPaise).toBe(0);
    expect(port.liabilitiesPartial).toBe(true);
    expect(port.unknownLiabilityCount).toBe(1);
  });

  it('case 3: available ₹9,878.31, statement due ₹94,216.31, total limit unknown', () => {
    const r = computeBalance({
      isCard: true,
      totalLimitPaise: null,
      statementDuePaise: 94_216_31,
      user: null,
      stated: [{ kind: 'limit', paise: 9_878_31, at: T0 }],
      txns: [cardTx('credit', 10_000_00, T0 - DAY)],
      month,
    });
    expect(r.availableLimitPaise).toBe(9_878_31);
    expect(r.outstandingPaise).toBe(94_216_31);
    expect(r.liabilityKind).toBe('statement_due');
  });

  it('case 4: total limit ₹1,00,000 and available ₹1,05,000 -> ₹0 owed, never excess credit', () => {
    const r = computeBalance({
      isCard: true,
      totalLimitPaise: 1_00_000_00,
      statementDuePaise: null,
      user: null,
      stated: [{ kind: 'limit', paise: 1_05_000_00, at: T0 }],
      txns: [],
      month,
    });
    expect(r.outstandingPaise).toBe(0);
    expect(r.liabilityKind).toBe('limit');
  });

  it('case 5: two cards never net against each other and liabilities include statement-due fallback', () => {
    const items = [
      { kind: 'bank' as const, balancePaise: 20_000_00 },
      { kind: 'credit_card' as const, balancePaise: 1_05_000_00, outstandingPaise: 0, liabilityKind: 'limit' as const },
      { kind: 'credit_card' as const, balancePaise: 35_254_93, outstandingPaise: 1_002_00, liabilityKind: 'statement_due' as const },
      { kind: 'credit_card' as const, balancePaise: 9_878_31, outstandingPaise: 94_216_31, liabilityKind: 'statement_due' as const },
      { kind: 'credit_card' as const, balancePaise: 27_495_44, outstandingPaise: null, liabilityKind: 'unknown' as const },
    ];
    expect(computePortfolioSummary(items)).toEqual({
      totalAssetsPaise: 20_000_00,
      totalLiabilitiesPaise: 95_218_31, // 1,002.00 + 94,216.31
      netWorthPaise: -75_218_31,
      accountsWithoutBalance: 1,
      estimatedAccountCount: 0,
      unknownLiabilityCount: 1,
      liabilitiesPartial: true,
      hasStatementDueFallback: true,
    });
    expect(computeSectionTotals(items)).toEqual({
      bankPaise: 20_000_00,
      cardOwedPaise: 95_218_31,
      cardUnknownCount: 1,
      cardHasStatementDueFallback: true,
      loanOwedPaise: null,
      walletPaise: null,
    });
  });

  it('direct user-set outstanding overrides limit/statement-due and logs audit entries via Migration #6', async () => {
    const d = new SQLiteDatabase();
    for (let i = 0; i < 5; i++) await d.execAsync(MIGRATIONS[i]);
    await d.execAsync('PRAGMA user_version = 5');
    await migrate(d as unknown as Db);
    __setDbForTests(d as unknown as Db);

    const base = Date.now() - 120_000;
    await importMessages(
      [
        {
          id: 'cc1',
          address: 'VM-HDFCBK',
          body: 'INR 500.00 spent at SWIGGY on HDFC Bank credit card (5678) on 02-Jan-27. AVL limit- INR 27,495.44.',
          date: base,
          box: 'inbox',
          read: true,
        },
      ],
      'device',
    );
    const card = (await repo.listAccounts()).find((a) => a.kind === 'credit_card')!;
    expect(card).toBeTruthy();

    let bal = (await repo.accountBalances(base + 1000)).find((b) => b.accountKey === card.key)!;
    expect(bal.outstandingPaise).toBeNull();
    expect(bal.liabilityKind).toBe('unknown');

    await repo.setUserOutstanding(card.key, 12_345_00, base + 2000);
    bal = (await repo.accountBalances(base + 3000)).find((b) => b.accountKey === card.key)!;
    expect(bal.outstandingPaise).toBe(12_345_00);
    expect(bal.liabilityKind).toBe('user');

    // Spend after user-set outstanding moves it upward
    await importMessages(
      [
        {
          id: 'cc2',
          address: 'VM-HDFCBK',
          body: 'INR 200.00 spent at ZOMATO on HDFC Bank credit card (5678) on 02-Jan-27. AVL limit- INR 27,295.44.',
          date: base + 5000,
          box: 'inbox',
          read: true,
        },
      ],
      'device',
    );
    bal = (await repo.accountBalances(base + 6000)).find((b) => b.accountKey === card.key)!;
    expect(bal.outstandingPaise).toBe(12_545_00);
    expect(bal.estimated).toBe(true);

    await repo.clearUserOutstanding(card.key);
    const hist = await repo.listAuditForAccount(card.key);
    expect(hist.map((h) => h.kind)).toEqual(['outstanding_clear', 'outstanding_set']);
    expect(hist[1]).toMatchObject({ before_paise: null, after_paise: 12_345_00 });
  });
});

describe('v8 inline account timeline (transactions + audit entries)', () => {
  it('orders transactions and audit entries chronologically without double-counting totals', async () => {
    await freshDb();
    const past = Date.now() - 120_000;
    await importMessages(
      [
        {
          id: 'b1',
          address: 'VK-HDFCBK',
          body: 'Rs.100.00 debited from A/c XX4321 on 02-01-27 to CAFE (UPI Ref 123456789111). Avl Bal Rs.200.00',
          date: past,
          box: 'inbox',
          read: true,
        },
        {
          id: 'b2',
          address: 'VK-HDFCBK',
          body: 'Rs.50.00 debited from A/c XX4321 on 02-01-27 to BAKERY (UPI Ref 123456789112).',
          date: past + 20_000,
          box: 'inbox',
          read: true,
        },
      ],
      'device',
    );
    const key = (await repo.listAccounts())[0].key;
    // User corrects balance from 200 -> 500 (+300) between b1 and b2
    await repo.setUserBalance(key, 500_00, past + 10_000);
    const rows = await repo.statementBetween(key, past - DAY, past + DAY, 50);
    const cafe = rows.find((r) => r.amount_paise === 100_00)!;
    await repo.saveTxnEdits(cafe.id, { categoryId: 'entertainment' });

    const audits = await repo.listAuditForAccount(key, 50);
    const timeline = buildAccountTimeline(rows, audits);
    expect(timeline.filter((e) => e.kind === 'txn')).toHaveLength(2);
    expect(timeline.filter((e) => e.kind === 'audit')).toHaveLength(2);

    // Newest-first check: category edit (now) -> b2 (past+20s) -> balance edit (past+10s) -> b1 (past)
    expect(timeline.map((e) => e.kind)).toEqual(['audit', 'txn', 'audit', 'txn']);

    // Balance correction never inflates Spent/Received/Net
    const ledger = await repo.ledgerBetween(past - DAY, past + DAY);
    const sum = summarize(ledger);
    expect(sum.spentPaise).toBe(150_00);
    expect(sum.incomePaise).toBe(0);

    const net = computeMonthNet(200_00, 450_00, 150_00, 0);
    expect(net).toEqual({ netPaise: -150_00, reconciled: false, adjustmentPaise: 400_00 });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SQLiteDatabase } from './shims/expo-sqlite';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import { computeBalance, computePortfolioSummary, computeSectionTotals } from '../src/db/ledger';
import * as repo from '../src/db/repo';
import { importMessages } from '../src/db/sync';
import { analyze } from '../src/core';
import { categorize } from '../src/core/categories';
import { threadKeyFor } from '../src/db/keys';
import { issuersInText } from '../src/core/senders';

vi.mock('../src/ui/themes/fonts', () => ({
  FONTS: { grotesk: 'SpaceGrotesk-Bold', mono: 'SpaceMono-Bold' },
  FONT_FILES: {},
}));
vi.mock('../src/ui/themes/art', () => ({
  CatEars: () => null,
  CatMascot: () => null,
  Paw: () => null,
  WaveEdge: () => null,
  WaveOrnament: () => null,
  DoubleRule: () => null,
}));

const { buildColors, contrast, listThemes, readable } = await import('../src/ui/themes/index');

let seq = 0;
const msg = (
  address: string,
  body: string,
  date: number,
  extra: { id?: string; box?: 'inbox' | 'sent' | 'outbox' | 'failed'; deliveryStatus?: 'none' | 'pending' | 'delivered' | 'failed' | null } = {},
) => ({
  id: extra.id ?? `v5m${++seq}`,
  address,
  body,
  date,
  box: extra.box,
  deliveryStatus: extra.deliveryStatus,
});

async function freshDb(): Promise<SQLiteDatabase> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
  return d;
}

describe('v5 B3: payee VPA never guesses own-account issuer', () => {
  it('ignores @kotak811 and other payee VPA handles in issuersInText()', () => {
    const text = 'Your a/c no. XX1735 is debited for Rs.20.00 on 01-Jan-27 and credited to vpa 9004331790@kotak811 (UPI Ref 123456789012). -TBSB Bank';
    const hits = issuersInText(text);
    expect(hits.some((h) => h.issuer.id === 'kotak')).toBe(false);
  });

  it('does NOT mislabel TBSB Bank a/c XX1735 as Kotak from payee VPA 9004331790@kotak811', () => {
    const r = analyze({
      id: 'tbsb-reg',
      address: 'VM-TBSBSMS',
      body: 'Your a/c no. XX1735 is debited for Rs.20.00 on 01-Jan-27 and credited to vpa 9004331790@kotak811 (UPI Ref 123456789012). -TBSB Bank',
      date: Date.UTC(2027, 0, 1, 10),
    });
    expect(r.txn).not.toBeNull();
    expect(r.txn!.amountPaise).toBe(2000);
    expect(r.txn!.account?.issuerId).not.toBe('kotak');
    expect(r.txn!.account?.last).toBe('1735');
    expect(r.txn!.account?.issuerName).toBe('TBSB Bank');
  });

  it('does not invent Kotak when an unknown sender has no bank signature and only a payee VPA', () => {
    const r = analyze({
      id: 'unk-vpa',
      address: 'VM-MYBANK',
      body: 'Your a/c no. XX4411 is debited for Rs.50.00 and credited to vpa 9876543210@kotak811 (UPI Ref 999988887777).',
      date: Date.UTC(2027, 0, 1, 10),
    });
    expect(r.txn).not.toBeNull();
    expect(r.txn!.account?.issuerId).not.toBe('kotak');
  });
});

describe('v5 B1 & B2: generic data-driven balances and section totals', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('derives completely different balances & totals from two independent user datasets (no hardcoded user data)', async () => {
    const t = Date.UTC(2027, 0, 2, 10);
    await importMessages([
      msg('AX-HDFCBK', 'Rs.500.00 debited from a/c XX1111 on 02-Jan-27 to Zomato. UPI Ref 100000000001.', t),
      msg('AX-HDFCBK', 'Rs.2,000.00 credited to a/c XX1111 on 02-Jan-27. Ref 100000000002.', t + 1000),
      msg('VM-AXISBK', 'INR 1,200.00 spent on Axis Bank Credit Card XX2222 at PVR on 02-Jan-27.', t + 2000),
    ], 'device');

    const balsA = await repo.accountBalances(t + 5000);
    const hdfc = balsA.find((b) => b.accountKey === 'hdfc:bank:1111')!;
    const axis = balsA.find((b) => b.accountKey === 'axis:credit_card:2222')!;
    expect(hdfc).toMatchObject({ balancePaise: 1500_00, source: 'txns', estimated: true, derivedFromTxns: true });
    // v8: unanchored credit cards with no limit/statement-due/user-override report unknown outstanding rather than inventing debt from -netTxns
    expect(axis).toMatchObject({ availableLimitPaise: null, outstandingPaise: null, liabilityKind: 'unknown' });

    const inputsA = balsA.map((b) => ({ kind: b.kind, linkedTo: b.linkedTo, balancePaise: b.balancePaise, outstandingPaise: b.outstandingPaise, liabilityKind: b.liabilityKind, derivedFromTxns: b.derivedFromTxns }));
    const portA = computePortfolioSummary(inputsA);
    const secA = computeSectionTotals(inputsA);
    expect(portA).toMatchObject({ totalAssetsPaise: 1500_00, totalLiabilitiesPaise: 0, liabilitiesPartial: true, unknownLiabilityCount: 1, netWorthPaise: 1500_00, estimatedAccountCount: 1 });
    expect(secA).toEqual({ bankPaise: 1500_00, cardOwedPaise: null, cardUnknownCount: 1, cardHasStatementDueFallback: false, loanOwedPaise: null, walletPaise: null });

    // Independent dataset B in a fresh DB yields totally different amounts
    await freshDb();
    await importMessages([
      msg('VM-ICICIT', 'ICICI Bank Acct XX9876 credited with Rs.9,000.00 on 02-Jan-27. Avl Bal: Rs.9,000.00.', t),
      msg('VM-RBLCRD', 'INR 350.00 spent at Spotify on RBL Bank credit card (4455) on 02-Jan-27. AVL limit- INR 49,650.00.', t + 1000),
    ], 'device');

    const balsB = await repo.accountBalances(t + 5000);
    const icici = balsB.find((b) => b.accountKey === 'icici:bank:9876')!;
    expect(icici).toMatchObject({ balancePaise: 9000_00, source: 'bank', derivedFromTxns: false });
    const inputsB = balsB.map((b) => ({ kind: b.kind, linkedTo: b.linkedTo, balancePaise: b.balancePaise, outstandingPaise: b.outstandingPaise, liabilityKind: b.liabilityKind, derivedFromTxns: b.derivedFromTxns }));
    const portB = computePortfolioSummary(inputsB);
    expect(portB.totalAssetsPaise).toBe(9000_00);
    expect(portB.totalLiabilitiesPaise).toBe(0);
    expect(portB.liabilitiesPartial).toBe(true);
    expect(portB.netWorthPaise).toBe(9000_00);
    expect(portB.estimatedAccountCount).toBe(0);
  });

  it('never turns available credit limit into an asset and clamps available > total to 0 owed (no excess credit)', () => {
    const month = { start: Date.UTC(2027, 0, 1), end: Date.UTC(2027, 1, 1) };
    const card = computeBalance({
      isCard: true,
      txns: [],
      stated: [{ kind: 'limit', paise: 80_000_00, at: Date.UTC(2027, 0, 2) }],
      user: null,
      totalLimitPaise: 100_000_00,
      month,
    });
    const overpaid = computeBalance({
      isCard: true,
      txns: [],
      stated: [{ kind: 'limit', paise: 105_000_00, at: Date.UTC(2027, 0, 2) }],
      user: null,
      totalLimitPaise: 100_000_00,
      month,
    });
    const items = [
      { kind: 'credit_card' as const, balancePaise: card.balancePaise, outstandingPaise: card.outstandingPaise, liabilityKind: card.liabilityKind },
      { kind: 'credit_card' as const, balancePaise: overpaid.balancePaise, outstandingPaise: overpaid.outstandingPaise, liabilityKind: overpaid.liabilityKind },
      { kind: 'loan' as const, balancePaise: 25_000_00 },
    ];
    expect(computePortfolioSummary(items)).toMatchObject({
      totalAssetsPaise: 0, // credit card limits are never assets
      totalLiabilitiesPaise: 45_000_00, // 20k card owed + 25k loan owed
      netWorthPaise: -45_000_00,
      liabilitiesPartial: false,
      unknownLiabilityCount: 0,
    });
    expect(computeSectionTotals(items)).toEqual({
      bankPaise: null,
      cardOwedPaise: 20_000_00,
      cardUnknownCount: 0,
      cardHasStatementDueFallback: false,
      loanOwedPaise: 25_000_00,
      walletPaise: null,
    });
  });

  it('supports standalone renameAccount without clubbing and propagates across future SMS', async () => {
    const t = Date.UTC(2027, 0, 2, 10);
    await importMessages([
      msg('VM-TBSBSMS', 'Your a/c no. XX1735 is debited for Rs.20.00 and credited to vpa 9004331790@kotak811 (UPI Ref 123456789012). -TBSB Bank', t),
    ], 'device');

    const before = await repo.listAccounts();
    expect(before[0].key).toBe('tbsb:bank:1735');
    await repo.renameAccount(before[0].key, 'My Primary Savings');

    const after = await repo.listAccounts();
    expect(after[0].key).toBe('tbsb:bank:1735'); // stable key preserved
    expect(after[0].displayName).toBe('My Primary Savings');

    await importMessages([
      msg('VM-TBSBSMS', 'Your a/c no. XX1735 is debited for Rs.30.00 and credited to vpa friend@okaxis (UPI Ref 222233334444). -TBSB Bank', t + 5000),
    ], 'device');
    const afterNext = await repo.listAccounts();
    expect(afterNext).toHaveLength(1);
    expect(afterNext[0].displayName).toBe('My Primary Savings');
    expect(afterNext[0].txn_count).toBe(2);

    await repo.renameAccount(before[0].key, null);
    expect((await repo.listAccounts())[0].displayName).toBeNull();
  });
});

describe('v5 A: delivery status & retry persistence without duplicates', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('updates outbox -> sent -> delivered and failed -> outbox in place with zero duplicate rows or ledger changes', async () => {
    const t1 = Date.UTC(2027, 0, 2, 10);
    await importMessages([msg('+919876543210', 'Hello', t1, { id: '101', box: 'outbox', deliveryStatus: 'pending' })], 'device');
    await importMessages([msg('+919876543210', 'Hello', t1 + 1000, { id: '101', box: 'sent', deliveryStatus: 'delivered' })], 'device');

    const tk = threadKeyFor('+919876543210').key;
    const msgs = await repo.listMessages(tk, 20);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].box).toBe('sent');
    expect(msgs[0].delivery_status).toBe('delivered');
    expect(await repo.listAccounts()).toHaveLength(0);

    // Failed message -> retried (same provider id) -> sent, still 1 row
    await importMessages([msg('+919876543210', 'Retry me', t1 + 2000, { id: '102', box: 'failed', deliveryStatus: 'failed' })], 'device');
    await importMessages([msg('+919876543210', 'Retry me', t1 + 3000, { id: '102', box: 'outbox', deliveryStatus: 'pending' })], 'device');
    await importMessages([msg('+919876543210', 'Retry me', t1 + 4000, { id: '102', box: 'sent', deliveryStatus: 'none' })], 'device');

    const msgs2 = await repo.listMessages(tk, 20);
    expect(msgs2).toHaveLength(2);
    const m102 = msgs2.find((x) => x.device_id === '102')!;
    expect(m102.box).toBe('sent');
    expect(m102.delivery_status).not.toBe('delivered'); // never invent delivered!

    // Historical message without delivery report stays null
    await importMessages([msg('+919876543210', 'Old sent', t1 - 10_000, { id: '99', box: 'sent' })], 'device');
    const old = (await repo.listMessages(tk, 20)).find((x) => x.device_id === '99')!;
    expect(old.delivery_status).toBeNull();
  });
});

describe('v5 B5: cleaner conservative categories', () => {
  const cat = (cp: string | null, coreText = '', direction: 'debit' | 'credit' = 'debit', overrides?: Record<string, string>) =>
    categorize({ direction, counterparty: cp, coreText, isAtm: false, isTransfer: false, personHint: false, merchantHint: false }, overrides);

  it('maps entertainment merchants cleanly and falls back to Other for unknown single words/aggregators', () => {
    expect(cat('Netflix')).toBe('entertainment');
    expect(cat('RZP*SPOTIFY')).toBe('entertainment');
    expect(cat('PVR INOX')).toBe('entertainment');
    expect(cat('BookMyShow')).toBe('entertainment');
    expect(cat('Google Play')).toBe('entertainment');
    expect(cat('Crunchyroll')).toBe('entertainment');

    // Unknown single words / payment aggregators must NOT be misclassified as People
    expect(cat('GREMY')).toBe('other');
    expect(cat('RAZORPAY')).toBe('other');
    expect(cat('paytmqr12ab@pty')).toBe('other');
    expect(cat('bharatpe.9001@icici')).toBe('other');

    // "book a cab" must NOT become Education
    expect(cat('Unknown', 'Paid to book a cab')).toBe('travel');
    expect(cat('Unknown', 'Paid to book service')).toBe('other');

    // Clear People, Salary, Refund still work; user overrides always win
    expect(cat('Rahul Sharma')).toBe('person');
    expect(cat('9004331790@kotak811')).toBe('person');
    expect(cat('Acme Corp', 'Salary for Dec credited', 'credit')).toBe('salary');
    expect(cat('Swiggy', 'Refund credited', 'credit')).toBe('refund');
    expect(cat('GREMY', '', 'debit', { gremy: 'shopping' })).toBe('shopping');
  });
});

describe('v5 B4: TxnSheet Save button contrast across every theme × mode × accent', () => {
  it('ensures enabled and disabled Save button text meet WCAG AA contrast', () => {
    for (const def of listThemes()) {
      for (const mode of ['light', 'dark'] as const) {
        for (const accent of def.accents) {
          const c = buildColors(def, mode, accent);
          expect(contrast(c.onPrimary, c.primary), `${def.id}/${mode}/${accent} enabled Save`).toBeGreaterThanOrEqual(4.5);
          const disabledFg = readable(c.textMuted, c.surfaceAlt);
          expect(contrast(disabledFg, c.surfaceAlt), `${def.id}/${mode}/${accent} disabled Save`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { SQLiteDatabase } from './shims/expo-sqlite';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import { computeMonthBalances, computePortfolioSummary } from '../src/db/ledger';
import * as repo from '../src/db/repo';
import { importMessages } from '../src/db/sync';
import { findAmounts } from '../src/core/text';
import { analyze } from '../src/core';

let seq = 0;
const m = (address: string, body: string, date: number) => ({
  id: `v4m${++seq}`,
  address,
  body,
  date,
});

async function freshDb(): Promise<SQLiteDatabase> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
  return d;
}

describe('v4 balance phrasing regressions', () => {
  it('recognizes extended Indian bank balance phrases', () => {
    const cases: Array<[string, number]> = [
      ['Clear bal: Rs. 1,250.50', 125050],
      ['Closing bal Rs 450.00', 45000],
      ['Total bal: INR 9,800.25', 980025],
      ['Net bal Rs. 320', 32000],
      ['Avbl. Bal: Rs 1,000.00', 100000],
      ['Bal. in your A/c XX1234 is Rs. 203.65', 20365],
      ['Bal on 05-Dec-26 Rs. 500.00', 50000],
      ['Bal as of 05-Dec-26: INR 750.50', 75050],
    ];
    for (const [text, paise] of cases) {
      const hits = findAmounts(text).filter((h) => h.role === 'balance');
      expect(hits.length, text).toBeGreaterThanOrEqual(1);
      expect(hits[0].paise, text).toBe(paise);
    }
  });

  it('extracts closing balance on standalone balance SMS templates', () => {
    const r = analyze({
      id: 'b1',
      address: 'AX-KOTAKB',
      body: 'Clear bal in your Kotak A/c XX6574 as of 05-Dec-26: Rs 4,500.00',
      date: Date.UTC(2026, 11, 5, 10),
    });
    expect(r.balance?.balancePaise).toBe(450000);
  });
});

describe('v4 computeMonthBalances (statement opening & closing)', () => {
  const decStart = new Date(2026, 11, 1).getTime();
  const janStart = new Date(2027, 0, 1).getTime();
  const febStart = new Date(2027, 1, 1).getTime();
  const dec5 = new Date(2026, 11, 5, 10).getTime();
  const dec10 = new Date(2026, 11, 10, 12).getTime();

  const txns = [
    { direction: 'debit' as const, amountPaise: 100_00, occurredAt: dec5, counts: true },
    { direction: 'debit' as const, amountPaise: 50_00, occurredAt: dec10, counts: true },
  ];

  it('carries prior closing balance into an empty month (Jan 2027)', () => {
    const r = computeMonthBalances(203_65, dec5, false, txns, janStart, febStart);
    expect(r).toEqual({
      openingPaise: 203_65,
      closingPaise: 203_65,
      lastActivityAt: dec10,
    });
  });

  it('computes exact opening and closing balances for an active month (Dec 2026)', () => {
    const r = computeMonthBalances(203_65, dec5, false, txns, decStart, janStart);
    expect(r.closingPaise).toBe(203_65);
    expect(r.openingPaise).toBe(353_65); // 203.65 + 100 + 50
  });

  it('preserves negative balances and returns nulls when stale or missing anchor', () => {
    const neg = computeMonthBalances(-500_00, dec5, false, txns, janStart, febStart);
    expect(neg.openingPaise).toBe(-500_00);
    expect(neg.closingPaise).toBe(-500_00);

    expect(computeMonthBalances(null, null, false, txns, janStart, febStart)).toEqual({
      openingPaise: null,
      closingPaise: null,
      lastActivityAt: null,
    });
    expect(computeMonthBalances(500_00, dec5, true, txns, janStart, febStart)).toEqual({
      openingPaise: null,
      closingPaise: null,
      lastActivityAt: null,
    });
  });
});

describe('v4 account clubbing/merging (non-destructive & reversible)', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('merges existing + future txns and balances, avoids double counting, and unclubs cleanly', async () => {
    const t1 = Date.UTC(2026, 11, 5, 10);
    const t2 = Date.UTC(2026, 11, 6, 10);
    const t3 = Date.UTC(2026, 11, 7, 10);

    await importMessages([
      m('AX-ICICIT', 'ICICI Bank Acct XX417 debited for Rs 100.00 on 05-Dec-26. Avl Bal: Rs 500.00.', t1),
      m('VM-SBIINB', 'Your A/c XX8417 debited by Rs.50.00 on 06-Dec-26. UPI Ref 111122223333.', t2),
    ], 'device');

    const before = await repo.listAccounts();
    const icici = before.find((a) => a.key === 'icici:bank:417')!;
    const sbi = before.find((a) => a.key === 'sbi:bank:8417')!;
    expect(icici).toBeTruthy();
    expect(sbi).toBeTruthy();

    await repo.mergeAccounts(sbi.key, icici.key, 'ICICI Bank');

    // Only one visible account, renamed, containing both txns and combined balance (500 - 50 = 450)
    const after = await repo.listAccounts();
    expect(after).toHaveLength(1);
    expect(after[0].key).toBe('icici:bank:417');
    expect(after[0].displayName).toBe('ICICI Bank');
    expect(after[0].mergedKeys).toEqual(['sbi:bank:8417']);
    expect(after[0].txn_count).toBe(2);

    const bals = await repo.accountBalances(t2 + 1000);
    expect(bals).toHaveLength(1);
    expect(bals[0].balancePaise).toBe(450_00);

    const portfolio = computePortfolioSummary(bals.map((b) => ({ kind: b.kind, linkedTo: b.linkedTo, balancePaise: b.balancePaise, outstandingPaise: b.outstandingPaise, excessCreditPaise: b.excessCreditPaise })));
    expect(portfolio.totalAssetsPaise).toBe(450_00);

    const stmt = await repo.statement('icici:bank:417', 50);
    expect(stmt).toHaveLength(2);

    // Future SMS under sbi:bank:8417 automatically routes into the clubbed ledger & balance (450 - 25 = 425)
    await importMessages([
      m('VM-SBIINB', 'Your A/c XX8417 debited by Rs.25.00 on 07-Dec-26. UPI Ref 444455556666.', t3),
    ], 'device');
    const bals2 = await repo.accountBalances(t3 + 1000);
    expect(bals2).toHaveLength(1);
    expect(bals2[0].balancePaise).toBe(425_00);
    expect((await repo.statement('icici:bank:417', 50))).toHaveLength(3);

    // Reversing restores both accounts cleanly with all transactions intact
    await repo.unmergeAccount('sbi:bank:8417');
    const unclubbed = await repo.listAccounts();
    expect(unclubbed).toHaveLength(2);
    expect(unclubbed.find((a) => a.key === 'icici:bank:417')?.txn_count).toBe(1);
    expect(unclubbed.find((a) => a.key === 'sbi:bank:8417')?.txn_count).toBe(2);
  });
});

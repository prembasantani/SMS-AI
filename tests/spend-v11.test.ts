import { afterEach, describe, expect, it, vi } from 'vitest';

import { categorize } from '../src/core/categories';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import { budgetProgress, CASH_ACCOUNT_KEY, computeBalance, makeBudgetId, monthRange, parseBudgetId, summarize } from '../src/db/ledger';
import * as repo from '../src/db/repo';
import { importMessages } from '../src/db/sync';
import { SQLiteDatabase } from './shims/expo-sqlite';

async function freshDb(): Promise<void> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(ts(2027, 1, 20, 12));
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
}

afterEach(() => {
  vi.useRealTimers();
});

const ts = (y: number, m: number, d: number, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe('Task 2: spend totals, card bill payments, transfers, and duplicates', () => {
  it('excludes a bank debit paying a credit card from Spent while still updating both balances', async () => {
    await freshDb();
    await importMessages(
      [
        {
          id: 's1',
          address: 'VM-JPBLBK',
          body: 'Rs. 1,000.00 credited to your a/c x1074 on 01-Jan-2027. Avl Bal Rs. 10,000.00 -JPBL',
          date: ts(2027, 1, 1, 9),
          box: 'inbox',
        },
        {
          id: 's2',
          address: 'VM-RBLCRD',
          body: 'INR 5,000.00 spent on RBL Bank Credit Card XX4723 at SHOPPINGMALL on 02-Jan-2027.',
          date: ts(2027, 1, 2, 10),
          box: 'inbox',
        },
        {
          id: 's3',
          address: 'VM-JPBLBK',
          body: 'Rs. 5,000.00 Sent from x1074 to NEFTTRANSFER on 03-Jan-2027 Ref 112233445566 -JPBL',
          date: ts(2027, 1, 3, 11),
          box: 'inbox',
        },
        {
          id: 's4',
          address: 'VM-RBLCRD',
          body: 'Thank you for your payment of INR 5,000.00 towards your RBL Bank Credit Card XX4723 on 03-Jan-2027.',
          date: ts(2027, 1, 3, 15),
          box: 'inbox',
        },
        {
          id: 's5',
          address: 'VM-HDFCBK',
          body: 'Rs. 250.00 debited from a/c XX4321 to ZEPTO on 04-Jan-2027 (UPI Ref 998877665544).',
          date: ts(2027, 1, 4, 12),
          box: 'inbox',
        },
      ],
      'device',
    );
    await repo.saveCash({ direction: 'debit', amountPaise: 10000, categoryId: 'food', note: 'Chai', occurredAt: ts(2027, 1, 5, 16) });

    const range = monthRange(ts(2027, 1, 15));
    const ledger = await repo.ledgerBetween(range.start, range.end);
    const summary = summarize(ledger);
    const listed = await repo.spendTxns(range.start, range.end);
    const listedSum = listed.reduce((s, t) => s + t.amount_paise, 0);

    // Spent = RBL card spend (5000) + HDFC Zepto (250) + Cash Chai (100) = 5350
    // The 5000 Jio Payments Bank debit paying RBL card is excluded!
    expect(summary.spentPaise).toBe(535000);
    expect(listedSum).toBe(summary.spentPaise);

    // Balance & card outstanding MUST still reflect the 5000 payment.
    const allAccts = await repo.listAccounts();
    const jioAcct = allAccts.find((a) => a.kind === 'bank' && a.last === '1074')!;
    expect(jioAcct).toBeTruthy();
    const jioTxns = await repo.accountAllTxns(jioAcct.key);
    const jioBal = computeBalance({
      isCard: false,
      stated: [],
      user: null,
      txns: jioTxns.map((t) => ({
        id: t.id,
        direction: t.direction,
        amountPaise: t.amount_paise,
        occurredAt: t.occurred_at,
        counts: t.excluded === 0 && t.duplicate_of == null,
        spend: t.direction === 'debit' && t.is_transfer === 0 && t.cat !== 'transfer' && t.cat !== 'cash_withdrawal',
        balancePaise: t.balance_paise,
        availableLimitPaise: t.avail_limit_paise,
      })),
      month: range,
    });
    expect(jioBal.balancePaise).toBe(500000); // 10,000 - 5,000 = 5,000

    const rblAcct = allAccts.find((a) => a.kind === 'credit_card' && a.last === '4723')!;
    expect(rblAcct).toBeTruthy();
    const rblTxns = await repo.accountAllTxns(rblAcct.key);
    const rblBal = computeBalance({
      isCard: true,
      stated: [],
      user: null,
      txns: rblTxns.map((t) => ({
        id: t.id,
        direction: t.direction,
        amountPaise: t.amount_paise,
        occurredAt: t.occurred_at,
        counts: t.excluded === 0 && t.duplicate_of == null,
        spend: t.direction === 'debit' && t.is_transfer === 0 && t.cat !== 'transfer' && t.cat !== 'cash_withdrawal',
        balancePaise: t.balance_paise,
        availableLimitPaise: t.avail_limit_paise,
      })),
      month: range,
    });
    expect(rblBal.outstandingPaise).toBe(0); // 5,000 spend - 5,000 payment = 0
    expect(CASH_ACCOUNT_KEY).toBe('cash');
  });

  it('excludes own-account transfers matched by shared reference and counts duplicate sender alerts once', async () => {
    await freshDb();
    await importMessages(
      [
        {
          id: 't1',
          address: 'VM-KAVYAB',
          body: 'Your a/c XX1111 is debited for Rs. 2,000.00 on 06/01/2027 Ref 777766665555 -Kavya Bank',
          date: ts(2027, 1, 6, 10),
          box: 'inbox',
        },
        {
          id: 't2',
          address: 'VM-ZENITH',
          body: 'Your a/c XX2222 is credited by Rs. 2,000.00 on 06/01/2027 Ref 777766665555 -Zenith Bank',
          date: ts(2027, 1, 6, 10, 2),
          box: 'inbox',
        },
        // Same payment reported by two senders with same ref -> counted once
        {
          id: 'd1',
          address: 'VM-HDFCBK',
          body: 'Rs. 450.00 debited from a/c XX9900 to SWIGGY on 07-Jan-2027 (UPI Ref 554433221100).',
          date: ts(2027, 1, 7, 13),
          box: 'inbox',
        },
        {
          id: 'd2',
          address: 'VM-HDFCPI',
          body: 'INR 450.00 debited from HDFC a/c XX9900 to SWIGGY Ref No 554433221100 on 07-Jan-2027.',
          date: ts(2027, 1, 7, 13, 1),
          box: 'inbox',
        },
      ],
      'device',
    );
    const range = monthRange(ts(2027, 1, 15));
    const summary = summarize(await repo.ledgerBetween(range.start, range.end));
    const listed = await repo.spendTxns(range.start, range.end);
    expect(summary.spentPaise).toBe(45000);
    expect(summary.incomePaise).toBe(0);
    expect(listed).toHaveLength(1);
    expect(listed.reduce((s, t) => s + t.amount_paise, 0)).toBe(summary.spentPaise);
  });
});

describe('Task 4: account & card budgets (multi-select + optional category)', () => {
  it('encodes/decodes scoped budget IDs and sums only matching spend transactions', () => {
    const idMulti = makeBudgetId(['hdfc:bank:1111', 'rbl:credit_card:4723'], 'food');
    expect(parseBudgetId(idMulti)).toEqual({
      isOverall: false,
      accountKeys: ['hdfc:bank:1111', 'rbl:credit_card:4723'],
      categoryId: 'food',
    });
    expect(makeBudgetId([], null)).toBe('overall');
    expect(makeBudgetId([], 'groceries')).toBe('groceries');
    expect(parseBudgetId('acct:rbl:credit_card:4723::*')).toEqual({
      isOverall: false,
      accountKeys: ['rbl:credit_card:4723'],
      categoryId: null,
    });

    const txns = [
      { id: '1', source: 'device' as const, direction: 'debit' as const, amountPaise: 50000, categoryId: 'food', isTransfer: false, excluded: false, duplicateOf: null, accountKey: 'hdfc:bank:1111', occurredAt: 100, counterparty: 'Zomato' },
      { id: '2', source: 'device' as const, direction: 'debit' as const, amountPaise: 30000, categoryId: 'food', isTransfer: false, excluded: false, duplicateOf: null, accountKey: 'rbl:credit_card:4723', occurredAt: 100, counterparty: 'Cafe' },
      // excluded card bill payment -> must not count!
      { id: '3', source: 'device' as const, direction: 'debit' as const, amountPaise: 200000, categoryId: 'transfer', isTransfer: true, excluded: false, duplicateOf: null, accountKey: 'hdfc:bank:1111', occurredAt: 100, counterparty: 'RBL Card' },
      // different category
      { id: '4', source: 'device' as const, direction: 'debit' as const, amountPaise: 40000, categoryId: 'shopping', isTransfer: false, excluded: false, duplicateOf: null, accountKey: 'rbl:credit_card:4723', occurredAt: 100, counterparty: 'Myntra' },
      // different account
      { id: '5', source: 'device' as const, direction: 'debit' as const, amountPaise: 25000, categoryId: 'food', isTransfer: false, excluded: false, duplicateOf: null, accountKey: 'sbi:bank:9999', occurredAt: 100, counterparty: 'Swiggy' },
    ];
    const summary = summarize(txns);
    const prog = budgetProgress(
      [
        { id: 'overall', limitPaise: 300000 },
        { id: idMulti, limitPaise: 100000 },
        { id: makeBudgetId(['rbl:credit_card:4723'], null), limitPaise: 150000 },
      ],
      summary,
      txns,
    );
    expect(prog.find((p) => p.id === 'overall')!.spentPaise).toBe(145000);
    expect(prog.find((p) => p.id === idMulti)!.spentPaise).toBe(80000);
    expect(prog.find((p) => p.id === idMulti)!.level).toBe(80);
    expect(prog.find((p) => p.id === makeBudgetId(['rbl:credit_card:4723'], null))!.spentPaise).toBe(70000);
  });
});

describe('Task 5: merchant & message context categories', () => {
  const cat = (cp: string | null, coreText: string, overrides?: Record<string, string>) =>
    categorize(
      { direction: 'debit', counterparty: cp, coreText, isAtm: false, isTransfer: false, personHint: false, merchantHint: false },
      overrides,
    );

  it('classifies Zepto/grocers, shopping, cafe/dining, movies, bus/metro/railway, and falls back to Other', () => {
    expect(cat('ZEPTO', 'Rs. 450 debited to ZEPTO')).toBe('groceries');
    expect(cat('Patel Grocers', 'Rs. 320 paid to Patel Grocers')).toBe('groceries');
    expect(cat('MYNTRA', 'Rs. 1200 spent at MYNTRA')).toBe('shopping');
    expect(cat('Third Wave Coffee', 'Rs. 280 paid at Third Wave Coffee')).toBe('food');
    expect(cat('SHREE GANESH', 'Rs. 40 paid to SHREE GANESH for metro ticket')).toBe('travel');
    expect(cat('RAHUL SHARMA', 'Rs. 500 paid to RAHUL SHARMA movie tickets')).toBe('entertainment');
    expect(cat('PVRINOX', 'Rs. 600 spent at PVRINOX')).toBe('entertainment');
    expect(cat('BEST BUS', 'Rs. 25 paid to BEST BUS')).toBe('travel');
    expect(cat('IRCTC', 'Rs. 850 spent on Indian Railways IRCTC')).toBe('travel');
    expect(cat('QXZZ123', 'Rs. 199 debited to QXZZ123')).toBe('other');
    // User override always wins
    expect(cat('QXZZ123', 'Rs. 199 debited to QXZZ123', { qxzz123: 'groceries' })).toBe('groceries');
  });
});

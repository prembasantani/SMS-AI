import { afterEach, describe, expect, it, vi } from 'vitest';

import { __setDbForTests, db, migrate, type Db } from '../src/db/database';
import { CASH_ACCOUNT_KEY, computeMonthBalances, monthRange } from '../src/db/ledger';
import * as repo from '../src/db/repo';
import { importMessages, recalculateAccounts } from '../src/db/sync';
import { SQLiteDatabase } from './shims/expo-sqlite';

async function freshDb(): Promise<void> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(ts(2027, 1, 10, 12));
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
}

afterEach(() => {
  vi.useRealTimers();
});

const ts = (y: number, m: number, d: number, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime();

async function seedAllTypes() {
  await freshDb();
  await importMessages(
    [
      {
        id: 'b1',
        address: 'VM-KOTAKB',
        body: 'Rs. 10,000.00 credited to your a/c XX1111 on 10-Dec-2026. Avl Bal Rs. 10,000.00.',
        date: ts(2026, 12, 10, 9),
        box: 'inbox',
      },
      {
        id: 'b2',
        address: 'VM-HDFCBK',
        body: 'Rs. 5,000.00 credited to your a/c XX2222 on 10-Dec-2026. Avl Bal Rs. 5,000.00.',
        date: ts(2026, 12, 10, 11),
        box: 'inbox',
      },
      {
        id: 'c1',
        address: 'VM-RBLCRD',
        body: 'INR 2,000.00 spent on RBL Bank Credit Card XX4723 at AMAZON on 12-Dec-2026.',
        date: ts(2026, 12, 12, 15),
        box: 'inbox',
      },
      {
        id: 'w1',
        address: 'VM-PAYTMB',
        body: 'Rs. 1,000.00 added to Paytm Wallet 9876 on 12-Dec-2026. Avl Bal Rs. 1,000.00.',
        date: ts(2026, 12, 12, 16),
        box: 'inbox',
      },
    ],
    'device',
  );
  const accts = await repo.listAccounts();
  return {
    bank1: accts.find((a) => a.last === '1111')!,
    bank2: accts.find((a) => a.last === '2222')!,
    card: accts.find((a) => a.kind === 'credit_card')!,
    wallet: accts.find((a) => a.kind === 'wallet') ?? null,
  };
}

describe('manual entries for any account', () => {
  it('updates balances for cash, bank, credit card and wallet, and rejects future dates', async () => {
    const { bank1, card } = await seedAllTypes();
    // Cash entry still works with default accountKey
    const cashId = await repo.saveCash({ direction: 'debit', amountPaise: 25000, categoryId: 'food', note: 'Lunch', occurredAt: ts(2026, 12, 15, 13) });
    expect((await repo.getTxn(cashId))?.account_key).toBe(CASH_ACCOUNT_KEY);

    // Bank: debit lowers balance, credit raises it
    await repo.saveCash({ accountKey: bank1.key, direction: 'debit', amountPaise: 150000, categoryId: 'shopping', note: 'Shoes', occurredAt: ts(2026, 12, 20, 11) });
    await repo.saveCash({ accountKey: bank1.key, direction: 'credit', amountPaise: 50000, categoryId: 'refund', note: 'Cashback', occurredAt: ts(2026, 12, 21, 11) });

    // Credit card: spend raises outstanding, payment lowers it
    await repo.saveCash({ accountKey: card.key, direction: 'debit', amountPaise: 100000, categoryId: 'food', note: 'Dinner', occurredAt: ts(2026, 12, 20, 20) });
    await repo.saveCash({ accountKey: card.key, direction: 'credit', amountPaise: 50000, categoryId: 'transfer', note: 'Partial pay', occurredAt: ts(2026, 12, 22, 10) });

    const bals = await repo.accountBalances(ts(2026, 12, 25));
    expect(bals.find((b) => b.accountKey === bank1.key)?.balancePaise).toBe(900000); // 10000 - 1500 + 500
    expect(bals.find((b) => b.accountKey === card.key)?.outstandingPaise).toBe(250000); // 2000 + 1000 - 500

    // Rejects future date/time
    await expect(
      repo.saveCash({ accountKey: bank1.key, direction: 'debit', amountPaise: 1000, categoryId: 'food', note: 'Future', occurredAt: Date.now() + 86_400_000 }),
    ).rejects.toThrow(/future/i);

    // Survives Recalculate cleanly
    await recalculateAccounts({ removeAdjustments: false });
    const afterRecalc = await repo.accountBalances(ts(2026, 12, 25));
    expect(afterRecalc.find((b) => b.accountKey === bank1.key)?.balancePaise).toBe(900000);
    expect(afterRecalc.find((b) => b.accountKey === card.key)?.outstandingPaise).toBe(250000);
  });

  it('calculates back-dated entries across months while letting later stated/user balances win', async () => {
    const { bank1 } = await seedAllTypes();
    // Add a Dec 15 manual debit (-1,000) after the Dec 10 stated balance (10,000) -> Dec closing = 9,000, Jan opening = 9,000
    await repo.saveCash({ accountKey: bank1.key, direction: 'debit', amountPaise: 100000, categoryId: 'groceries', note: 'Market', occurredAt: ts(2026, 12, 15, 10) });

    // Add a Dec 5 back-dated debit BEFORE the Dec 10 stated balance -> Dec 10 stated balance (10,000) STILL wins!
    await repo.saveCash({ accountKey: bank1.key, direction: 'debit', amountPaise: 40000, categoryId: 'food', note: 'Tea', occurredAt: ts(2026, 12, 5, 10) });

    const dec = monthRange(ts(2026, 12, 15));
    const jan = monthRange(ts(2027, 1, 10));
    const bal = (await repo.accountBalances(ts(2027, 1, 10))).find((b) => b.accountKey === bank1.key)!;
    expect(computeMonthBalances(bal.ledger, bal.anchors, dec.start, dec.end, false).closingPaise).toBe(900000);
    expect(computeMonthBalances(bal.ledger, bal.anchors, jan.start, jan.end, false).openingPaise).toBe(900000);

    // Later user-set balance on Jan 5 (₹7,500) still wins over earlier entries
    await repo.setUserBalance(bank1.key, 750000, ts(2027, 1, 5, 12));
    const bal2 = (await repo.accountBalances(ts(2027, 1, 10))).find((b) => b.accountKey === bank1.key)!;
    expect(bal2.balancePaise).toBe(750000);
  });

  it('editing date/time and moving account updates both months, both accounts, and History; delete reverts cleanly', async () => {
    const { bank1, bank2 } = await seedAllTypes();
    const id = await repo.saveCash({ accountKey: bank1.key, direction: 'debit', amountPaise: 100000, categoryId: 'food', note: 'Bill', occurredAt: ts(2026, 12, 20, 12) });

    // Edit: move from bank1 Dec 20 -> bank2 Jan 2
    await repo.saveCash({ accountKey: bank2.key, direction: 'debit', amountPaise: 200000, categoryId: 'shopping', note: 'Bill updated', occurredAt: ts(2027, 1, 2, 18) }, id);

    const bals = await repo.accountBalances(ts(2027, 1, 10));
    expect(bals.find((b) => b.accountKey === bank1.key)?.balancePaise).toBe(1000000); // reverted!
    expect(bals.find((b) => b.accountKey === bank2.key)?.balancePaise).toBe(300000); // 5000 - 2000

    // History records edits on BOTH accounts
    const h1 = await repo.listAuditForAccount(bank1.key);
    const h2 = await repo.listAuditForAccount(bank2.key);
    expect(h1.some((a) => a.label.includes('moved out'))).toBe(true);
    expect(h2.some((a) => a.label.includes('edited'))).toBe(true);

    // Delete reverts bank2 back to ₹5,000
    await repo.deleteCash(id);
    const balsAfter = await repo.accountBalances(ts(2027, 1, 10));
    expect(balsAfter.find((b) => b.accountKey === bank2.key)?.balancePaise).toBe(500000);
  });

  it('routes manual entries onto clubbed parent and flags matching incoming SMS without silently deleting', async () => {
    const { bank1, bank2 } = await seedAllTypes();
    await repo.mergeAccounts(bank2.key, bank1.key);
    const id = await repo.saveCash({ accountKey: bank2.key, direction: 'debit', amountPaise: 30000, categoryId: 'food', note: 'Cafe', occurredAt: ts(2026, 12, 20, 14) });
    // Stored under parent key!
    expect((await repo.getTxn(id))?.account_key).toBe(bank1.key);

    // Matching SMS arrives within 1 day -> NEVER silently deleted; creates a pending prompt
    await importMessages(
      [
        {
          id: 'match1',
          address: 'VM-KOTAKB',
          body: 'Rs. 300.00 debited from your a/c XX1111 to CAFE on 20-Dec-2026.',
          date: ts(2026, 12, 20, 15),
          box: 'inbox',
        },
      ],
      'device',
    );
    expect(await repo.getTxn(id)).not.toBeNull();
    const prompts = await repo.listPendingManualMatches();
    expect(prompts).toHaveLength(1);
    expect(prompts[0].manualTxnId).toBe(id);

    // User chooses Remove manual -> deletes manual entry and clears prompt
    await repo.resolveManualMatch(prompts[0].smsTxnId, id, 'remove_manual');
    expect(await repo.getTxn(id)).toBeNull();
    expect(await repo.listPendingManualMatches()).toHaveLength(0);
    const left = await db().getAllAsync<{ id: string }>(`SELECT id FROM txns WHERE source <> 'manual' AND amount_paise = 30000`);
    expect(left).toHaveLength(1);
  });
});

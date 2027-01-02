import { afterEach, describe, expect, it, vi } from 'vitest';

import { __setDbForTests, db, migrate, type Db } from '../src/db/database';
import * as repo from '../src/db/repo';
import { importMessages, recalculateAccounts, recordSent } from '../src/db/sync';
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

describe('recalculate from stored SMS', () => {
  it('preserves messages (incl. local-*), edits, cash, names, clubbing, and adjustments by default, and is idempotent', async () => {
    await freshDb();
    await importMessages(
      [
        {
          id: 'r1',
          address: 'VM-KOTAKB',
          body: 'Rs. 1,000.00 credited to your a/c XX1111 on 10-Jan-2027. Avl Bal Rs. 1,000.00.',
          date: ts(2027, 1, 10, 9),
          box: 'inbox',
        },
        {
          id: 'r2',
          address: 'VM-KOTAKB',
          body: 'Rs. 250.00 debited from your a/c XX1111 to SWIGGY on 11-Jan-2027. Avl Bal Rs. 750.00.',
          date: ts(2027, 1, 11, 10),
          box: 'inbox',
        },
        {
          id: 'r3',
          address: 'VM-HDFCBK',
          body: 'Rs. 5,000.00 credited to your a/c XX2222 on 10-Jan-2027. Avl Bal Rs. 5,000.00.',
          date: ts(2027, 1, 10, 12),
          box: 'inbox',
        },
      ],
      'device',
    );
    // Keep app-only sent copy
    await recordSent({ id: 'local-99', threadId: '', address: '+919876543210', date: ts(2027, 1, 12), subId: 1 }, 'local note');
    // User edits: cash, rename, category edit, adjustment
    await repo.saveCash({ direction: 'debit', amountPaise: 5000, categoryId: 'food', note: 'Tea', occurredAt: ts(2027, 1, 12) });
    const accts = await repo.listAccounts();
    const kotak = accts.find((a) => a.last === '1111')!;
    const hdfc = accts.find((a) => a.last === '2222')!;
    await repo.renameAccount(kotak.key, 'Main Salary');
    const kotakTxns = await repo.accountAllTxns(kotak.key);
    await repo.saveTxnEdits(kotakTxns[1].id, { categoryId: 'groceries', excluded: true });
    await repo.setUserBalance(kotak.key, 99900, ts(2027, 1, 13));

    const res1 = await recalculateAccounts({ removeAdjustments: false });
    expect(res1.scope).toBe('all');
    expect(res1.removedAdjustments).toBe(0);

    // Local sent message, cash, name, category edit, excluded flag, and adjustment all survive!
    const localRows = await db().getAllAsync<{ id: string }>(`SELECT id FROM messages WHERE device_id = 'local-99'`);
    expect(localRows).toHaveLength(1);
    const cashRows = await db().getAllAsync<{ id: string }>(`SELECT id FROM txns WHERE source = 'manual'`);
    expect(cashRows).toHaveLength(1);
    expect((await repo.getAccount(kotak.key))?.displayName).toBe('Main Salary');
    const edited = await repo.getTxn(kotakTxns[1].id);
    expect(edited?.cat).toBe('groceries');
    expect(edited?.excluded).toBe(1);
    const bal1 = await repo.accountBalances(ts(2027, 1, 14));
    expect(bal1.find((b) => b.accountKey === kotak.key)?.balancePaise).toBe(99900);
    expect(bal1.find((b) => b.accountKey === hdfc.key)?.balancePaise).toBe(500000);

    // Running twice yields identical results
    const res2 = await recalculateAccounts({ removeAdjustments: false });
    expect(res2.diffs.every((d) => !d.changed)).toBe(true);
  });

  it('recalculating one account never changes another account, and optionally removes only its adjustments', async () => {
    await freshDb();
    await importMessages(
      [
        {
          id: 'a1',
          address: 'VM-KOTAKB',
          body: 'Rs. 1,000.00 credited to your a/c XX3333 on 10-Jan-2027. Avl Bal Rs. 1,000.00.',
          date: ts(2027, 1, 10, 9),
          box: 'inbox',
        },
        {
          id: 'a2',
          address: 'VM-HDFCBK',
          body: 'Rs. 4,000.00 credited to your a/c XX4444 on 10-Jan-2027. Avl Bal Rs. 4,000.00.',
          date: ts(2027, 1, 10, 12),
          box: 'inbox',
        },
      ],
      'device',
    );
    const accts = await repo.listAccounts();
    const a = accts.find((x) => x.last === '3333')!;
    const b = accts.find((x) => x.last === '4444')!;
    await repo.setUserBalance(a.key, 123400, ts(2027, 1, 11));
    await repo.setUserBalance(b.key, 777700, ts(2027, 1, 11));

    const res = await recalculateAccounts({ accountKey: a.key, removeAdjustments: true });
    expect(res.scope).toBe('account');
    expect(res.removedAdjustments).toBe(1);
    expect(res.diffs).toHaveLength(1);
    expect(res.diffs[0]).toMatchObject({ accountKey: a.key, oldPaise: 123400, newPaise: 100000, changed: true });

    // Other account's user adjustment MUST remain completely untouched
    const bals = await repo.accountBalances(ts(2027, 1, 12));
    expect(bals.find((x) => x.accountKey === a.key)?.balancePaise).toBe(100000);
    expect(bals.find((x) => x.accountKey === b.key)?.balancePaise).toBe(777700);
    expect(bals.find((x) => x.accountKey === b.key)?.source).toBe('user');
  });
});

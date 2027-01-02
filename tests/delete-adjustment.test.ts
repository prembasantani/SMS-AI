import { describe, expect, it } from 'vitest';

import { __setDbForTests, db, migrate, type Db } from '../src/db/database';
import { buildAccountTimeline, computeMonthBalances, monthRange } from '../src/db/ledger';
import * as repo from '../src/db/repo';
import { importMessages, rebuildFromSms } from '../src/db/sync';
import { SQLiteDatabase } from './shims/expo-sqlite';

async function freshDb(): Promise<void> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
}

const ts = (y: number, m: number, d: number, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime();

async function seedBank() {
  await freshDb();
  await importMessages(
    [
      {
        id: 'm1',
        address: 'VM-KOTAKB',
        body: 'Rs. 1,000.00 credited to your a/c XX4321 on 15-Dec-2026. Avl Bal Rs. 1,000.00.',
        date: ts(2026, 12, 15, 10),
        box: 'inbox',
      },
      {
        id: 'm2',
        address: 'VM-KOTAKB',
        body: 'Rs. 200.00 debited from your a/c XX4321 on 05-Jan-2027. Avl Bal Rs. 800.00.',
        date: ts(2027, 1, 5, 12),
        box: 'inbox',
      },
    ],
    'device',
  );
  const acc = (await repo.listAccounts()).find((a) => a.last === '4321')!;
  return acc.key;
}

describe('delete my own adjustments', () => {
  it('deletes the only adjustment, clears user_balance, hides it from statement and keeps one line in History', async () => {
    const key = await seedBank();
    await repo.setUserBalance(key, 50000, ts(2027, 1, 6, 10)); // ₹500
    let bal = (await repo.accountBalances(ts(2027, 1, 10))).find((b) => b.accountKey === key)!;
    expect(bal.balancePaise).toBe(50000);
    expect(bal.source).toBe('user');

    const auditsBefore = await repo.listAuditForAccount(key);
    expect(auditsBefore).toHaveLength(1);
    const preview = await repo.previewDeleteAdjustment(auditsBefore[0].id, ts(2027, 1, 10));
    expect(preview?.resultingPaise).toBe(80000);
    expect(preview?.resultingSource).toBe('bank');

    expect(await repo.deleteAdjustment(auditsBefore[0].id)).toBe(true);

    // Cleared from account_state so sync/rebuild/restart never restores it
    const st = await db().getFirstAsync<{ user_balance_paise: number | null; user_balance_at: number | null }>(
      'SELECT user_balance_paise, user_balance_at FROM account_state WHERE key = ?',
      key,
    );
    expect(st?.user_balance_paise).toBeNull();
    expect(st?.user_balance_at).toBeNull();

    // Balance returns to SMS calculation (₹800)
    bal = (await repo.accountBalances(ts(2027, 1, 10))).find((b) => b.accountKey === key)!;
    expect(bal.balancePaise).toBe(80000);
    expect(bal.source).toBe('bank');

    // History keeps one line saying removed; Statement timeline hides it
    const auditsAfter = await repo.listAuditForAccount(key);
    expect(auditsAfter).toHaveLength(1);
    expect(auditsAfter[0].kind).toBe('balance_removed');
    expect(auditsAfter[0].label).toMatch(/removed/i);
    expect(buildAccountTimeline([], auditsAfter)).toHaveLength(0);

    // Rebuilding from SMS never brings the deleted adjustment back
    await rebuildFromSms();
    const stAfterRebuild = await db().getFirstAsync<{ user_balance_paise: number | null }>(
      'SELECT user_balance_paise FROM account_state WHERE key = ?',
      key,
    );
    expect(stAfterRebuild?.user_balance_paise ?? null).toBeNull();
  });

  it('deletes the latest adjustment while keeping an older adjustment active', async () => {
    const key = await seedBank();
    await repo.setUserBalance(key, 150000, ts(2027, 1, 2, 9)); // older: ₹1,500 (then -₹200 -> ₹1,300)
    await repo.setUserBalance(key, 40000, ts(2027, 1, 8, 9)); // latest: ₹400

    const audits = await repo.listAuditForAccount(key);
    const latest = audits.find((a) => a.after_paise === 40000)!;
    // The older user anchor is dated 02-Jan (₹1,500), followed by the 05-Jan bank SMS stating ₹800.
    // So deleting the 08-Jan user anchor reverts the closing balance to the 05-Jan bank balance (₹800)
    // while keeping the 02-Jan user adjustment stored in account_state.
    const preview = await repo.previewDeleteAdjustment(latest.id, ts(2027, 1, 10));
    expect(preview?.resultingPaise).toBe(80000);
    expect(preview?.resultingSource).toBe('bank');

    expect(await repo.deleteAdjustment(latest.id)).toBe(true);
    const bal = (await repo.accountBalances(ts(2027, 1, 10))).find((b) => b.accountKey === key)!;
    expect(bal.balancePaise).toBe(80000);
    expect(bal.source).toBe('bank');

    const st = await db().getFirstAsync<{ user_balance_paise: number | null }>(
      'SELECT user_balance_paise FROM account_state WHERE key = ?',
      key,
    );
    expect(st?.user_balance_paise).toBe(150000);
  });

  it('deletes an older adjustment while keeping the latest adjustment intact', async () => {
    const key = await seedBank();
    await repo.setUserBalance(key, 150000, ts(2027, 1, 2, 9)); // older
    await repo.setUserBalance(key, 60000, ts(2027, 1, 8, 9)); // latest

    const audits = await repo.listAuditForAccount(key);
    const older = audits.find((a) => a.after_paise === 150000)!;
    expect(await repo.deleteAdjustment(older.id)).toBe(true);

    const bal = (await repo.accountBalances(ts(2027, 1, 10))).find((b) => b.accountKey === key)!;
    expect(bal.balancePaise).toBe(60000);
    const jan = monthRange(ts(2027, 1, 10));
    const mb = computeMonthBalances(bal.ledger, bal.anchors, jan.start, jan.end, false);
    // Opening reverts to Dec SMS balance (₹1,000), closing stays at latest adjustment (₹600)
    expect(mb.openingPaise).toBe(100000);
    expect(mb.closingPaise).toBe(60000);
  });

  it('deletes an adjustment dated at a month opening and updates opening/closing cleanly', async () => {
    const key = await seedBank();
    const jan = monthRange(ts(2027, 1, 10));
    await repo.setUserBalance(key, 250000, jan.start); // ₹2,500 at opening of Jan

    let bal = (await repo.accountBalances(ts(2027, 1, 10))).find((b) => b.accountKey === key)!;
    let mb = computeMonthBalances(bal.ledger, bal.anchors, jan.start, jan.end, false);
    expect(mb.openingPaise).toBe(250000);
    // Closing is ₹800 because the 05-Jan bank SMS explicitly states Avl Bal Rs. 800.00.
    expect(mb.closingPaise).toBe(80000);

    const audits = await repo.listAuditForAccount(key);
    expect(await repo.deleteAdjustment(audits[0].id)).toBe(true);

    bal = (await repo.accountBalances(ts(2027, 1, 10))).find((b) => b.accountKey === key)!;
    mb = computeMonthBalances(bal.ledger, bal.anchors, jan.start, jan.end, false);
    expect(mb.openingPaise).toBe(100000);
    expect(mb.closingPaise).toBe(80000);
  });

  it('refuses to delete SMS transactions or non-adjustment audit rows', async () => {
    const key = await seedBank();
    const txns = await repo.accountAllTxns(key);
    expect(txns.length).toBeGreaterThan(0);
    expect(await repo.deleteAdjustment(txns[0].id)).toBe(false);
    expect(await repo.deleteAdjustment('nonexistent')).toBe(false);
    await repo.saveTxnEdits(txns[0].id, { categoryId: 'food' });
    const audits = await repo.listAuditForAccount(key);
    const catEdit = audits.find((a) => a.kind === 'txn_category')!;
    expect(await repo.deleteAdjustment(catEdit.id)).toBe(false);
  });
});

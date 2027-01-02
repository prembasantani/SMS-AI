import { describe, expect, it } from 'vitest';

import { analyze } from '../src/core';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import { computeMonthBalances, computePortfolioSummary, monthRange } from '../src/db/ledger';
import * as repo from '../src/db/repo';
import { importMessages } from '../src/db/sync';
import { SQLiteDatabase } from './shims/expo-sqlite';

async function freshDb(): Promise<void> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
}

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
const DEC = monthRange(day(2026, 12, 1));
const JAN = monthRange(day(2027, 1, 1));
const sms = (id: string, address: string, body: string, date: number) => ({ id, address, body, date, box: 'inbox' as const, read: true });
const only = async () => (await repo.accountBalances(day(2027, 1, 20)))[0];

describe('credit card outstanding is the running ledger', () => {
  const card = (id: string, body: string, date: number) => sms(id, 'VM-SBICRD', body, date);

  it('adds spends across months and subtracts payments; statement due never replaces it', async () => {
    await freshDb();
    await importMessages(
      [
        card('a', 'Rs.24,692.00 spent on your SBI Credit Card ending 1002 at AMAZON on 12/12/26.', day(2026, 12, 12)),
        card('b', 'E-statement of SBI Credit Card ending XX1002 dated 20/12/2026 has been mailed. Total Amt Due Rs 10002; Min Amt Due Rs 500; due by 09/01/2027.', day(2026, 12, 20)),
        card('c', 'Rs.374.00 spent on your SBI Credit Card ending 1002 at SWIGGY on 02/01/27.', day(2027, 1, 2)),
      ],
      'device',
    );
    expect((await only()).outstandingPaise).toBe(25_066_00);
    await importMessages([card('d', 'We have received payment of Rs.5,000.00 via UPI & the same has been credited to your SBI Credit Card.', day(2027, 1, 5))], 'device');
    const b = await only();
    expect(b.outstandingPaise).toBe(20_066_00);
    expect(computePortfolioSummary([{ kind: 'credit_card', balancePaise: b.balancePaise, outstandingPaise: b.outstandingPaise }])).toMatchObject({
      totalAssetsPaise: 0,
      totalLiabilitiesPaise: 20_066_00,
      netWorthPaise: -20_066_00,
    });
  });

  it('never turns overpayment into extra credit', async () => {
    await freshDb();
    const spend = (id: string, rs: number, d: number) => card(id, `Rs.${rs}.00 spent on your SBI Credit Card ending 1002 at SHOP on 0${d}/01/27.`, day(2027, 1, d));
    const pay = (id: string, rs: number, d: number) => card(id, `We have received payment of Rs.${rs}.00 via UPI & the same has been credited to your SBI Credit Card.`, day(2027, 1, d));
    await importMessages([spend('a', 1000, 1), spend('b', 500, 2), pay('c', 1200, 3)], 'device');
    expect((await only()).outstandingPaise).toBe(300_00);
    await importMessages([pay('d', 500, 4)], 'device');
    expect((await only()).outstandingPaise).toBe(0);
    await importMessages([spend('e', 100, 5)], 'device');
    expect((await only()).outstandingPaise).toBe(100_00);
  });

  it('moves from a user-set outstanding', async () => {
    await freshDb();
    await importMessages([card('a', 'Rs.374.00 spent on your SBI Credit Card ending 1002 at SWIGGY on 02/01/27.', day(2027, 1, 2))], 'device');
    await repo.setUserOutstanding((await only()).accountKey, 12_000_00, day(2027, 1, 3));
    await importMessages([card('b', 'Rs.100.00 spent on your SBI Credit Card ending 1002 at ZOMATO on 04/01/27.', day(2027, 1, 4))], 'device');
    expect((await only()).outstandingPaise).toBe(12_100_00);
  });
});

describe('balance correction at the opening of a month', () => {
  it('shows December closing 300, January opening 315 and closing 15, with the edit dated in January', async () => {
    await freshDb();
    await importMessages(
      [
        sms('a', 'VK-HDFCBK', 'Rs.100.00 debited from A/c XX4321 on 10-12-26 to CAFE (UPI Ref 111222333). Avl Bal Rs.300.00', day(2026, 12, 10)),
        sms('b', 'VK-HDFCBK', 'Rs.300.00 debited from A/c XX4321 on 03-01-27 to SHOP (UPI Ref 222333444).', day(2027, 1, 3)),
      ],
      'device',
    );
    const key = (await repo.listAccounts())[0].key;
    await repo.setUserBalance(key, 315_00, JAN.start);
    const b = await only();
    expect(b.balancePaise).toBe(15_00);
    expect(computeMonthBalances(b.ledger, b.anchors, DEC.start, DEC.end)).toMatchObject({ closingPaise: 300_00 });
    expect(computeMonthBalances(b.ledger, b.anchors, JAN.start, JAN.end)).toMatchObject({ openingPaise: 315_00, closingPaise: 15_00 });
    const audits = await repo.listAuditForAccount(key);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ before_paise: 300_00, after_paise: 315_00, created_at: JAN.start });
    await repo.setUserBalance(key, 315_00, JAN.start);
    expect(await repo.listAuditForAccount(key)).toHaveLength(1);
  });

  it('calculates a balance from the transactions alone', async () => {
    await freshDb();
    await importMessages(
      [
        sms('a', 'VK-HDFCBK', 'Rs.500.00 credited to A/c XX4321 on 01-01-27 (UPI Ref 333444555).', day(2027, 1, 1)),
        sms('b', 'VK-HDFCBK', 'Rs.120.00 debited from A/c XX4321 on 02-01-27 to SHOP (UPI Ref 444555666).', day(2027, 1, 2)),
      ],
      'device',
    );
    expect((await only()).balancePaise).toBe(380_00);
  });
});

describe('own account vs payee', () => {
  it('reads "payee credited from your a/c" as our debit', () => {
    const t = analyze(sms('p', 'VM-TBSBSMS', 'Customer XXXX9999 has been credited with Rs 5.00 in Kotak Bank account from your A/c XX1735. -TBSB Bank', day(2027, 1, 1))).txn!;
    expect(t).toMatchObject({ direction: 'debit', amountPaise: 500 });
    expect(t.account?.key).toBe('tbsb:bank:1735');
  });

  it('keeps XX417 and XX6417 as one account', async () => {
    await freshDb();
    await importMessages(
      [
        sms('a', 'VM-ICICIB', 'Your ICICI Bank Account XX6417 is credited with Rs 500.00 on 01-Jan-27.', day(2027, 1, 1)),
        sms('b', 'VM-ICICIB', 'ICICI Bank Acct XX417 debited for Rs 50.00 on 02-Jan-27; TMT BUS credited. UPI:700000000001.', day(2027, 1, 2)),
      ],
      'device',
    );
    const list = await repo.accountBalances(day(2027, 1, 20));
    expect(list).toHaveLength(1);
    expect(list[0].balancePaise).toBe(450_00);
  });

  it('files a bus fare under travel', () => {
    expect(analyze(sms('c', 'VM-HDFCBK', 'Rs.20.00 debited from A/c XX4321 on 02-01-27 to TMT BUS (UPI Ref 111222333).', day(2027, 1, 2))).txn!.categoryId).toBe('travel');
  });
});

describe('archive, delete, unread and mute', () => {
  it('hides a chat without losing its money, restores it, and a new message brings it back', async () => {
    await freshDb();
    await importMessages([sms('a', 'VK-HDFCBK', 'Rs.100.00 debited from A/c XX4321 on 01-01-27 to CAFE (UPI Ref 111222333).', day(2027, 1, 1))], 'device');
    const inbox = async () => (await repo.listThreadsForTab('transactions')).length;
    const key = (await repo.listThreadsForTab('transactions'))[0].key;

    await repo.markThreadUnread(key);
    expect((await repo.getThread(key))!.unread).toBe(1);
    await repo.setMuted(key, true);
    expect((await repo.getThread(key))!.muted).toBe(1);

    await repo.setThreadFolder(key, 'deleted');
    expect(await inbox()).toBe(0);
    expect(await repo.listFolder('deleted')).toHaveLength(1);
    expect(await repo.accountBalances(day(2027, 1, 20))).toHaveLength(1);

    await repo.setThreadFolder(key, null);
    expect(await inbox()).toBe(1);

    await repo.setThreadFolder(key, 'archived');
    await importMessages([sms('b', 'VK-HDFCBK', 'Rs.10.00 debited from A/c XX4321 on 01-01-27 to TEA (UPI Ref 112223334).', Date.now() + 60_000)], 'device');
    expect(await inbox()).toBe(1);
    expect((await repo.getThread(key))!.muted).toBe(1);
  });
});

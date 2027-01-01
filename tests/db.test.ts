/**
 * src/db against a real SQLite (node:sqlite behind the expo-sqlite shim, see vitest.config.mts): the v1 -> v2
 * migration in place, account resolution, learned mappings, card links, balances, tabs, groups and the
 * parser report.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { SQLiteDatabase } from './shims/expo-sqlite';
import { MIGRATIONS } from '../src/db/schema';
import { __setDbForTests, migrate, type Db } from '../src/db/database';
import * as repo from '../src/db/repo';
import { importMessages, syncNow } from '../src/db/sync';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 5, 0);
let seq = 0;
const m = (address: string, body: string, date: number, extra: { box?: 'inbox' | 'sent'; read?: boolean } = {}) => ({
  id: `m${++seq}`,
  address,
  body,
  date,
  ...extra,
});

async function freshDb(): Promise<SQLiteDatabase> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
  return d;
}

const txnOf = async (d: SQLiteDatabase, body: string) =>
  (await d.getFirstAsync<{ id: string; acct: string | null; account_match: string | null; unassigned_reason: string | null }>(
    'SELECT v.id, v.acct, v.account_match, v.unassigned_reason FROM v_txns v JOIN messages x ON x.id = v.message_id WHERE x.body = ?',
    body,
  ))!;

describe('migration v1 -> v2 in place', () => {
  it('keeps every v1 row and user edit, then the first sync re-parses the old RBL alert', async () => {
    const d = new SQLiteDatabase();
    await d.execAsync(MIGRATIONS[0]);
    await d.execAsync('PRAGMA user_version = 1');
    const rblBody = 'XXXX4723 RBL Bank credit card: Rs 300 debited at UBER INDIA on 02 Jan';
    const hdfcBody = 'Rs.640.00 debited from a/c **3021 on 03-01-27 to VPA zomato.payu@hdfcbank(UPI Ref No 700398765432).';
    const at = Date.UTC(2027, 0, 2, 6);
    // v1 state exactly as v1 wrote it (RBL on the wrong account)
    await d.runAsync(
      `INSERT INTO messages (id, fp, source, device_id, device_thread_id, thread_key, address, body, date, read, box, sub_id, bucket, type, sender_name, otp)
       VALUES ('d:1', 'i|RBLBNK|1|a', 'device', '1', '7', 'RBLBNK', 'VM-RBLBNK', ?, ?, 1, 'inbox', -1, 'important', 'transaction', 'RBL Bank', NULL),
              ('d:2', 'i|HDFCBK|2|b', 'device', '2', '8', 'HDFCBK', 'VM-HDFCBK', ?, ?, 0, 'inbox', -1, 'important', 'transaction', 'HDFC Bank', NULL),
              ('d:3', 'o|9876543210|3|c', 'device', '3', '9', '9876543210', '+919876543210', 'On my way', ?, 1, 'sent', -1, 'important', 'personal', '+919876543210', NULL)`,
      rblBody, at, hdfcBody, at + 1000, at + 2000,
    );
    await d.runAsync(
      `INSERT INTO accounts (key, source, issuer_id, issuer_name, kind, last, balance_paise, balance_at, avail_limit_paise, limit_at, first_seen, last_seen)
       VALUES ('rbl:bank:4723', 'device', 'rbl', 'RBL Bank', 'bank', '4723', NULL, NULL, NULL, NULL, ?, ?),
              ('hdfc:bank:3021', 'device', 'hdfc', 'HDFC Bank', 'bank', '3021', 1234500, ?, NULL, NULL, ?, ?)`,
      at, at, at - DAY, at, at,
    );
    await d.runAsync(
      `INSERT INTO txns (id, source, message_id, account_key, direction, amount_paise, counterparty, counterparty_norm, category_id, is_transfer, reference, balance_paise, avail_limit_paise, occurred_at, duplicate_of, note)
       VALUES ('i|RBLBNK|1|a', 'device', 'd:1', 'rbl:bank:4723', 'debit', 30000, 'Uber India', 'uber india', 'travel', 0, NULL, NULL, NULL, ?, NULL, NULL),
              ('i|HDFCBK|2|b', 'device', 'd:2', 'hdfc:bank:3021', 'debit', 64000, 'zomato', 'zomato', 'food', 0, '700398765432', NULL, NULL, ?, NULL, NULL),
              ('m:cash1', 'manual', NULL, 'cash', 'debit', 5000, 'tea', 'tea', 'food', 0, NULL, NULL, NULL, ?, NULL, 'tea')`,
      at, at + 1000, at,
    );
    await d.runAsync(`INSERT INTO txn_edits (fp, category_id, account_key, excluded, updated_at) VALUES ('i|HDFCBK|2|b', 'shopping', NULL, NULL, 1)`);
    await d.runAsync(`INSERT INTO category_overrides (counterparty, category_id) VALUES ('uber india', 'travel')`);
    await d.runAsync(`INSERT INTO budgets (id, limit_paise) VALUES ('overall', 2000000)`);
    await d.runAsync(`INSERT INTO settings (key, value) VALUES ('theme', 'dark'), ('sync.full_done', '1')`);
    await repoRefresh(d, ['RBLBNK', 'HDFCBK', '9876543210']);

    await migrate(d as unknown as Db);
    expect((await d.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))!.user_version).toBe(MIGRATIONS.length);
    __setDbForTests(d as unknown as Db);

    // v1 data intact and readable through the old and new API before any re-parse
    expect((await d.getAllAsync('SELECT id FROM txns ORDER BY id')).length).toBe(3);
    const stated = await d.getAllAsync<{ account_key: string; paise: number }>('SELECT account_key, paise FROM stated_balances');
    expect(stated).toEqual([{ account_key: 'hdfc:bank:3021', paise: 1234500 }]);
    expect((await repo.listAccounts()).map((a) => a.key).sort()).toEqual(['hdfc:bank:3021', 'rbl:bank:4723']);
    const tabs = await repo.listTabs();
    expect(tabs.find((t) => t.tab === 'transactions')?.unread).toBe(1);
    expect((await repo.getTxn('i|HDFCBK|2|b'))!.cat).toBe('shopping');

    // first start of v2: the parser version changed, so stored messages are analysed again
    await syncNow();
    expect(await repo.getSetting('parser.version')).toBe('2');
    const rbl = (await repo.getTxn('i|RBLBNK|1|a'))!;
    expect(rbl.acct).toBe('rbl:credit_card:4723');
    expect(rbl.parsed_by).toBe('template:rbl.card_mask_first');
    expect((await repo.listAccounts()).map((a) => a.key).sort()).toEqual(['hdfc:bank:3021', 'rbl:credit_card:4723']);
    // user data survived the re-parse
    expect((await repo.getTxn('i|HDFCBK|2|b'))!.cat).toBe('shopping');
    expect(await repo.listOverrides()).toEqual({ 'uber india': 'travel' });
    expect((await repo.listBudgets())[0].limitPaise).toBe(2000000);
    expect(await repo.getSetting('theme')).toBe('dark');
    expect(await d.getFirstAsync(`SELECT id FROM txns WHERE id = 'm:cash1'`)).toBeTruthy();
    const sent = await repo.listMessages('9876543210', 10);
    expect(sent[0].isMine).toBe(true);
  });
});

/** v1 had no exported thread refresh for raw inserts; reuse the repo one. */
async function repoRefresh(d: SQLiteDatabase, keys: string[]) {
  __setDbForTests(d as unknown as Db);
  await repo.refreshThreadsTx(keys);
}

describe('account resolution in the database', () => {
  let d: SQLiteDatabase;
  beforeEach(async () => {
    d = await freshDb();
  });

  it('merges a 3-digit mask into the one 4-digit account (owner ICICI XX417 -> 6417)', async () => {
    const owner = 'ICICI Bank Savings Account XX417 is debited for Rs 10.00 on 30-Dec-26 at 09:54:11 for payment to Mr YAMEEN from UPI App. UPI Ref. No.: 636428497300.';
    await importMessages([
      m('AX-ICICIT', 'ICICI Bank Acct XX6417 debited for Rs 250.00 on 28-Dec-26; SWIGGY credited. UPI:636400001111.', T0),
      m('AX-ICICIT', owner, T0 + DAY),
    ]);
    expect((await repo.listAccounts()).map((a) => a.key)).toEqual(['icici:bank:6417']);
    expect(await txnOf(d, owner)).toMatchObject({ acct: 'icici:bank:6417', account_match: 'suffix' });
    expect(await repo.unassignedCount()).toBe(0);
  });

  it('6712 and 6112 stay separate; a 3-digit mask matching both is unassigned', async () => {
    const amb = 'Your A/C XX712 Debited INR 50.00 on 02/01/27. Avl Balance INR 950.00-SBI';
    await importMessages([
      m('VM-SBIINB', 'Your A/C XXXXX6712 Credited INR 100.00 on 01/01/27. Avl Balance INR 1,000.00-SBI', T0),
      m('VM-SBIINB', 'Your A/C XXXXX6112 Credited INR 100.00 on 01/01/27. Avl Balance INR 2,000.00-SBI', T0 + 1000),
      m('VM-SBIINB', 'Your A/C XXXXX1712 Credited INR 100.00 on 01/01/27. Avl Balance INR 3,000.00-SBI', T0 + 2000),
      m('VM-SBIINB', amb, T0 + DAY),
    ]);
    expect((await repo.listAccounts()).map((a) => a.key).sort()).toEqual(['sbi:bank:1712', 'sbi:bank:6112', 'sbi:bank:6712']);
    expect(await txnOf(d, amb)).toMatchObject({ acct: null, account_match: null, unassigned_reason: 'several accounts match these digits' });
    const u = await repo.unassigned();
    expect(u.map((t) => t.body)).toEqual([amb]);
  });

  it('attaches a digit-less SBI Card payment to the only SBI card', async () => {
    const pay = 'We have received payment of Rs.2,023.80 via BBPS & the same has been credited to your SBI Credit Card. Your available limit is Rs.20,965.44.';
    await importMessages([
      m('VM-SBICRD', pay, T0 + DAY),
      m('VM-SBICRD', 'Rs.1,499.00 spent on your SBI Credit Card ending 0921 at AMAZON on 12/12/26. Available limit Rs.18,941.64', T0),
    ]);
    expect(await txnOf(d, pay)).toMatchObject({ acct: 'sbicard:credit_card:0921', account_match: 'only-candidate' });
    const bal = (await repo.accountBalances(T0 + 2 * DAY)).find((b) => b.accountKey === 'sbicard:credit_card:0921')!;
    expect(bal).toMatchObject({ availableLimitPaise: 2096544, source: 'bank', estimated: false, kind: 'credit_card' });
  });

  it('learns a mapping from a manual assignment and applies it to existing and future messages', async () => {
    const a1 = 'Dear Customer, Rs 750.00 debited from your A/c XX1290 on 14-12-26 to ZEPTO. Ref 634834343435. -Mahesh Urban Co-op Bank';
    const a2 = 'Dear Customer, Rs 120.00 debited from your A/c XX1290 on 15-12-26 to DMART. Ref 634834343436. -Mahesh Urban Co-op Bank';
    const a3 = 'Dear Customer, Rs 99.00 debited from your A/c XX1290 on 16-12-26 to BIGBASKET. Ref 634834343437. -Mahesh Urban Co-op Bank';
    await importMessages([
      m('VM-SARSWT', 'Dear Customer, Rs 100.00 debited from your A/c XX4455 on 01-12-26 to ZEPTO. Ref 634834340000. -Saraswat Bank', T0),
      m('VM-MHURBN', a1, T0 + DAY),
      m('VM-MHURBN', a2, T0 + 2 * DAY),
    ]);
    expect(await repo.unassignedCount()).toBe(2);
    const t1 = await txnOf(d, a1);
    await repo.setTxnAccount(t1.id, 'saraswat:bank:4455');
    expect(await txnOf(d, a2)).toMatchObject({ acct: 'saraswat:bank:4455', account_match: 'exact' });
    await importMessages([m('VM-MHURBN', a3, T0 + 3 * DAY)]);
    expect((await txnOf(d, a3)).acct).toBe('saraswat:bank:4455');
    const rules = await repo.listAccountRules();
    expect(rules).toEqual([{ id: 'device|hdr:MHURBN|account|1290', description: 'Sender MHURBN account ending 1290', accountKey: 'saraswat:bank:4455' }]);
    await repo.removeAccountRule(rules[0].id);
    expect((await txnOf(d, a2)).acct).toBeNull();
    // the one the owner picked by hand stays
    expect((await txnOf(d, a1)).acct).toBe('saraswat:bank:4455');
  });
});

describe('debit card links and balances', () => {
  let d: SQLiteDatabase;
  beforeEach(async () => {
    d = await freshDb();
  });

  it('auto-links a debit card to the only bank account; its spends count for the bank balance and statement', async () => {
    await importMessages([
      m('VM-HDFCBK', 'Rs.640.00 debited from HDFC Bank A/c XX3021 on 01-12-26 to VPA zomato@hdfcbank. Avl bal INR 10,000.00', T0),
      m('VM-HDFCBK', 'Rs.450.00 debited from HDFC Bank Debit Card xx6190 at DMART on 2026-12-02', T0 + DAY),
      m('VM-HDFCBK', 'Rs.2,000.00 credited to HDFC Bank A/c XX3021 on 03-12-26 from VPA ravi@okicici (UPI 700311122233)', T0 + 2 * DAY),
    ]);
    const accs = await repo.listAccounts();
    const card = accs.find((a) => a.key === 'hdfc:debit_card:6190')!;
    expect(card).toMatchObject({ linkedTo: 'hdfc:bank:3021', linkAuto: true, isDebitCard: true });
    expect(accs.find((a) => a.key === 'hdfc:bank:3021')!.linkedCards).toEqual(['hdfc:debit_card:6190']);
    const bals = await repo.accountBalances(T0 + 3 * DAY);
    expect(bals.find((b) => b.accountKey === 'hdfc:bank:3021')).toMatchObject({ balancePaise: 1_155_000, source: 'bank', anchorAt: T0, estimated: true });
    expect(bals.find((b) => b.accountKey === 'hdfc:debit_card:6190')).toMatchObject({ balancePaise: null, linkedTo: 'hdfc:bank:3021', spentThisMonthPaise: 45_000 });
    expect((await repo.statement('hdfc:bank:3021', 10)).length).toBe(3);

    await repo.linkCard('hdfc:debit_card:6190', null);
    const after = (await repo.listAccounts()).find((a) => a.key === 'hdfc:debit_card:6190')!;
    expect(after).toMatchObject({ linkedTo: null, linkAuto: false });
    expect((await repo.accountBalances(T0 + 3 * DAY)).find((b) => b.accountKey === 'hdfc:bank:3021')!.balancePaise).toBe(1_200_000);
    await repo.linkCard('hdfc:debit_card:6190', 'hdfc:bank:3021');
    expect((await repo.listAccounts()).find((a) => a.key === 'hdfc:debit_card:6190')).toMatchObject({ linkedTo: 'hdfc:bank:3021', linkAuto: false });
    await expect(repo.linkCard('hdfc:bank:3021', null)).rejects.toThrow();
  });

  it('does not auto-link when the issuer has two bank accounts', async () => {
    await importMessages([
      m('VM-HDFCBK', 'Rs.10.00 debited from HDFC Bank A/c XX3021 on 01-12-26 to VPA a@hdfcbank.', T0),
      m('VM-HDFCBK', 'Rs.10.00 debited from HDFC Bank A/c XX9988 on 01-12-26 to VPA b@hdfcbank.', T0 + 1000),
      m('VM-HDFCBK', 'Rs.450.00 debited from HDFC Bank Debit Card xx6190 at DMART on 2026-12-02', T0 + DAY),
    ]);
    expect((await repo.listAccounts()).find((a) => a.key === 'hdfc:debit_card:6190')).toMatchObject({ linkedTo: null, linkAuto: false });
  });

  it('no anchor with transactions: derives net estimate until the user sets one', async () => {
    await importMessages([m('VM-KOTAKB', 'Sent Rs.150.00 from Kotak Bank AC X5521 to rapido@okaxis on 01-12-26.UPI Ref 634822223333.', T0 + DAY)]);
    const b0 = (await repo.accountBalances(T0 + 2 * DAY))[0];
    expect(b0).toMatchObject({ balancePaise: -15_000, source: 'txns', estimated: true, derivedFromTxns: true, spentThisMonthPaise: 15_000 });
    await repo.setUserBalance('kotak:bank:5521', 500_000, T0);
    expect((await repo.accountBalances(T0 + 2 * DAY))[0]).toMatchObject({ balancePaise: 485_000, source: 'user', estimated: true, derivedFromTxns: false });
    await repo.clearUserBalance('kotak:bank:5521');
    expect((await repo.accountBalances(T0 + 2 * DAY))[0]).toMatchObject({ balancePaise: -15_000, source: 'txns', estimated: true });
    await expect(repo.setUserBalance('nope:bank:1', 1)).rejects.toThrow();
  });
});

describe('tabs, groups and messages', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('puts each thread in one primary tab and counts unread threads', async () => {
    await importMessages([
      m('+919812345678', 'Papa, I reached the hostel.', T0, { read: false }),
      m('VM-HDFCBK', 'Rs.640.00 debited from HDFC Bank A/c XX3021 on 01-12-26 to VPA zomato@hdfcbank.', T0, { read: false }),
      m('AX-MYNTRA', '7731 is your Myntra login OTP. Valid for 10 min. Do not share.', T0),
      m('VM-BLUDRT', 'Your shipment AWB 12345678 is out for delivery today.', T0 + 1000, { read: false }),
      m('AD-FLPKRT-P', 'Big Billion Days! Flat 70% off on top brands. Shop now at flipkart.com', T0),
      m('+919900112233', 'Congratulations! You won a lottery of Rs 25 lakh. Click bit.ly/xyz to claim now', T0),
    ]);
    const tabOf = async (key: string) => (await repo.getThread(key))!.tab;
    expect(await tabOf('9812345678')).toBe('personal');
    expect(await tabOf('HDFCBK')).toBe('transactions');
    expect(await tabOf('MYNTRA')).toBe('updates');
    expect(await tabOf('BLUDRT')).toBe('updates');
    expect(await tabOf('FLPKRT')).toBe('promotions');
    expect(await tabOf('9900112233')).toBe('spam');
    const tabs = await repo.listTabs();
    expect(tabs.map((t) => [t.tab, t.unread])).toEqual([['personal', 1], ['transactions', 1], ['updates', 1], ['promotions', 0]]);
    expect((await repo.listThreadsForTab('updates')).map((t) => t.key)).toEqual(['BLUDRT', 'MYNTRA']);
    expect((await repo.listThreadsForTab('updates', { unreadOnly: true })).map((t) => t.key)).toEqual(['BLUDRT']);

    await repo.setBlocked('MYNTRA', true);
    expect((await repo.listThreadsForTab('spam')).map((t) => t.key).sort()).toEqual(['9900112233', 'MYNTRA']);
    expect((await repo.listThreadsForTab('updates')).map((t) => t.key)).toEqual(['BLUDRT']);
  });

  it('groups match by sender, keyword or type, and appear after the base tabs', async () => {
    await importMessages([
      m('VM-HDFCBK', 'Rs.640.00 debited from HDFC Bank A/c XX3021 on 01-12-26 to VPA zomato@hdfcbank.', T0, { read: false }),
      m('VM-BLUDRT', 'Your shipment AWB 12345678 is out for delivery today.', T0 + 1000),
      m('+919812345678', 'Dinner at 8 tonight?', T0 + 2000),
    ]);
    const id = await repo.saveGroup({ name: 'Money & parcels', icon: 'cube-outline', color: '#C2410C', rules: { senders: ['HDFC'], keywords: ['awb'] }, order: 1 });
    const g2 = await repo.saveGroup({ name: 'Chats', icon: '', color: '', rules: { types: ['personal', 'bogus' as never] }, order: 2 });
    expect((await repo.listThreadsForTab(`group:${id}`)).map((t) => t.key)).toEqual(['BLUDRT', 'HDFCBK']);
    expect((await repo.listThreadsForTab(`group:${g2}`)).map((t) => t.key)).toEqual(['9812345678']);
    const groups = await repo.listGroups();
    expect(groups[1]).toMatchObject({ name: 'Chats', icon: 'folder-outline', rules: { types: ['personal'] } });
    const tabs = await repo.listTabs();
    expect(tabs.slice(4)).toEqual([{ tab: `group:${id}`, label: 'Money & parcels', unread: 1 }, { tab: `group:${g2}`, label: 'Chats', unread: 0 }]);
    await repo.deleteGroup(id);
    expect((await repo.listGroups()).map((g) => g.id)).toEqual([g2]);
    await expect(repo.saveGroup({ name: ' ', icon: '', color: '', rules: {}, order: 0 })).rejects.toThrow();
  });

  it('marks the user\'s own messages', async () => {
    await importMessages([
      m('+919812345678', 'Coming?', T0),
      m('+919812345678', 'Yes, 10 min', T0 + 1000, { box: 'sent' }),
    ]);
    const msgs = await repo.listMessages('9812345678', 10);
    expect(msgs.map((x) => [x.body, x.isMine])).toEqual([['Yes, 10 min', true], ['Coming?', false]]);
  });
});

describe('parser report', () => {
  beforeEach(async () => {
    await freshDb();
  });

  it('lists unsure messages masked: digits to #, amounts and last-4 kept, names replaced, no people', async () => {
    await importMessages([
      m('VM-MHURBN', 'Dear Customer, Rs 750.00 debited from your A/c 00112233441290 on 14-12-26 to Mr RAMESH KUMAR. Ref 634834343435. -Mahesh Urban Co-op Bank', T0),
      m('VM-RBLBNK', 'XXXX4723 RBL Bank credit card: Rs 300 debited at UBER INDIA on 02 Jan', T0 + 1000),
      m('+919812345678', 'My account 1234567890 has Rs 500', T0 + 2000),
    ]);
    const report = await repo.buildParserReport(T0 + DAY);
    expect(report).toMatch(/^SMS AI parser report/);
    expect(report).toContain('VM-MHURBN');
    expect(report).toContain('Rs 750.00');
    expect(report).toContain('##########1290');
    expect(report).toContain('##-##-##');
    expect(report).toContain('Mr NAME');
    expect(report).not.toMatch(/RAMESH|634834343435|9812345678/);
    // a template-parsed message with a known account is not in the report
    expect(report).not.toContain('RBLBNK');
    expect(report).toMatch(/Reason: /);
  });
});

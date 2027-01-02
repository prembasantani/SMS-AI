import { describe, expect, it } from 'vitest';

import { __setDbForTests, migrate, type Db } from '../src/db/database';
import { filterPickerAccounts, hasAccountActivity } from '../src/db/ledger';
import * as repo from '../src/db/repo';
import { importMessages } from '../src/db/sync';
import { SQLiteDatabase } from './shims/expo-sqlite';

async function freshDb(): Promise<void> {
  const d = new SQLiteDatabase();
  await migrate(d as unknown as Db);
  __setDbForTests(d as unknown as Db);
}

const T = Date.parse('2026-12-01T10:00:00Z');
let n = 0;
const sms = (address: string, body: string) => ({ id: `m${++n}`, address, body, date: T + n * 3_600_000, box: 'inbox' as const, read: true });

/** the owner's own samples */
const SAMPLES = [
  sms('VM-ICICIB', 'ICICI Bank Savings Account XX417 is debited for Rs 10.00 on 30-Dec-26 at 09:54:11 for payment to Mr YAMEEN from UPI App. UPI Ref. No.: 636428497300. Call 18002662 for dispute.'),
  sms('VM-SBIUPI', 'Dear SBI User, your A/c X8417-credited by Rs.30 on 13Jul26 transfer from NIKHIL RAM PRASAD MAURYA Ref No 126219076094 -SBI'),
  sms('VM-ICICIB', 'ICICI Bank Savings Account XX417 is debited for Rs 5.00 on 30-Dec-26 for payment to Mr RAVI from UPI App. UPI Ref. No.: 636428497301.'),
  sms('VM-JIOPBK', 'Rs. 4559.47 Sent from x1074 on 15-Nov-2026 Info: UPI/DR/668584218612/RBL Bank C Not you? Call 18008907070 - JPBL'),
  sms('VM-SBIUPI', 'Dear SBI User, your A/c X1074-credited by Rs.5000 on 07Oct26 transfer from PREM KISHAN BASANTANI Ref No 664618196282 -SBI'),
  sms('VM-JIOPBK', 'Rs. 100.00 Sent from x1074 on 16-Nov-2026 Info: UPI/DR/668584218613/SHOP Not you? Call 18008907070 - JPBL'),
  sms('VM-SBIUPI', 'Dear SBI User, your A/c X1735-credited by Rs.333 on 08Mar26 transfer from PREM KISHAN BASANTANI Ref No 643352802366 -SBI'),
  sms('VM-TBSBNK', 'Your a/c no. XX1735 is debited for Rs.92.15 on 26/08/2026 21:56:58 and credited to vpa bdpg2.iruts@sbi (UPI Ref no 623858070647) -TBSB Bank'),
  sms('VM-TBSBNK', 'Amount of Rs. 500.00 is credited to your A/C. 1150/XXXXX735 Info:UPI/CR/658058686434/PREM KISHAN BAS/NSPB/501042979925/UPI Clr Bal Rs. 665.33 -TBSB Bank'),
];

const summary = async () =>
  (await repo.listAccounts()).map((a) => `${a.issuer_id} ${a.last} x${a.txn_count}`).sort();

describe('accounts sharing the last 3 digits are one account', () => {
  it('clubs the owner samples into three accounts named by the majority', async () => {
    await freshDb();
    await importMessages(SAMPLES, 'device');
    expect(await summary()).toEqual(['icici 417 x3', 'jiopb 1074 x3', 'tbsb 1735 x3']);
    expect(await repo.unassignedCount()).toBe(0);
    expect(await repo.accountBalances(T + 1e9)).toHaveLength(3);
  });

  it('stays separate after the user unclubs', async () => {
    await freshDb();
    await importMessages(SAMPLES, 'device');
    const icici = (await repo.listAccounts()).find((a) => a.issuer_id === 'icici')!;
    await repo.unmergeAccount(icici.mergedKeys[0]);
    expect(await summary()).toContain('sbi 8417 x1');
    expect(await repo.listAccounts()).toHaveLength(4);
  });

  it('counts the same UPI reference reported by two senders once', async () => {
    await freshDb();
    await importMessages(
      [
        sms('VM-SBIUPI', 'Dear SBI User, your A/c X1735-credited by Rs.500 on 08Mar26 transfer from PREM Ref No 658058686434 -SBI'),
        sms('VM-TBSBNK', 'Amount of Rs. 500.00 is credited to your A/C. 1150/XXXXX735 Info:UPI/CR/658058686434/PREM/NSPB/501042979925/UPI Clr Bal Rs. 665.33 -TBSB Bank'),
      ],
      'device',
    );
    expect((await repo.listAccounts()).reduce((s, a) => s + a.txn_count, 0)).toBe(1);
  });

  it('hides a number that has no transactions', async () => {
    await freshDb();
    await importMessages([sms('VM-HDFCBK', 'Available balance in HDFC Bank A/c XX9999 is Rs.100.00')], 'device');
    const all = await repo.listAccounts();
    const bal = (await repo.accountBalances(T + 1e9))[0];
    expect(all.filter((a) => hasAccountActivity(a, all, bal))).toHaveLength(0);
    expect(filterPickerAccounts(all)).toHaveLength(0);
  });

  it('keeps an unclubbed account separate even after it receives more transactions later', async () => {
    await freshDb();
    await importMessages(SAMPLES, 'device');
    const icici = (await repo.listAccounts()).find((a) => a.issuer_id === 'icici')!;
    await repo.unmergeAccount(icici.mergedKeys[0]);
    // Give the separated SBI account 3 more transactions so it overtakes ICICI (4 vs 2)
    await importMessages(
      [
        sms('VM-SBIUPI', 'Dear SBI User, your A/c X8417-credited by Rs.10 on 14Jul26 transfer from A Ref No 900000000001 -SBI'),
        sms('VM-SBIUPI', 'Dear SBI User, your A/c X8417-credited by Rs.10 on 15Jul26 transfer from B Ref No 900000000002 -SBI'),
        sms('VM-SBIUPI', 'Dear SBI User, your A/c X8417-credited by Rs.10 on 16Jul26 transfer from C Ref No 900000000003 -SBI'),
      ],
      'device',
    );
    const s = await summary();
    expect(s).toContain('icici 417 x2');
    expect(s).toContain('sbi 8417 x4');
  });

  it('works generically on synthetic banks and numbers (no hardcoding), keeps different 4-digit same-bank accounts separate, and ignores payee VPA/bank', async () => {
    await freshDb();
    await importMessages(
      [
        // Synthetic bank A (2 txns) + synthetic bank B (1 txn) sharing last 3 digits 819 -> club under bank A
        sms('VM-KAVYAB', 'Your a/c no. XX819 is debited for Rs.40.00 on 02/01/2027 and credited to vpa 9999999999@axisbank (UPI Ref no 711111111111) -Kavya Bank'),
        sms('VM-KAVYAB', 'Amount of Rs. 90.00 is credited to your A/C. 4420/XXXXX819 Info:UPI/CR/711111111112/USER/UPI -Kavya Bank'),
        sms('VM-ZENITH', 'Rs. 120.00 Sent from x6819 on 03-Jan-2027 Info: UPI/DR/711111111113/SHOP -Zenith Bank'),
        // Same bank (Kavya Bank), different 4-digit suffix 9824 vs 1824 -> MUST stay separate!
        sms('VM-KAVYAB', 'Your a/c no. XX9824 is debited for Rs.50.00 on 04/01/2027 (UPI Ref no 711111111114) -Kavya Bank'),
        sms('VM-KAVYAB', 'Your a/c no. XX1824 is debited for Rs.60.00 on 04/01/2027 (UPI Ref no 711111111115) -Kavya Bank'),
      ],
      'device',
    );
    const accts = await repo.listAccounts();
    expect(accts.some((a) => a.issuer_id === 'axis')).toBe(false); // payee VPA never becomes user's account
    const kavya4 = accts.filter((a) => a.issuer_id === 'kavya' && a.last.length === 4).map((a) => a.last).sort();
    expect(kavya4).toEqual(['1824', '9824']);
    const clubbed = accts.find((a) => a.issuer_id === 'kavya' && a.last === '819');
    expect(clubbed).toBeTruthy();
    expect(clubbed!.txn_count).toBe(3); // 2 Kavya + 1 Zenith
  });

  it('counts same UPI reference reported by two senders once regardless of arrival order', async () => {
    await freshDb();
    await importMessages(
      [
        sms('VM-TBSBNK', 'Amount of Rs. 500.00 is credited to your A/C. 1150/XXXXX735 Info:UPI/CR/658058686434/PREM/NSPB/501042979925/UPI Clr Bal Rs. 665.33 -TBSB Bank'),
        sms('VM-SBIUPI', 'Dear SBI User, your A/c X1735-credited by Rs.500 on 08Mar26 transfer from PREM Ref No 658058686434 -SBI'),
      ],
      'device',
    );
    expect((await repo.listAccounts()).reduce((s, a) => s + a.txn_count, 0)).toBe(1);
  });

  it('auto-links a debit card to its bank (including via a clubbed issuer) and hides it from the picker', async () => {
    await freshDb();
    await importMessages(
      [
        sms('VM-KOTAKB', 'Your Kotak Bank a/c XX6574 is debited for Rs.100.00 on 02/01/2027 (UPI Ref 800000000001).'),
        sms('VM-KOTAKB', 'Rs.250.00 spent using Kotak Bank Debit Card XX7868 at CAFE on 02/01/2027.'),
      ],
      'device',
    );
    const all = await repo.listAccounts();
    const dc = all.find((a) => a.isDebitCard && a.last === '7868')!;
    expect(dc.linkedTo).toBe('kotak:bank:6574');
    const pickerKeys = filterPickerAccounts(all).map((a) => a.key);
    expect(pickerKeys).toContain('kotak:bank:6574');
    expect(pickerKeys).not.toContain(dc.key);
  });
});

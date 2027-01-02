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
});

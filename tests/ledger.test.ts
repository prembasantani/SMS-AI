/**
 * Regression tests for the problems of the previous app, one block per ledger rule in docs/PLAN.md.
 */
import { describe, expect, it } from 'vitest';
import { analyze, buildAccounts, CATEGORIES, dedupeKeyMatches, dedupeTransactions, normalizeCounterparty } from '../src/core';
import type { Analysis, ParsedTxn, RawSms } from '../src/core';
import { rs, sms, T0 } from './helpers';

const keysOf = (msgs: RawSms[]) => buildAccounts(msgs.map((m) => ({ analysis: analyze(m), date: m.date }))).map((a) => a.ref.key);

describe('rule 1-2: SMS never creates or touches a cash account', () => {
  const msgs = [
    sms('AD-ATMSBI', 'Rs.2,000 withdrawn at SBI ATM S1NC000456 from A/c XX3345 on 14Dec26. Avl Bal Rs 18,240.50'),
    sms('VM-HDFCBK', 'Cash deposit of Rs 5,000.00 in HDFC Bank A/c XX4821 on 14-12-26 at branch. Avl bal INR 45,110.00'),
    sms('VM-HDFCBK', 'Rs.3,000 withdrawn from HDFC Bank Debit Card xx5678 at ATM NEAR MG ROAD on 2026-12-14'),
    sms('+919812345678', 'Gave you 500 cash for groceries, note it down'),
  ];
  it('ATM is a bank debit categorised as cash withdrawal', () => {
    const t = analyze(msgs[0]).txn!;
    expect(t.account?.kind).toBe('bank');
    expect(t.categoryId).toBe('cash_withdrawal');
    expect(t.isTransfer).toBe(false);
  });
  it('an ATM withdrawal known only by debit card number goes to the debit card account, not to cash', () => {
    const t = analyze(msgs[2]).txn!;
    expect(t.account).toMatchObject({ key: 'hdfc:debit_card:5678', kind: 'bank', isDebitCard: true });
    expect(t.categoryId).toBe('cash_withdrawal');
  });
  it('no account kind or key ever mentions cash', () => {
    const accs = buildAccounts(msgs.map((m) => ({ analysis: analyze(m), date: m.date })));
    expect(accs.map((a) => a.ref.key).sort()).toEqual(['hdfc:bank:4821', 'hdfc:debit_card:5678', 'sbi:bank:3345']);
    for (const a of accs) {
      expect(['bank', 'credit_card', 'wallet']).toContain(a.ref.kind);
      expect(a.ref.key).not.toMatch(/cash/);
    }
  });
});

describe('rule 3: payee banks, insurers and other names never create accounts', () => {
  it('payee bank in an SBI alert is not an account', () => {
    const keys = keysOf([
      sms('VM-SBIINB', 'Rs 5,000 transferred from A/c XX3345 to HDFC Bank A/c XX9090 of RAHUL on 14Dec26. Ref 634831313131 -SBI'),
    ]);
    expect(keys).toEqual(['sbi:bank:3345']);
  });
  it('an alert that names only the payee account goes to Needs review', () => {
    const a = analyze(sms('VM-SBIINB', 'Rs 5000 sent to ICICI Bank A/c XX7070 via IMPS. Ref 634832323232 -SBI'));
    expect(a.type).toBe('transaction');
    expect(a.txn!.account).toBeNull();
  });
  it('NEFT credit naming the remitter bank keeps the receiving account', () => {
    const a = analyze(sms('VM-HDFCBK', 'INR 12,000.00 credited to HDFC Bank A/c XX4821 on 14-12-26 by NEFT from ICICI BANK A/c XX5050 of MEERA NAIR. Avl bal INR 60,000.00'));
    expect(a.txn!.account?.key).toBe('hdfc:bank:4821');
  });
  it('HDFC Life / HDFC ERGO / SBI Life are insurers, not banks', () => {
    const keys = keysOf([
      sms('VM-HDFCLI', 'Dear Customer, we have received premium of Rs 25,000.00 for policy no 21345678 on 14/12/2026. Thank you. HDFC Life'),
      sms('VM-HDFCER', 'Your HDFC ERGO health policy 2951 0012 3456 renewal premium Rs 14,300 is credited. Policy is active.'),
      sms('VM-SBILIF', 'Rs 10,000 received towards SBI Life policy 1A234567. Thank you.'),
    ]);
    expect(keys).toEqual([]);
  });
  it('a merchant receipt naming the card used does not create an account', () => {
    const a = analyze(sms('AD-SWIGGY', 'Payment of Rs 412 received for your Swiggy order 1234567890 via HDFC Bank Card XX7788. Enjoy your meal!'));
    expect(a.txn).toBeNull();
  });
  it('"SBI" inside "SBI Card" / "SBI Life" does not make an SBI bank account', () => {
    const a = analyze(sms('VD-SBICRD', 'Rs.500.00 spent on your SBI Card ending 5566 at ZOMATO on 14/12/26.'));
    expect(a.txn!.account?.key).toBe('sbicard:credit_card:5566');
  });
});

describe('rule 3: digits come only from masked numbers next to an account word', () => {
  it('not from amounts', () => {
    const a = analyze(sms('VM-HDFCBK', 'Rs 4,821.00 debited from your account on 14-12-26. Ref 123456789012'));
    expect(a.type).toBe('transaction');
    expect(a.txn!.account).toBeNull();
  });
  it('not from phone numbers or references', () => {
    const a = analyze(sms('VM-HDFCBK', 'Rs 250 debited via UPI. Call 18002586161 if not you. Ref 634833333333'));
    expect(a.txn!.account).toBeNull();
  });
  it('not from masked phone numbers', () => {
    const a = analyze(sms('VM-ICICIB', 'Rs 199 recharge done for mobile 98XXXXXX12 debited from Acct XX902. ICICI Bank'));
    expect(a.txn!.account?.key).toBe('icici:bank:902');
  });
  it('not from "SMS BLOCK 4006" footers', () => {
    const a = analyze(sms('VM-ICICIB', 'INR 100.00 spent on ICICI Bank Card. SMS BLOCK 4006 to 9215676766'));
    expect(a.txn!.account).toBeNull();
  });
  it('long unmasked account numbers keep their last four digits', () => {
    const a = analyze(sms('VM-CANBNK', 'Your a/c no. 0123456789012 is credited with Rs 700.00 on 14-12-26 - Canara Bank'));
    expect(a.txn!.account?.key).toBe('canara:bank:9012');
  });
});

describe('debit cards (integration follow-up)', () => {
  const card = sms('VM-SBIINB', 'Your SBI Debit Card XX6634 was used for Rs.390.14 at AIRTEL PREPAID on 14-12-26. If not done by you, call 1800111109 -SBI');
  const acct = sms('VM-SBIINB', 'Your SBI A/c XX6634 is debited by Rs 500.00 on 14-12-26 for UPI to RAHUL. Ref 634840404040. Avl bal Rs 9,500.00 -State Bank of India', T0 + 3_600_000);
  it('a recognised bank debit card resolves to a bank-kind account keyed by debit_card', () => {
    const t = analyze(card).txn!;
    expect(t.account).toEqual({ key: 'sbi:debit_card:6634', issuerId: 'sbi', issuerName: 'SBI', kind: 'bank', last: '6634', isDebitCard: true });
    expect(t.categoryId).toBe('recharge');
    expect(t.balancePaise).toBeNull();
  });
  it('debit card 6634 and SBI a/c 6634 stay separate accounts', () => {
    const accs = buildAccounts([card, acct].map((m) => ({ analysis: analyze(m), date: m.date })));
    expect(accs.map((a) => a.ref.key).sort()).toEqual(['sbi:bank:6634', 'sbi:debit_card:6634']);
    const dc = accs.find((a) => a.ref.isDebitCard)!;
    expect(dc.balancePaise).toBeNull();
    expect(dc.txnCount).toBe(1);
    expect(accs.find((a) => !a.ref.isDebitCard)!.balancePaise).toBe(rs(9500));
  });
  it('a 3-digit debit card mask never merges into a bank account', () => {
    const accs = buildAccounts([
      analyze(sms('VM-HDFCBK', 'Rs.99.00 debited from HDFC Bank Debit Card xx678 at STARBUCKS on 2026-12-14')),
      analyze(sms('VM-HDFCBK', 'Rs 10.00 debited from a/c **5678 to RAHUL. Ref 634841414141', T0 + 600_000)),
    ]);
    expect(accs.map((a) => a.ref.key).sort()).toEqual(['hdfc:bank:5678', 'hdfc:debit_card:678']);
  });
  it('an alert naming both the account and the debit card uses the account', () => {
    const t = analyze(sms('VM-FEDBNK', 'Rs 1,200 debited from your A/c XX0912 using Debit Card XX7700 at DMART on 12DEC. Bal Rs 5,000 -Federal Bank')).txn!;
    expect(t.account?.key).toBe('federal:bank:0912');
    expect(t.balancePaise).toBe(rs(5000));
  });
  it('a debit card named in a merchant receipt or a payee bank does not create an account', () => {
    expect(analyze(sms('AD-SWIGGY', 'Payment of Rs 412 received for your Swiggy order 1234567890 via SBI Debit Card XX6634.')).txn).toBeNull();
    const t = analyze(sms('VM-HDFCBK', 'Rs 500 sent from HDFC Bank A/c XX4821 to ICICI Bank Debit Card XX1111 of RAHUL. Ref 634842424242')).txn!;
    expect(t.account?.key).toBe('hdfc:bank:4821');
  });
  it('a card issuer without bank accounts never yields a debit card', () => {
    const t = analyze(sms('VD-SBICRD', 'Rs.500.00 spent on your SBI Card ending 5566 at ZOMATO on 14/12/26.')).txn!;
    expect(t.account?.key).toBe('sbicard:credit_card:5566');
  });
});

describe('co-operative and regional banks (integration follow-up)', () => {
  const cases: Array<[string, string, string]> = [
    ['VM-COSMOS-T', 'Your a/c no. XXXXXXXX7314 is debited for Rs.250.00 on 12-12-2026 towards UPI/634843434343/ZOMATO. Cosmos Co-op Bank', 'cosmos:bank:7314'],
    ['AD-SVCBNK', 'Rs 1,000.00 credited to your SVC Bank A/c XX2201 on 12-12-26 by NEFT from RAHUL SHARMA. Bal Rs 8,400.00', 'svc:bank:2201'],
    ['VM-TJSBSB', 'Your TJSB A/c XX5120 is debited with Rs 320.00 on 12/12/2026 for UPI to BLINKIT. Avl Bal Rs 4,100.00', 'tjsb:bank:5120'],
    ['VM-NKGSBB', 'NKGSB Bank: A/c XX8811 debited Rs 2,000 at ATM on 12-12-26. Avl Bal Rs 12,000', 'nkgsb:bank:8811'],
    ['JD-PSBANK', 'Your A/c XX4400 is credited with Rs 3,000.00 on 12-12-2026 by UPI from anil@oksbi. Punjab & Sind Bank', 'psb:bank:4400'],
    ['VM-KBLBNK', 'Karnataka Bank: Rs 450.00 debited from A/c XX7002 on 12-12-26 to SWIGGY. Bal Rs 6,550.00', 'karnataka:bank:7002'],
    ['VM-JKBANK', 'Your A/c XX3399 debited with INR 800.00 on 12-12-2026 towards UPI/634844444444/RAHUL. J&K Bank', 'jkbank:bank:3399'],
    ['VM-IPPBMS', 'IPPB: Rs 500.00 credited to your A/c XX1020 on 12-12-26. Avl Bal Rs 1,500.00', 'ippb:bank:1020'],
    ['VM-MAHABK', 'Your Bank of Maharashtra A/c XX6611 is debited by Rs 700.00 on 12-12-26. Avl Bal Rs 2,300.00', 'bom:bank:6611'],
    ['VM-UNKNWN', 'Rs 700.00 debited from your Kalupur Commercial Co-op Bank A/c XX5151 on 12-12-26.', 'kalupur:bank:5151'],
  ];
  it.each(cases)('%s', (address, body, key) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe('transaction');
    expect(a.txn!.account?.key).toBe(key);
  });
  it('co-op bank insurers and ads still create nothing', () => {
    expect(analyze(sms('VM-COSMOS', 'Cosmos Bank: Get a personal loan up to Rs 5,00,000 on your a/c XX7314 at 10.5% p.a. Apply now! T&C')).txn).toBeNull();
  });
});

describe('rule 4 + 6: only completed transactions and balance messages create accounts', () => {
  const msgs = [
    sms('VM-HDFCBK', 'Pre-approved Personal Loan of Rs 5,00,000 can be credited to your a/c XX1111 instantly! Apply now: hdfcbk.io/x'),
    sms('VM-HDFCBK', 'HDFC Bank Credit Card XX2222 statement: Total Amt Due Rs 23,456.78, payment due by 05-01-2027.'),
    sms('VK-ICICIB', 'Your UPI AutoPay mandate for Spotify of Rs 119.00 will be debited on 18-Dec-2026 from A/c XX3333. ICICI Bank'),
    sms('VM-HDFCBK', '483920 is your OTP for txn of Rs 999 on HDFC Bank Card XX4444. Do not share.'),
    sms('VM-SBIINB', 'Rs 500 will be debited from A/c XX5555 on 20-12-26 towards SI. -SBI'),
    sms('VM-HDFCBK', 'Txn of INR 5,000.00 on HDFC Bank Card XX6666 at FLIPKART declined due to insufficient limit'),
    sms('VM-AXISBK', 'Get 10% cashback credited to your Axis Bank a/c XX7777 on UPI payments above Rs 500. Offer valid till 31-Dec. T&C'),
    sms('VM-KOTAKB', 'Request of Rs 800 from anil@oksbi is pending on your Kotak Bank a/c X8888. Approve on the app.'),
  ];
  it.each(msgs.map((m) => [m.body.slice(0, 50), m] as const))('%s', (_n, m) => {
    const a = analyze(m);
    expect(a.txn).toBeNull();
    expect(a.balance).toBeNull();
  });
  it('none of them yields an account', () => {
    expect(keysOf(msgs)).toEqual([]);
  });
});

describe('rule 7: card bill payments and own transfers are transfers', () => {
  it('both legs of a card bill payment are transfers', () => {
    const bank = analyze(sms('VM-HDFCBK', 'Rs 15,000.00 debited from a/c **4821 on 10-12-26 to HDFC Bank Credit Card XX7788 Payment. Ref 634810101010.')).txn!;
    const card = analyze(sms('VM-HDFCBK', 'Payment of Rs 15,000.00 has been received towards your HDFC Bank Credit Card XX7788. Thank you.')).txn!;
    expect(bank.isTransfer && card.isTransfer).toBe(true);
    expect(card.direction).toBe('credit');
    expect(card.account?.key).toBe('hdfc:credit_card:7788');
  });
  it('paying a card via CRED is a transfer', () => {
    const t = analyze(sms('VK-ICICIT', 'ICICI Bank Acct XX902 debited for Rs 8,000.00 on 14-Dec-26; CRED Club credited. UPI:634836363636.')).txn!;
    expect(t.isTransfer).toBe(true);
    expect(t.categoryId).toBe('transfer');
  });
});

describe('rule 8: duplicates count once', () => {
  const bank = analyze(sms('VM-HDFCBK', 'Sent Rs.420.00 From HDFC Bank A/C *4821 To SHARMA GENERAL STORE On 14/12/26 Ref 634819191919', T0)).txn!;
  const app = analyze(sms('VM-PHONPE', 'Paid ₹420 to Sharma General Store from HDFC Bank a/c XX4821. UPI Ref: 634819191919', T0 + 5000)).txn!;
  const mk = (over: Partial<ParsedTxn>): ParsedTxn => ({ ...bank, ...over });
  it('same reference', () => expect(dedupeKeyMatches(bank, app)).toBe(true));
  it('same account + amount + direction within 2 minutes', () => {
    expect(dedupeKeyMatches(mk({ reference: null }), mk({ reference: null, occurredAt: bank.occurredAt + 90_000 }))).toBe(true);
  });
  it('more than 2 minutes apart is a new transaction', () => {
    expect(dedupeKeyMatches(mk({ reference: null }), mk({ reference: null, occurredAt: bank.occurredAt + 180_000 }))).toBe(false);
  });
  it('different references are different transactions', () => {
    expect(dedupeKeyMatches(mk({ reference: 'A1' }), mk({ reference: 'B2', occurredAt: bank.occurredAt + 10_000 }))).toBe(false);
  });
  it('different direction or amount never matches', () => {
    expect(dedupeKeyMatches(bank, mk({ direction: 'credit' }))).toBe(false);
    expect(dedupeKeyMatches(bank, mk({ amountPaise: bank.amountPaise + 1 }))).toBe(false);
  });
  it('dedupeTransactions keeps one copy and prefers the one with an account', () => {
    const noAcc = mk({ account: null, occurredAt: bank.occurredAt - 1000 });
    const out = dedupeTransactions([noAcc, bank, app]);
    expect(out).toHaveLength(1);
    expect(out[0].account?.key).toBe('hdfc:bank:4821');
  });
});

describe('rule 9: integer paise', () => {
  it('amounts are exact integers', () => {
    const t = analyze(sms('VM-HDFCBK', 'Rs.1,23,456.78 debited from a/c **4821 to RAHUL SHARMA. Avl bal Rs.0.10')).txn!;
    expect(t.amountPaise).toBe(12345678);
    expect(t.balancePaise).toBe(10);
    expect(Number.isInteger(t.amountPaise)).toBe(true);
  });
});

describe('rule 10: balance is the latest stated balance, never a running sum', () => {
  const day = 86_400_000;
  const msgs = [
    sms('VM-SBIINB', 'Your A/c XX3345 debited by Rs 100.00 on 10Dec26. Avl Bal Rs 9,900.00 -SBI', T0 - 3 * day),
    sms('VM-SBIINB', 'Your A/c XX3345 debited by Rs 50.00 on 11Dec26 -SBI', T0 - 2 * day),
    sms('VM-SBIINB', 'Avl Bal in your A/c XX3345 is Rs 7,000.00 as on 12-Dec-26 -SBI', T0 - day),
    sms('VM-SBIINB', 'Your A/c XX3345 credited by Rs 1,000.00 on 14Dec26 -SBI', T0),
  ];
  it('uses the newest message that states a balance, even if processed out of order', () => {
    const accs = buildAccounts([...msgs].reverse().map((m) => ({ analysis: analyze(m), date: m.date })));
    expect(accs).toHaveLength(1);
    expect(accs[0].balancePaise).toBe(rs(7000));
    expect(accs[0].balanceAt).toBe(T0 - day);
    expect(accs[0].txnCount).toBe(3);
  });
  it('credit cards report available limit, not balance', () => {
    const accs = buildAccounts([analyze(sms('VM-RBLBNK', 'Rs 1,249 spent on your RBL Bank credit card ending 4410 at BOOKMYSHOW. Avl limit Rs 48,751.'))]);
    expect(accs[0].balancePaise).toBeNull();
    expect(accs[0].availableLimitPaise).toBe(rs(48751));
  });
  it('merges a 3-digit mask into the one matching longer number', () => {
    const accs = buildAccounts([
      analyze(sms('VK-ICICIB', 'ICICI Bank Acct XX902 debited for Rs 340.00; Zomato credited. UPI:634855554444.')),
      analyze(sms('VK-ICICIB', 'Rs 100.00 debited from your ICICI Bank a/c XXXXXX0902 to RAHUL. Ref 634855559999', T0 + 600_000)),
    ]);
    expect(accs.map((a) => a.ref.key)).toEqual(['icici:bank:0902']);
    expect(accs[0].aliases).toEqual(['icici:bank:902']);
    expect(accs[0].txnCount).toBe(2);
  });
});

describe('categories and corrections', () => {
  it('has every required category', () => {
    const ids = CATEGORIES.map((c) => c.id);
    for (const id of ['food', 'groceries', 'shopping', 'travel', 'fuel', 'entertainment', 'bills', 'recharge', 'health', 'education', 'rent', 'investment', 'insurance', 'emi', 'person', 'salary', 'refund', 'cash_withdrawal', 'transfer', 'other'])
      expect(ids).toContain(id);
  });
  it('user corrections override the rules for that counterparty', () => {
    const m = sms('JD-SBIUPI', 'Dear UPI user A/C X3345 debited by 120.0 on date 14Dec26 trf to RAMESH TEA STALL Refno 634899887766. -SBI');
    expect(analyze(m).txn!.categoryId).toBe('food');
    const key = normalizeCounterparty(analyze(m).txn!.counterparty!);
    const a: Analysis = analyze(m, { [key]: 'groceries' });
    expect(a.txn!.categoryId).toBe('groceries');
  });
  it('normalizeCounterparty', () => {
    expect(normalizeCounterparty('ZOMATO LTD')).toBe('zomato');
    expect(normalizeCounterparty('swiggy@icici')).toBe('swiggy');
    expect(normalizeCounterparty('AMAZON PAY INDIA PVT LTD')).toBe('amazon pay');
    expect(normalizeCounterparty('Mr. Rajesh  Kumar')).toBe('rajesh kumar');
    expect(normalizeCounterparty('UPI-NETFLIX.COM')).toBe('netflix');
  });
});

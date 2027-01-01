/** Due notices, mandates, bookings and appointments: reminders, never transactions. */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core';
import { ist, rs, sms } from './helpers';

interface Exp {
  kind: string;
  due?: number | null;
  amt?: number | null;
  key?: string | null;
  title?: RegExp;
}

const CASES: Array<[string, string, string, Exp]> = [
  ['credit card statement', 'VM-HDFCBK',
    'HDFC Bank Credit Card XX7788 statement: Total Amt Due Rs 23,456.78, Min Amt Due Rs 1,180.00, payment due by 05-01-2027.',
    { kind: 'card_bill', due: ist(2027, 1, 5), amt: 23456.78, key: 'hdfc:credit_card:7788' }],
  ['SBI Card statement with minimum due first', 'VD-SBICRD',
    'Your SBI Card ending 5566 e-statement is ready. Minimum amount due Rs.600, total amount due Rs.11,980. Pay by 02 Jan 2027.',
    { kind: 'card_bill', due: ist(2027, 1, 2), amt: 11980, key: 'sbicard:credit_card:5566' }],
  ['electricity bill', 'VK-BESCOM',
    'Dear Consumer, your electricity bill for Acc ID 1234567890 of Rs 1,342.00 is due on 20-12-2026. Pay via BESCOM Mitra',
    { kind: 'utility_bill', due: ist(2026, 12, 20), amt: 1342, key: null }],
  ['EMI due from a lender', 'VM-BAJAJF',
    'Your EMI of Rs 4,999 for Loan A/c XX1122 is due on 05/01/2027. Please maintain sufficient balance. - Bajaj Finance',
    { kind: 'emi', due: ist(2027, 1, 5), amt: 4999, key: null }],
  ['upcoming UPI autopay', 'VK-ICICIB',
    'Your UPI AutoPay mandate for Spotify of Rs 119.00 will be debited on 18-Dec-2026 from A/c XX902. ICICI Bank',
    { kind: 'mandate', due: ist(2026, 12, 18), amt: 119, key: 'icici:bank:902' }],
  ['mandate created', 'VM-HDFCBK',
    'E-mandate for NETFLIX ENTERTAINMENT of max Rs 649.00 registered successfully on your HDFC Bank A/c **4821. First debit on 20-Dec-26.',
    { kind: 'mandate', due: ist(2026, 12, 20), amt: 649 }],
  ['Jio plan expiry', 'VM-JIOINF',
    'Your Jio plan will expire on 17-Dec-2026. Recharge now to continue enjoying unlimited services',
    { kind: 'recharge', due: ist(2026, 12, 17) }],
  ['IRCTC ticket', 'VM-IRCTCI',
    'PNR:4521378960,TRN:12951,DOJ:22-12-26,SL,NDLS-MMCT,DP:16:55,Boarding at NDLS,Passenger: R KUMAR+1, S4 23,S4 24',
    { kind: 'train', due: ist(2026, 12, 22) }],
  ['IndiGo booking', 'VM-INDIGO',
    'Your IndiGo flight 6E 2131 from BLR to DEL on 20 Dec 2026 at 06:15 is confirmed. PNR: X7YZ9K. Web check-in is open.',
    { kind: 'flight', due: ist(2026, 12, 20, 6, 15), title: /6E 2131/ }],
  ['redBus ticket', 'VM-RDBUSS',
    'redBus: Your ticket TK8HZ91 is confirmed. Bus: SRS Travels, Bengaluru to Chennai on 24-Dec-2026, Boarding point Madiwala 22:30, Seat L4',
    { kind: 'bus', due: ist(2026, 12, 24) }],
  ['doctor appointment with time', 'VM-APOLLO',
    'Your appointment with Dr. Meera Iyer at Apollo Clinic is confirmed for 19-Dec-2026 at 11:30 AM.',
    { kind: 'appointment', due: ist(2026, 12, 19, 11, 30), title: /Dr\. Meera Iyer/ }],
  ['LIC premium due', 'VM-LICIND',
    'Premium of Rs 18,440 for Policy 123456789 is due on 28/12/2026. Pay online at licindia.in',
    { kind: 'insurance', due: ist(2026, 12, 28), amt: 18440 }],
  ['HDFC Life premium due does not touch HDFC Bank', 'VM-HDFCLI',
    'Premium of Rs 25,000 for your HDFC Life policy 21345678 is due on 05-Jan-2027',
    { kind: 'insurance', due: ist(2027, 1, 5), amt: 25000, key: null }],
  ['broadband bill, date without year rolls to next year', 'VM-ACTFBR',
    'Your ACT Fibernet bill of Rs 1,049 for Dec is generated. Due date: 3 Jan. Pay at act.in/pay',
    { kind: 'utility_bill', due: ist(2027, 1, 3), amt: 1049 }],
];

describe('reminders', () => {
  it.each(CASES)('%s', (_n, address, body, e) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe('reminder');
    expect(a.txn).toBeNull();
    expect(a.bucket).toBe('important');
    const r = a.reminder!;
    expect(r.kind).toBe(e.kind);
    if (e.due !== undefined) expect(r.dueAt).toBe(e.due);
    if (e.amt !== undefined) expect(r.amountPaise).toBe(e.amt === null ? null : rs(e.amt));
    if (e.key !== undefined) expect(r.account?.key ?? null).toBe(e.key);
    if (e.title) expect(r.title).toMatch(e.title);
  });
});

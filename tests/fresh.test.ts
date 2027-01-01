/**
 * A second hand-written set, in wording not used by the generator or the other tests. It was scored once
 * before any rule was changed for it (first-run result recorded in tools/ACCURACY.md).
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core';
import { rs, sms } from './helpers';

type T = { type: 'transaction'; dir: 'debit' | 'credit'; amt: number; key: string | null; cat?: string; transfer?: boolean };
type O = { type: 'otp'; otp: string };
type X = { type: 'promotional' | 'spam' | 'personal' | 'delivery' | 'service' | 'reminder' | 'unknown'; kind?: string };

export const FRESH: Array<[string, string, T | O | X]> = [
  ['VM-HDFCBK', 'Txn Rs.560.00\nOn HDFC Bank Card 7788\nAt RELIANCE SMART\nby UPI 634855512345\nOn 11-12\nNot You?\nCall 18002586161', { type: 'transaction', dir: 'debit', amt: 560, key: 'hdfc:credit_card:7788', cat: 'groceries' }],
  ['JD-SBIINB', 'Your a/c no. XXXXXXXX3345 is debited for Rs.2500.00 on 09-12-2026 and a/c XXXXXXX0021 credited (IMPS Ref no 634812398765).', { type: 'transaction', dir: 'debit', amt: 2500, key: 'sbi:bank:3345' }],
  ['VM-KOTAKB', 'Rs.1,180.00 debited from Kotak Bank a/c X5521 on 10-Dec-26 at JIOMART. Avl Bal Rs.8,320.15', { type: 'transaction', dir: 'debit', amt: 1180, key: 'kotak:bank:5521', cat: 'groceries' }],
  ['AX-AXISBK', 'Spent\nCard no. XX9043\nINR 3450\n12-12-26 19:02:11\nSHELL R K PURAM\nAvl Lmt INR 61,550\nSMS BLOCK 9043 to 919951860002, if not you - Axis Bank', { type: 'transaction', dir: 'debit', amt: 3450, key: 'axis:credit_card:9043', cat: 'fuel' }],
  ['VK-ICICIB', 'Dear Customer, your ICICI Bank Account XX902 has been credited with INR 42,000.00 on 30-Nov-26. Info:INF*SALARY NOV*ACME. The Available Balance is INR 58,114.20.', { type: 'transaction', dir: 'credit', amt: 42000, key: 'icici:bank:902', cat: 'salary' }],
  ['VM-PNBSMS', 'A/c XX7781 debited INR 250.00 Dt 08-12-26 thru UPI:634800009999 to Rapido. Bal INR 3,310.00. Not u? Fwd this SMS to 9264092640 -PNB', { type: 'transaction', dir: 'debit', amt: 250, key: 'pnb:bank:7781', cat: 'travel' }],
  ['VM-IDFCFB', 'Rs 1,999 spent on IDFC FIRST Bank Credit Card XX3318 at AMAZON on 07-DEC-2026. Avl. limit: Rs 48,001. Not you? Call 18001080', { type: 'transaction', dir: 'debit', amt: 1999, key: 'idfc:credit_card:3318', cat: 'shopping' }],
  ['VM-YESBNK', 'Your YES BANK Debit Card ending 7732 is used for Rs.420.00 at CAFE COFFEE DAY on 12-12-2026.', { type: 'transaction', dir: 'debit', amt: 420, key: 'yes:debit_card:7732', cat: 'food' }],
  ['VD-AMEXIN', 'Amex Alert: A charge of INR 5,600.00 at MAKEMYTRIP INDIA was made on your Card ending 41005 on 03/12/2026.', { type: 'transaction', dir: 'debit', amt: 5600, key: 'amex:credit_card:1005', cat: 'travel' }],
  ['VM-FEDBNK', 'Federal Bank: Rs.15000 withdrawn from your A/c XX0912 using Debit Card at ATM KOCHI on 05DEC. Avl bal Rs.40,110.00', { type: 'transaction', dir: 'debit', amt: 15000, key: 'federal:bank:0912', cat: 'cash_withdrawal' }],
  ['VM-AUBANK', 'Rs 6,000.00 transferred to your own A/c XX8870 from AU Bank a/c XX3021 on 12-12-26. Ref 634856781234', { type: 'transaction', dir: 'debit', amt: 6000, key: 'au:bank:3021', transfer: true }],
  ['VM-IPAYTM', 'Rs 1,000 sent to Sunita Verma from your Paytm Payments Bank a/c 91XX4410. UPI Ref: 634890001234', { type: 'transaction', dir: 'debit', amt: 1000, key: 'paytm:bank:4410', cat: 'person' }],
  ['VM-BOBTXN', 'Dear BOB UPI User: Your account is credited with INR 350.00 on 2026-12-06 11:42:05 PM by UPI Ref No 634877771111; Avl Bal: 9,050.00 -BOB', { type: 'transaction', dir: 'credit', amt: 350, key: null }],
  ['VM-RBLBNK', 'Thank you for the payment of Rs. 12,000 towards your RBL Bank Credit Card XX4410. Your available limit is Rs. 58,200.', { type: 'transaction', dir: 'credit', amt: 12000, key: 'rbl:credit_card:4410', transfer: true }],
  ['VM-SBICRD', 'Transaction of Rs.2,340 on your SBI Card xx5566 at PVR CINEMAS has been reversed. It will reflect in your next statement.', { type: 'transaction', dir: 'credit', amt: 2340, key: 'sbicard:credit_card:5566', cat: 'refund' }],
  ['VM-HDFCBK', 'Your OTP to add beneficiary SURESH PILLAI is 930211. OTPs are SECRET. DO NOT share with anyone. HDFC Bank never asks for OTP.', { type: 'otp', otp: '930211' }],
  ['AX-MYNTRA', '7731 is your Myntra login OTP. Valid for 10 min. Do not share. #myntra', { type: 'otp', otp: '7731' }],
  ['VM-IRCTCI', 'Dear user, 581123 is the OTP to complete your IRCTC e-wallet payment of Rs 1,455. OTP valid till 10:25.', { type: 'otp', otp: '581123' }],
  ['TX-PHONPE', 'Never share your code with anyone. Your PhonePe login code is 640019. - PhonePe', { type: 'otp', otp: '640019' }],
  ['VM-CREDIN', 'Your CRED verification code is 4488. Team CRED', { type: 'otp', otp: '4488' }],
  ['VM-LICIND', 'LIC: Premium of Rs 14,200 for policy 512345678 due on 15/01/2027. Grace period ends 14/02/2027. Pay on LIC app.', { type: 'reminder', kind: 'insurance' }],
  ['VK-TPDDL', 'Dear customer, your electricity bill of Rs 2,180 for CA No 60012345678 is due on 22.12.2026. Pay on time to avoid late charges.', { type: 'reminder', kind: 'utility_bill' }],
  ['VM-AXISBK', 'Your Axis Bank Credit Card XX9043 statement is generated. Total due: Rs 18,240.00. Min due: Rs 920.00. Due date: 04-01-2027.', { type: 'reminder', kind: 'card_bill' }],
  ['VM-SPJETS', 'SpiceJet: Your flight SG 8169 DEL-GOI on 28Dec26 departs at 14:35. Web check-in now open. PNR ZX12AB', { type: 'reminder', kind: 'flight' }],
  ['VM-PRACTO', 'Appointment confirmed with Dr. Rakesh Bansal on Sat, 19 Dec at 6:30 PM at Bansal Dental Clinic. Booking ID PR12345.', { type: 'reminder', kind: 'appointment' }],
  ['VM-KOTAKB', 'Standing instruction of Rs 5,000 to PPF A/c will be executed on 20-12-2026 from your Kotak Bank a/c X5521.', { type: 'reminder', kind: 'mandate' }],
  ['VM-VICARE', 'Your Vi prepaid validity expires tomorrow. Recharge with Rs 349 to continue services. vi.app/rc', { type: 'reminder', kind: 'recharge' }],
  ['VM-AMAZON', 'Arriving today: your Amazon package with Milton Thermosteel Flask. Track at amzn.in/d/xY12', { type: 'delivery' }],
  ['VM-ECMEXP', 'Ecom Express: Shipment 7012345678 is out for delivery. Our associate will call you shortly.', { type: 'delivery' }],
  ['VM-BLINKT', 'Your Blinkit order has been delivered. Enjoy! Rate us on the app.', { type: 'delivery' }],
  ['AD-SWIGGY', 'Weekend feast! Flat Rs 125 OFF on orders above Rs 399 with code FEAST125. Order now on Swiggy', { type: 'promotional' }],
  ['VM-ICICIB', 'Your ICICI Bank Credit Card is now eligible for an EMI conversion on purchases above Rs 2,500. SMS EMI to 5676766. T&C', { type: 'promotional' }],
  ['AD-PLCYBZ', 'Health insurance for parents starting Rs 20/day. Cashless at 10000+ hospitals. Compare now: pbz.in/hi', { type: 'promotional' }],
  ['VM-MEESHO', 'Diwali Sale LIVE: Sarees from Rs 199, kurtis from Rs 149. Free delivery. Shop on Meesho', { type: 'promotional' }],
  ['+919212345678', 'Your SBI account will be closed today. Update your KYC by clicking http://bit.ly/sbi-kyc-now or call 9212345678', { type: 'spam' }],
  ['+918012345678', 'Congrats! You have won an iPhone 16 in Flipkart lucky draw. Pay Rs 99 delivery charge at flpkrt-gift.top', { type: 'spam' }],
  ['AX-LOANPE', 'Need cash urgently? Get loan up to Rs 5 lakh in 10 mins without CIBIL check. WhatsApp 9123456780', { type: 'spam' }],
  ['+917012345678', 'Papa, I reached the hostel. Will call at night.', { type: 'personal' }],
  ['+919876501234', 'Bhaiya 2000 bhej do please, kal wapas kar dunga', { type: 'personal' }],
  ['VM-SBIINB', 'Dear Customer, your Internet Banking password has been changed successfully. If not done by you, call 1800 1234.', { type: 'service' }],
  ['VM-HDFCBK', 'Your request for Debit Card PIN change has been processed. Call 18002586161 if not done by you.', { type: 'service' }],
  ['VM-AXISBK', 'Cheque no. 000123 for Rs 8,000 presented in your A/c XX6612 has been returned due to insufficient funds.', { type: 'service' }],
  ['VM-CDSLEV', 'CDSL: Debit in a/c 12081600******23 for 10-INFY on 11DEC. If not initiated by you, contact your DP.', { type: 'service' }],
  ['VM-AIRTEL', 'You have used 80% of your daily 2GB data. Balance data: 0.4GB. Validity till 31-Dec-2026.', { type: 'service' }],
];

describe('fresh wording', () => {
  it.each(FRESH)('%s: %s', (address, body, e) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe(e.type);
    if (e.type === 'otp') expect(a.otp).toBe(e.otp);
    if (e.type === 'transaction') {
      const t = a.txn!;
      expect(t.direction).toBe(e.dir);
      expect(t.amountPaise).toBe(rs(e.amt));
      expect(t.account?.key ?? null).toBe(e.key);
      if (e.cat) expect(t.categoryId).toBe(e.cat);
      if (e.transfer !== undefined) expect(t.isTransfer).toBe(e.transfer);
    } else {
      expect(a.txn).toBeNull();
    }
    if ('kind' in e && e.kind) expect(a.reminder?.kind).toBe(e.kind);
  });
});

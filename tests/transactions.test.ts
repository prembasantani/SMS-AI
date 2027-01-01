/**
 * Hand-written bank / card / wallet alerts modelled on the formats Indian issuers actually send.
 * Written independently of tools/generate-sms.ts. All numbers are fictional.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core';
import { rs, sms } from './helpers';

interface Exp {
  dir: 'debit' | 'credit';
  amt: number;
  key: string | null;
  cat: string;
  transfer?: boolean;
  bal?: number | null;
  limit?: number | null;
  ref?: string | null;
  cp?: RegExp | null;
}

const CASES: Array<[string, string, string, Exp]> = [
  ['HDFC UPI sent, multi-line', 'VM-HDFCBK',
    'Sent Rs.250.00\nFrom HDFC Bank A/C *4821\nTo SWIGGY\nOn 14/12/26\nRef 634812345678\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808',
    { dir: 'debit', amt: 250, key: 'hdfc:bank:4821', cat: 'food', ref: '634812345678', cp: /swiggy/i }],
  ['HDFC credit card spend', 'VM-HDFCBK',
    'Spent Rs.1,499 On HDFC Bank Card 7788 At AMAZON PAY INDIA On 2026-12-14:19:22:10.Not You? To Block+Reissue Call 18002323232/SMS BLOCK CC 7788 to 7308080808',
    { dir: 'debit', amt: 1499, key: 'hdfc:credit_card:7788', cat: 'shopping', cp: /amazon/i }],
  ['SBI UPI debit without currency', 'JD-SBIUPI-S',
    'Dear UPI user A/C X3345 debited by 120.0 on date 14Dec26 trf to RAMESH TEA STALL Refno 634899887766. If not u? call 1800111109. -SBI',
    { dir: 'debit', amt: 120, key: 'sbi:bank:3345', cat: 'food', ref: '634899887766', cp: /ramesh tea stall/i }],
  ['SBI UPI credit', 'AD-SBIUPI',
    'Dear SBI UPI User, ur A/cX3345 credited by Rs500 on 14Dec26 by (Ref no 634811112222)',
    { dir: 'credit', amt: 500, key: 'sbi:bank:3345', cat: 'other', ref: '634811112222' }],
  ['SBI ATM withdrawal is a bank debit', 'AD-ATMSBI',
    'Dear Customer, Rs.2,000 withdrawn at SBI ATM S1NC000456 from A/c XX3345 on 14Dec26. Avl Bal Rs 18,240.50. Not you? Call 1800111109',
    { dir: 'debit', amt: 2000, key: 'sbi:bank:3345', cat: 'cash_withdrawal', transfer: false, bal: 18240.5 }],
  ['ICICI UPI debit, payee named before "credited"', 'VK-ICICIT',
    'ICICI Bank Acct XX902 debited for Rs 340.00 on 14-Dec-26; Zomato Ltd credited. UPI:634855554444. Call 18002662 for dispute. SMS BLOCK 902 to 9215676766.',
    { dir: 'debit', amt: 340, key: 'icici:bank:902', cat: 'food', ref: '634855554444', cp: /zomato/i }],
  ['ICICI credit card with limit', 'AX-ICICIB',
    'INR 2,310.00 spent using ICICI Bank Card XX4006 on 13-Dec-26 on IND*BigBasket. Avl Limit: INR 1,12,690.00. If not you, call 1800 2662/SMS BLOCK 4006 to 9215676766',
    { dir: 'debit', amt: 2310, key: 'icici:credit_card:4006', cat: 'groceries', limit: 112690, bal: null }],
  ['Axis P2M debit', 'AX-AXISBK',
    'INR 899.00 debited\nA/c no. XX6612\n14-12-26, 09:41:12\nUPI/P2M/634877776666/NETFLIX COM\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank',
    { dir: 'debit', amt: 899, key: 'axis:bank:6612', cat: 'entertainment', ref: '634877776666', cp: /netflix/i }],
  ['Axis P2A credit from a person', 'AX-AXISBK',
    'INR 5,000.00 credited\nA/c no. XX6612\n14-12-26, 11:02:45 IST\nUPI/P2A/634800001111/PRIYA SHARMA\n- Axis Bank',
    { dir: 'credit', amt: 5000, key: 'axis:bank:6612', cat: 'person', cp: /priya sharma/i }],
  ['Kotak sent to a ride VPA', 'BZ-KOTAKB-S',
    'Sent Rs.150.00 from Kotak Bank AC X5521 to rapido.rider@okaxis on 14-12-26.UPI Ref 634822223333. Not you, https://kotak.com/KBANKT/Fraud',
    { dir: 'debit', amt: 150, key: 'kotak:bank:5521', cat: 'travel', ref: '634822223333' }],
  ['Kotak received from a person VPA', 'BZ-KOTAKB',
    'Received Rs.1,200.00 in your Kotak Bank AC X5521 from anil.k@oksbi on 13-12-26.UPI Ref:634833334444.',
    { dir: 'credit', amt: 1200, key: 'kotak:bank:5521', cat: 'person' }],
  ['PNB electricity payment', 'VM-PNBSMS',
    'Your A/c XX7781 debited INR 1,050.00 on 14-12-2026 thru UPI ref no.634844445555 to BESCOM. Avl Bal INR 9,214.00 -PNB',
    { dir: 'debit', amt: 1050, key: 'pnb:bank:7781', cat: 'bills', bal: 9214 }],
  ['BoB Dr/Cr format', 'JM-BOBTXN',
    'Rs.600 Dr. from A/C XXXXXX4432 and Cr. to swiggy@icici. Ref:634866667777. AvlBal:Rs12,345.00(2026:12:14 20:11:05). Not you? Call 18005700-BOB',
    { dir: 'debit', amt: 600, key: 'bob:bank:4432', cat: 'food', bal: 12345, ref: '634866667777' }],
  ['Canara UPI path with person', 'CP-CANBNK',
    'An amount of INR 2,500.00 has been DEBITED to your account XXX123 on 14/12/2026 towards UPI/634877778888/DR/ANIL KUMAR. Total Avail.bal INR 7,700.00 - Canara Bank',
    { dir: 'debit', amt: 2500, key: 'canara:bank:123', cat: 'person', bal: 7700, cp: /anil kumar/i }],
  ['Union Bank mobile banking debit', 'VM-UNIONB',
    'A/c *9921 Debited for Rs:300.00 on 14-12-2026 11:20:33 by Mob Bk ref no 634888889999 Avl Bal Rs:4,112.50.If not you, Call 1800222243 -Union Bank of India',
    { dir: 'debit', amt: 300, key: 'union:bank:9921', cat: 'other', bal: 4112.5 }],
  ['IDFC FIRST cab ride', 'VM-IDFCFB',
    'Your A/C XXXXXXX8890 has been debited with INR 455.00 on 14/12/2026 for NEFT/IMPS/UPI transaction to Uber India. New Bal: INR 21,006.55. Not you? Call 18004194332. Team IDFC FIRST Bank',
    { dir: 'debit', amt: 455, key: 'idfc:bank:8890', cat: 'travel', bal: 21006.55 }],
  ['IndusInd credit card fuel', 'VM-INDUSB',
    'Your IndusInd Credit Card XX1107 has been used for INR 3,200.00 at HP PETROL PUMP on 14/12/26. Available Limit: INR 86,800.00',
    { dir: 'debit', amt: 3200, key: 'indusind:credit_card:1107', cat: 'fuel', limit: 86800 }],
  ['Yes Bank merchant QR VPA is not a person', 'VM-YESBNK',
    'INR 75.00 debited from YES BANK A/c XXXX2290 on 14-DEC-26 to VPA paytmqr12ab@paytm (UPI Ref No 634812121212). Avl Bal INR 3,410.20',
    { dir: 'debit', amt: 75, key: 'yes:bank:2290', cat: 'other', bal: 3410.2, ref: '634812121212' }],
  ['RBL credit card movie tickets', 'VM-RBLBNK',
    'Rs 1,249 spent on your RBL Bank credit card ending 4410 at BOOKMYSHOW on 14-12-2026. Avl limit Rs 48,751.',
    { dir: 'debit', amt: 1249, key: 'rbl:credit_card:4410', cat: 'entertainment', limit: 48751 }],
  ['Federal IMPS to a person', 'VM-FEDBNK',
    'Rs 20,000.00 debited from your A/c XX0912 to RAJIV MENON via IMPS on 14DEC2026. Ref 634815151515. Bal Rs 56,720.00 -Federal Bank',
    { dir: 'debit', amt: 20000, key: 'federal:bank:0912', cat: 'person', bal: 56720 }],
  ['IDBI salary credit', 'VM-IDBIBK',
    'Your IDBI Bank A/C XX5543 credited INR 45,000.00 on 01DEC26 towards SALARY DEC 2026 ACME SOFTWARE. Bal INR 51,200.00',
    { dir: 'credit', amt: 45000, key: 'idbi:bank:5543', cat: 'salary', bal: 51200 }],
  ['AU refund credit', 'VM-AUBANK',
    'Dear Customer, your AU Bank a/c XX3021 is credited with Rs 1,500.00 on 14-12-2026 by REFUND FROM MYNTRA. Avl Bal: Rs 8,900.00',
    { dir: 'credit', amt: 1500, key: 'au:bank:3021', cat: 'refund', bal: 8900 }],
  ['SBI Card spend', 'VD-SBICRD',
    'Rs.899.00 spent on your SBI Credit Card ending 5566 at DOMINOS PIZZA on 14/12/26. Trxn. not done by you? Report at https://sbicard.com/Dispute',
    { dir: 'debit', amt: 899, key: 'sbicard:credit_card:5566', cat: 'food' }],
  ['SBI Card bill payment received is a transfer', 'VD-SBICRD',
    'We have received payment of Rs.12,500.00 towards your SBI Credit Card ending 5566 on 12/12/26. Your available limit is Rs.1,05,000.00',
    { dir: 'credit', amt: 12500, key: 'sbicard:credit_card:5566', cat: 'transfer', transfer: true, limit: 105000 }],
  ['Amex five digit card number', 'AD-AMEXIN',
    "Alert: You've spent INR 2,150.00 on your AMEX card ** 41005 at UBER INDIA SYSTEMS on 14 December 2026 at 08:45 AM IST. Call 18004190691 if this was not made by you.",
    { dir: 'debit', amt: 2150, key: 'amex:credit_card:1005', cat: 'travel' }],
  ['Bank side of a card bill payment is a transfer', 'VM-HDFCBK',
    'Rs 15,000.00 debited from a/c **4821 on 10-12-26 to HDFC Bank Credit Card XX7788 Payment. Ref 634810101010.',
    { dir: 'debit', amt: 15000, key: 'hdfc:bank:4821', cat: 'transfer', transfer: true }],
  ['Paytm wallet payment', 'VM-iPaytm',
    'Paid Rs.60 to Chai Point from Paytm Wallet. Updated Balance: Paytm Wallet- Rs 340.50. Ref: 98765432101',
    { dir: 'debit', amt: 60, key: 'paytm:wallet:', cat: 'food', bal: 340.5 }],
  ['PhonePe alert: the bank named before the a/c is the issuer', 'VM-PHONPE',
    'Paid ₹420 to Sharma General Store from HDFC Bank a/c XX4821. UPI Ref: 634819191919 - PhonePe',
    { dir: 'debit', amt: 420, key: 'hdfc:bank:4821', cat: 'groceries', ref: '634819191919' }],
  ['Amazon Pay top-up is a transfer', 'AD-AMZPAY',
    'Rs 500.00 added to your Amazon Pay balance. Balance: Rs 1,240.00',
    { dir: 'credit', amt: 500, key: 'amazonpay:wallet:', cat: 'transfer', transfer: true, bal: 1240 }],
  ['MobiKwik cashback is a refund, not a transfer', 'VM-MOBIKW',
    'Rs.25 cashback credited to your MobiKwik wallet for paying electricity bill. Wallet balance Rs.125',
    { dir: 'credit', amt: 25, key: 'mobikwik:wallet:', cat: 'refund', transfer: false, bal: 125 }],
  ['HDFC NEFT salary', 'VM-HDFCBK',
    'Update! INR 85,000.00 deposited in HDFC Bank A/c XX4821 on 01-DEC-26 for NEFT Cr-CITI0000001-ACME TECHNOLOGIES PVT LTD-SALARY DEC. Avl bal INR 1,02,334.10. Cheque deposits in A/C are subject to clearing',
    { dir: 'credit', amt: 85000, key: 'hdfc:bank:4821', cat: 'salary', bal: 102334.1 }],
  ['RTGS with UTR', 'VM-SBIINB',
    'Your A/c XX3345 is debited for Rs 2,00,000.00 on 12-Dec-26 via RTGS to SUNRISE BUILDERS. UTR SBIN426346123456. Avl Bal Rs 35,000.00',
    { dir: 'debit', amt: 200000, key: 'sbi:bank:3345', cat: 'other', ref: 'SBIN426346123456', bal: 35000 }],
  ['Executed autopay is a transaction', 'VK-ICICIB',
    'Rs 649.00 debited from your ICICI Bank Acct XX902 on 05-Dec-26 towards NETFLIX via UPI AutoPay. RRN 634820202020.',
    { dir: 'debit', amt: 649, key: 'icici:bank:902', cat: 'entertainment', ref: '634820202020' }],
  ['EMI debited: loan a/c is not our account', 'VM-HDFCBK',
    'EMI of Rs 12,430 for loan a/c XX7712 debited from your HDFC Bank a/c **4821 on 05-12-26. Avl bal Rs 40,110',
    { dir: 'debit', amt: 12430, key: 'hdfc:bank:4821', cat: 'emi', bal: 40110 }],
  ['Insurance premium debited', 'AX-AXISBK',
    'Rs 2,450.00 debited from A/c XX6612 on 03-12-26 towards LIC OF INDIA premium. Ref 634822221111 - Axis Bank',
    { dir: 'debit', amt: 2450, key: 'axis:bank:6612', cat: 'insurance' }],
  ['Rent', 'VM-SBIINB',
    'Rs 18,000 transferred from your A/c XX3345 to NOBROKER RENT via IMPS. Ref 634823232323 -SBI',
    { dir: 'debit', amt: 18000, key: 'sbi:bank:3345', cat: 'rent' }],
  ['SIP via NACH', 'VM-HDFCBK',
    'Rs.5,000.00 debited from A/C *4821 on 05/12/26 to ICCL via NACH for Groww SIP. Ref 634824242424 -HDFC Bank',
    { dir: 'debit', amt: 5000, key: 'hdfc:bank:4821', cat: 'investment' }],
  ['Prepaid recharge', 'VK-ICICIT',
    'Rs 299.00 debited from a/c XX902 for Airtel Prepaid Recharge. UPI Ref 634825252525. ICICI Bank',
    { dir: 'debit', amt: 299, key: 'icici:bank:902', cat: 'recharge' }],
  ['School fees', 'AX-AXISBK',
    'INR 25,000.00 debited\nA/c no. XX6612\n12-12-26, 10:00:00\nUPI/P2M/634826262626/DELHI PUBLIC SCHOOL\n- Axis Bank',
    { dir: 'debit', amt: 25000, key: 'axis:bank:6612', cat: 'education' }],
  ['Pharmacy on card', 'VM-HDFCBK',
    'Spent Rs.640 On HDFC Bank Card 7788 At APOLLO PHARMACY On 2026-12-11:12:01:00',
    { dir: 'debit', amt: 640, key: 'hdfc:credit_card:7788', cat: 'health' }],
  ['Fuel over UPI', 'JD-SBIUPI',
    'Dear UPI user A/C X3345 debited by 1000.0 on date 13Dec26 trf to INDIAN OIL PETROL PUMP Refno 634827272727. If not u? call 1800111109. -SBI',
    { dir: 'debit', amt: 1000, key: 'sbi:bank:3345', cat: 'fuel' }],
  ['Card refund', 'VK-ICICIB',
    'Refund of Rs 1,499.00 from AMAZON has been credited to your ICICI Bank Credit Card XX4006 on 14-Dec-26.',
    { dir: 'credit', amt: 1499, key: 'icici:credit_card:4006', cat: 'refund', transfer: false }],
  ['Transfer to self', 'VM-HDFCBK',
    'IMPS: Rs 10,000 debited from A/c **4821 to self A/c XX3390. Ref 634829292929 -HDFC Bank',
    { dir: 'debit', amt: 10000, key: 'hdfc:bank:4821', cat: 'transfer', transfer: true }],
  ['Failed UPI reversed back', 'VM-SBIUPI',
    'Rs 300.00 reversed to your A/c X3345 for failed UPI txn Ref 634830303030 on 15Dec26 -SBI',
    { dir: 'credit', amt: 300, key: 'sbi:bank:3345', cat: 'refund' }],
  ['Cash deposit is a bank credit, not a cash account', 'VM-HDFCBK',
    'Cash deposit of Rs 5,000.00 in HDFC Bank A/c XX4821 on 14-12-26 at branch. Avl bal INR 45,110.00',
    { dir: 'credit', amt: 5000, key: 'hdfc:bank:4821', cat: 'other', bal: 45110 }],
  ['Debit card spend is its own bank-kind debit card account', 'VM-HDFCBK',
    'Rs.350.00 debited from HDFC Bank Debit Card xx5678 at STARBUCKS on 2026-12-14',
    { dir: 'debit', amt: 350, key: 'hdfc:debit_card:5678', cat: 'food' }],
  ['Interest credit', 'VM-KOTAKB',
    'Your Kotak Bank a/c X5521 is credited with Rs.312.00 towards interest on 30-11-26. Avl bal Rs.12,316.00',
    { dir: 'credit', amt: 312, key: 'kotak:bank:5521', cat: 'other', bal: 12316 }],
  ['Co-op bank header', 'VM-SARSWT',
    'Dear Customer, Rs 750.00 debited from your A/c XX1290 on 14-12-26 to ZEPTO. Ref 634834343434. -Saraswat Bank',
    { dir: 'debit', amt: 750, key: 'saraswat:bank:1290', cat: 'groceries' }],
  ['Unregistered bank still goes to Needs review', 'VM-MHURBN',
    'Dear Customer, Rs 750.00 debited from your A/c XX1290 on 14-12-26 to ZEPTO. Ref 634834343435. -Mahesh Urban Co-op Bank',
    { dir: 'debit', amt: 750, key: null, cat: 'groceries' }],
  ['Unknown header, known bank in body near the account', 'VM-UPIALR',
    'Rs 199.00 debited from Bank of Baroda A/c XX4432 to SPOTIFY via UPI. Ref 634835353535',
    { dir: 'debit', amt: 199, key: 'bob:bank:4432', cat: 'entertainment' }],
];

describe('transactions', () => {
  it.each(CASES)('%s', (_name, address, body, e) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe('transaction');
    expect(a.bucket).toBe('important');
    const t = a.txn!;
    expect(t).not.toBeNull();
    expect(t.direction).toBe(e.dir);
    expect(t.amountPaise).toBe(rs(e.amt));
    expect(t.account?.key ?? null).toBe(e.key);
    expect(t.categoryId).toBe(e.cat);
    if (e.transfer !== undefined) expect(t.isTransfer).toBe(e.transfer);
    else expect(t.isTransfer).toBe(e.cat === 'transfer');
    if (e.bal !== undefined) expect(t.balancePaise).toBe(e.bal === null ? null : rs(e.bal));
    if (e.limit !== undefined) expect(t.availableLimitPaise).toBe(e.limit === null ? null : rs(e.limit));
    if (e.ref !== undefined) expect(t.reference).toBe(e.ref);
    if (e.cp) expect(t.counterparty ?? '').toMatch(e.cp);
    // never a cash account
    expect(['bank', 'credit_card', 'wallet', undefined]).toContain(t.account?.kind);
  });
});

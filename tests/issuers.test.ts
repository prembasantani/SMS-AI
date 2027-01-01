/**
 * Per-issuer phrasing variants, written by hand from the formats Indian banks, card issuers and wallets send.
 * They are NOT copied from tools/gen (different wording, numbers and layouts), and were written before the
 * issuer templates in src/core/templates.ts. The first-run score is recorded in tools/ACCURACY.md.
 * All numbers are fictional.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core';
import { rs, sms } from './helpers';

type Txn = {
  type: 'transaction';
  dir: 'debit' | 'credit';
  amt: number;
  key: string | null;
  bal?: number;
  limit?: number;
  transfer?: boolean;
  cat?: string;
  /** expected to be parsed by an issuer template (default true) */
  tpl?: boolean;
};
type Svc = { type: 'service'; balance?: { key: string; amt: number }; tpl?: boolean };

export const ISSUER_CASES: Array<[string, string, string, Txn | Svc]> = [
  // ---------------------------------------------------------------- SBI
  ['sbi upi debit', 'JM-SBIUPI',
    'Dear UPI user A/C X7012 debited by 85.0 on date 03Jan27 trf to SHREE GANESH STOR Refno 700312345678 If not u? call 1800111109 for other services-18001234-SBI',
    { type: 'transaction', dir: 'debit', amt: 85, key: 'sbi:bank:7012' }],
  ['sbi debit by transfer', 'VM-SBIINB',
    'Dear Customer, Your A/C XXXXX7012 has a debit by transfer of Rs 1,500.00 on 02/01/27. Avl Bal Rs 22,418.60.-SBI',
    { type: 'transaction', dir: 'debit', amt: 1500, key: 'sbi:bank:7012', bal: 22418.6 }],
  ['sbi neft salary', 'BP-SBIINB',
    'Dear Customer, INR 52,000.00 credited to your A/c No XX7012 on 01/01/2027 through NEFT with UTR CITIN27001234567 by ACME SOFTWARE PVT LTD, INFO: SALARY JAN. Avl Bal INR 74,418.60-SBI',
    { type: 'transaction', dir: 'credit', amt: 52000, key: 'sbi:bank:7012', bal: 74418.6, cat: 'salary' }],
  ['sbi debit card at atm', 'AD-ATMSBI',
    'Dear Customer, transaction number 7001 for Rs.3000.00 by SBI Debit Card X9914 at SBI ATM S1BW012345 on 02Jan27 at 18:22. Avl bal Rs.19418.60.',
    { type: 'transaction', dir: 'debit', amt: 3000, key: 'sbi:debit_card:9914', cat: 'cash_withdrawal' }],
  ['sbi balance', 'VK-SBIINB',
    'Dear Customer, the available balance in your A/c XX7012 is Rs. 19,418.60 as on 02-01-2027 18:30. -SBI',
    { type: 'service', balance: { key: 'sbi:bank:7012', amt: 19418.6 } }],
  ['sbi declined', 'VM-SBIINB',
    'Your transaction of Rs.2,499.00 at FLIPKART using SBI Debit Card XX9914 has been declined due to insufficient balance. -SBI',
    { type: 'service' }],

  // ---------------------------------------------------------------- HDFC Bank
  ['hdfc upi to vpa', 'VM-HDFCBK',
    'Rs.640.00 debited from a/c **3021 on 03-01-27 to VPA zomato.payu@hdfcbank(UPI Ref No 700398765432). Not you? Call on 18002586161 to report',
    { type: 'transaction', dir: 'debit', amt: 640, key: 'hdfc:bank:3021' }],
  ['hdfc credit alert', 'AX-HDFCBK',
    'Credit Alert!\nRs.2,000.00 credited to HDFC Bank A/c XX3021 on 03-01-27 from VPA ravi.kumar@okicici (UPI 700311122233)',
    { type: 'transaction', dir: 'credit', amt: 2000, key: 'hdfc:bank:3021' }],
  ['hdfc credit card, thank-you wording', 'VM-HDFCBK',
    'Thank you for using your HDFC Bank Credit Card ending 8842 for Rs 2,150.00 at DMART AVENUE on 2027-01-03:11:42:10. Avl Lmt: Rs 88,210.00',
    { type: 'transaction', dir: 'debit', amt: 2150, key: 'hdfc:credit_card:8842', limit: 88210 }],
  ['hdfc card payment received, capitals', 'VM-HDFCBK',
    'DEAR HDFCBANK CARDMEMBER, PAYMENT OF Rs. 15,000.00 RECEIVED TOWARDS YOUR CREDIT CARD ENDING WITH 8842 ON 02-01-2027. YOUR AVAILABLE LIMIT IS Rs. 1,03,210.00',
    { type: 'transaction', dir: 'credit', amt: 15000, key: 'hdfc:credit_card:8842', transfer: true }],
  ['hdfc balance', 'VM-HDFCBK',
    'Available Bal in HDFC Bank A/c XX3021 as on 03-JAN-27 is INR 14,220.50. Cheques are subject to clearing. For real time A/C Bal dial 18002703333',
    { type: 'service', balance: { key: 'hdfc:bank:3021', amt: 14220.5 } }],
  ['hdfc debit card atm', 'VM-HDFCBK',
    'Rs.5000.00 withdrawn from HDFC Bank Debit Card xx6190 at ATM NR CITY MALL on 2027-01-03:19:05:11. Avl bal: Rs.9220.50',
    { type: 'transaction', dir: 'debit', amt: 5000, key: 'hdfc:debit_card:6190', cat: 'cash_withdrawal' }],
  ['hdfc imps to another account', 'VM-HDFCBK',
    'IMPS: Rs 8,000.00 debited from HDFC Bank A/c XX3021 on 03-01-27 to A/c XX5510 (IFSC SBIN0004321). Ref 700345678901. Avl bal INR 6,220.50',
    { type: 'transaction', dir: 'debit', amt: 8000, key: 'hdfc:bank:3021', bal: 6220.5 }],

  // ---------------------------------------------------------------- ICICI Bank
  ['icici upi, 3-digit mask', 'VM-ICICIT',
    'ICICI Bank Acct XX517 debited for Rs 1,249.00 on 03-Jan-27; AMAZON PAY credited. UPI:700355566677. Call 18002662 for dispute.',
    { type: 'transaction', dir: 'debit', amt: 1249, key: 'icici:bank:517' }],
  ['icici upi credit from a person', 'JD-ICICIB',
    'Dear Customer, Acct XX517 is credited with Rs 3,500.00 on 02-Jan-27 from MEERA NAIR. UPI:700344455566-ICICI Bank.',
    { type: 'transaction', dir: 'credit', amt: 3500, key: 'icici:bank:517' }],
  ['icici credit card, used-for wording', 'VM-ICICIB',
    'ICICI Bank Credit Card XX8831 has been used for a transaction of INR 799.00 on Jan 03, 2027 at SWIGGY. Info: POS. The Available Credit Limit on your card is INR 2,41,201.00.',
    { type: 'transaction', dir: 'debit', amt: 799, key: 'icici:credit_card:8831', limit: 241201 }],
  ['icici card payment on card account', 'VM-ICICIB',
    'Dear Customer, Payment of INR 12,500.00 has been received on your ICICI Bank Credit Card Account 4xxx8831 on 02-Jan-27. Thank you.',
    { type: 'transaction', dir: 'credit', amt: 12500, key: 'icici:credit_card:8831', transfer: true }],
  ['icici balance', 'VM-ICICIB',
    'The Available Balance in your ICICI Bank Account XX517 is INR 18,050.20 as on 03-Jan-27.',
    { type: 'service', balance: { key: 'icici:bank:517', amt: 18050.2 } }],
  ['icici neft credit', 'VM-ICICIB',
    'ICICI Bank Account XX517 credited:Rs. 45,000.00 on 01-Jan-27. Info NEFT-CITIN27001112233-ACME. Available Balance is Rs. 63,050.20.',
    { type: 'transaction', dir: 'credit', amt: 45000, key: 'icici:bank:517', bal: 63050.2 }],
  ['icici card declined', 'VM-ICICIB',
    'Transaction of INR 5,000.00 on ICICI Bank Credit Card XX8831 at FLIPKART has been declined as it exceeds the available limit.',
    { type: 'service' }],

  // ---------------------------------------------------------------- Axis Bank
  ['axis card spend, multi-line', 'AX-AXISBK',
    'Spent INR 1,120.00\nAxis Bank Card no. XX4417\n03-01-27 21:14:09 IST\nBLINKIT\nAvl Limit: INR 72,880.00\nNot you? SMS BLOCK 4417 to 919951860002',
    { type: 'transaction', dir: 'debit', amt: 1120, key: 'axis:credit_card:4417', limit: 72880 }],
  ['axis upi debit, multi-line', 'AX-AXISBK',
    'Debit INR 340.00\nAxis Bank A/c XX8123\n03-01-27 13:22:51\nUPI/P2M/700377788899/UBER INDIA\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank',
    { type: 'transaction', dir: 'debit', amt: 340, key: 'axis:bank:8123' }],
  ['axis neft credit, multi-line', 'AX-AXISBK',
    'Credit INR 60,000.00\nAxis Bank A/c XX8123\n01-01-27 09:10:22\nNEFT/CITIN27005556667/ACME LABS\nAvl Bal INR 71,200.00',
    { type: 'transaction', dir: 'credit', amt: 60000, key: 'axis:bank:8123', bal: 71200 }],
  ['axis card payment', 'AX-AXISBK',
    'Payment of INR 20,000.00 received on your Axis Bank Credit Card no. XX4417 on 02-01-27. Thank you.',
    { type: 'transaction', dir: 'credit', amt: 20000, key: 'axis:credit_card:4417', transfer: true }],
  ['axis debit card atm', 'AX-AXISBK',
    'INR 2,000.00 withdrawn from Axis Bank Debit Card no. XX3300 at ATM AXIS MG ROAD on 03-01-27 14:10:11. Avl Bal INR 11,200.00',
    { type: 'transaction', dir: 'debit', amt: 2000, key: 'axis:debit_card:3300', cat: 'cash_withdrawal' }],
  ['axis balance', 'AX-AXISBK',
    'Your Axis Bank A/c XX8123 balance is INR 9,200.00 as on 03-01-27 18:00 IST.',
    { type: 'service', balance: { key: 'axis:bank:8123', amt: 9200 } }],

  // ---------------------------------------------------------------- Kotak
  ['kotak upi debit', 'BZ-KOTAKB',
    'Rs.420.00 debited from Kotak Bank AC X9021 to zepto@axisbank on 03-01-27. UPI Ref 700399988877.',
    { type: 'transaction', dir: 'debit', amt: 420, key: 'kotak:bank:9021' }],
  ['kotak upi credit', 'BZ-KOTAKB',
    'Rs.900.00 credited to your Kotak Bank A/c X9021 by priya.s@okhdfcbank on 02-01-27. UPI Ref 700388877766.',
    { type: 'transaction', dir: 'credit', amt: 900, key: 'kotak:bank:9021' }],
  ['kotak credit card', 'VM-KOTAKB',
    'Kotak Credit Card XX6606: INR 1,340.00 spent at BOOKMYSHOW on 03-Jan-2027. Avl limit INR 58,660.00',
    { type: 'transaction', dir: 'debit', amt: 1340, key: 'kotak:credit_card:6606', limit: 58660 }],
  ['kotak imps', 'VM-KOTAKB',
    'Your Kotak Bank a/c XX9021 is debited for Rs.2,500.00 on 03-01-27 towards IMPS to RAJESH K. IMPS Ref 700312312312. Bal Rs.6,120.00',
    { type: 'transaction', dir: 'debit', amt: 2500, key: 'kotak:bank:9021', bal: 6120 }],
  ['kotak balance', 'VM-KOTAKB',
    'Kotak Bank: Available balance in a/c X9021 is Rs.6,120.00 as on 03-01-27 18:00.',
    { type: 'service', balance: { key: 'kotak:bank:9021', amt: 6120 } }],

  // ---------------------------------------------------------------- RBL Bank
  ['rbl card, mask before the name (owner phone)', 'VM-RBLBNK',
    'XXXX4723 RBL Bank credit card: Rs 300 debited at UBER INDIA on 02 Jan',
    { type: 'transaction', dir: 'debit', amt: 300, key: 'rbl:credit_card:4723' }],
  ['rbl card spend with limit', 'VM-RBLBNK',
    'Rs 1,499.00 spent on your RBL Bank Credit Card XXXX4723 at AMAZON on 03-01-2027. Avl limit Rs 48,201.00.',
    { type: 'transaction', dir: 'debit', amt: 1499, key: 'rbl:credit_card:4723', limit: 48201 }],
  ['rbl card used-for', 'VM-RBLBNK',
    'Dear Cardholder, your RBL Bank credit card ending 4723 has been used for INR 650.00 at ZOMATO on 03-Jan-27.',
    { type: 'transaction', dir: 'debit', amt: 650, key: 'rbl:credit_card:4723' }],
  ['rbl card payment', 'VM-RBLBNK',
    'Payment of Rs 10,000.00 has been received on your RBL Bank credit card XXXX4723. Thank you.',
    { type: 'transaction', dir: 'credit', amt: 10000, key: 'rbl:credit_card:4723', transfer: true }],
  ['rbl savings debit', 'VM-RBLBNK',
    'Your RBL Bank A/c XX2094 is debited with Rs 500.00 on 03-01-27 towards UPI/700312341234/SWIGGY. Avl Bal: Rs 12,345.00',
    { type: 'transaction', dir: 'debit', amt: 500, key: 'rbl:bank:2094', bal: 12345 }],

  // ---------------------------------------------------------------- IndusInd
  ['indusind upi debit, long mask', 'VM-INDUSB',
    'Your A/C 2XXXXXX3456 is debited for Rs 540.00 towards UPI/700322233344/ZOMATO on 03-01-2027. Available balance: Rs 21,460.00 - IndusInd Bank',
    { type: 'transaction', dir: 'debit', amt: 540, key: 'indusind:bank:3456', bal: 21460 }],
  ['indusind imps credit', 'VM-INDUSB',
    'INR 3,000.00 credited to your IndusInd Bank A/c XX3456 on 02-01-2027 by IMPS from SUNIL MEHTA. Ref 700311133355. Avl Bal INR 24,460.00',
    { type: 'transaction', dir: 'credit', amt: 3000, key: 'indusind:bank:3456', bal: 24460 }],
  ['indusind credit card', 'VM-INDUSB',
    'Transaction of INR 2,340.00 done on your IndusInd Bank Credit Card XX7781 at CROMA on 03/01/27. Avl Limit INR 97,660.00',
    { type: 'transaction', dir: 'debit', amt: 2340, key: 'indusind:credit_card:7781', limit: 97660 }],
  ['indusind card payment', 'VM-INDUSB',
    'Dear Customer, we have received payment of INR 5,000 towards your IndusInd Bank Credit Card XX7781. Thank you.',
    { type: 'transaction', dir: 'credit', amt: 5000, key: 'indusind:credit_card:7781', transfer: true }],

  // ---------------------------------------------------------------- Yes Bank
  ['yes upi debit', 'VM-YESBNK',
    'INR 250.00 debited from A/c XX5012 on 03-JAN-2027 for UPI-700366655544-SWIGGY. Avl Bal INR 4,750.00 - YES BANK',
    { type: 'transaction', dir: 'debit', amt: 250, key: 'yes:bank:5012', bal: 4750 }],
  ['yes neft credit', 'VM-YESBNK',
    'INR 10,000.00 credited to your YES BANK A/c XX5012 on 02-JAN-2027 via NEFT from ACME PVT LTD. Avl Bal INR 14,750.00',
    { type: 'transaction', dir: 'credit', amt: 10000, key: 'yes:bank:5012', bal: 14750 }],
  ['yes credit card', 'VM-YESBNK',
    'INR 1,100.00 spent on YES BANK Credit Card XX9090 at PVR on 03-01-2027 20:10:05. Avl Lmt INR 38,900.00',
    { type: 'transaction', dir: 'debit', amt: 1100, key: 'yes:credit_card:9090', limit: 38900 }],

  // ---------------------------------------------------------------- IDFC FIRST
  ['idfc upi debit', 'VM-IDFCFB',
    'Your A/C XXXXXXX4410 has been debited by INR 760.00 on 03/01/2027 for UPI txn to swiggy@icici. New Bal: INR 8,240.00. - IDFC FIRST Bank',
    { type: 'transaction', dir: 'debit', amt: 760, key: 'idfc:bank:4410', bal: 8240 }],
  ['idfc credit card', 'VM-IDFCFB',
    'Transaction Successful! INR 1,299.00 spent on your IDFC FIRST Bank Credit Card ending XX3318 at NETFLIX on 03 JAN 2027 at 08:11 PM. Avbl Limit: INR 47,701.00',
    { type: 'transaction', dir: 'debit', amt: 1299, key: 'idfc:credit_card:3318', limit: 47701 }],
  ['idfc imps credit', 'VM-IDFCFB',
    'INR 2,000.00 credited to your IDFC FIRST Bank A/C XXXXXXX4410 on 02/01/2027 via IMPS. Ref 700355544433. New Bal: INR 10,240.00',
    { type: 'transaction', dir: 'credit', amt: 2000, key: 'idfc:bank:4410', bal: 10240 }],

  // ---------------------------------------------------------------- AU Small Finance Bank
  ['au debit-of wording', 'VM-AUBANK',
    'Debit of INR 500.00 from A/c XX7731 on 03-Jan-27 for UPI/700377744411/BIGBASKET. Avl Bal INR 6,500.00. AU Small Finance Bank',
    { type: 'transaction', dir: 'debit', amt: 500, key: 'au:bank:7731', bal: 6500 }],
  ['au credit-of wording', 'VM-AUBANK',
    'Credit of INR 1,500.00 to A/c XX7731 on 02-Jan-27 by NEFT from RAMESH. Avl Bal INR 7,000.00. AU Small Finance Bank',
    { type: 'transaction', dir: 'credit', amt: 1500, key: 'au:bank:7731', bal: 7000 }],
  ['au credit card', 'VM-AUBANK',
    'INR 899.00 spent on AU Bank Credit Card XX2201 at SPOTIFY on 03-01-27. Avl Lmt INR 49,101.00',
    { type: 'transaction', dir: 'debit', amt: 899, key: 'au:credit_card:2201', limit: 49101 }],

  // ---------------------------------------------------------------- Federal Bank
  ['federal upi debit', 'VM-FEDBNK',
    'Rs 350.00 debited from your A/c XX6203 to VPA blinkit@hdfcbank on 03-01-2027. Ref 700333322211. Bal: Rs 12,650.00 -Federal Bank',
    { type: 'transaction', dir: 'debit', amt: 350, key: 'federal:bank:6203', bal: 12650 }],
  ['federal upi credit', 'VM-FEDBNK',
    'Rs 4,000.00 credited to your A/c XX6203 on 02-01-2027 via UPI from anita@okaxis. Ref 700322211100 -Federal Bank',
    { type: 'transaction', dir: 'credit', amt: 4000, key: 'federal:bank:6203' }],
  ['federal atm', 'VM-FEDBNK',
    'Federal Bank: Rs 2000 withdrawn from A/c XX6203 at ATM THRISSUR on 03JAN2027. Bal Rs 10,650.00',
    { type: 'transaction', dir: 'debit', amt: 2000, key: 'federal:bank:6203', bal: 10650, cat: 'cash_withdrawal' }],

  // ---------------------------------------------------------------- PNB
  ['pnb account debited with', 'VM-PNBSMS',
    'Your Account XX2210 has been debited with INR 450.00 on 03-01-2027 via UPI Ref 700311100099. Available Balance INR 5,050.00 -PNB',
    { type: 'transaction', dir: 'debit', amt: 450, key: 'pnb:bank:2210', bal: 5050 }],
  ['pnb account credited with', 'VM-PNBSMS',
    'Your Account XX2210 has been credited with INR 2,500.00 on 02-01-2027 via NEFT from ANIL. Available Balance INR 5,500.00 -PNB',
    { type: 'transaction', dir: 'credit', amt: 2500, key: 'pnb:bank:2210', bal: 5500 }],

  // ---------------------------------------------------------------- Bank of Baroda
  ['bob debited to upi', 'JM-BOBTXN',
    'Rs.320.00 debited from A/c ...8812 on 03-01-27 to UPI/700398712345/BLINKIT. Avl Bal Rs.9,680.00 -Bank of Baroda',
    { type: 'transaction', dir: 'debit', amt: 320, key: 'bob:bank:8812', bal: 9680 }],
  ['bob credited by vpa', 'JM-BOBTXN',
    'Rs.1500 credited to A/c XXXXXX8812 by kiran@oksbi UPI Ref 700398754321. Avl Bal Rs.11,180.00 -BOB',
    { type: 'transaction', dir: 'credit', amt: 1500, key: 'bob:bank:8812', bal: 11180 }],

  // ---------------------------------------------------------------- Canara Bank
  ['canara debit, 3-digit mask', 'VM-CANBNK',
    'Your a/c XXX456 debited for INR 275.00 on 03-01-2027 by UPI ref 700366611122. Avl bal INR 3,725.00 -Canara Bank',
    { type: 'transaction', dir: 'debit', amt: 275, key: 'canara:bank:456', bal: 3725 }],
  ['canara neft credit', 'VM-CANBNK',
    'INR 8,000.00 has been CREDITED to your account XXX456 on 02/01/2027 by NEFT from ACME. Total Avail.bal INR 11,725.00 - Canara Bank',
    { type: 'transaction', dir: 'credit', amt: 8000, key: 'canara:bank:456', bal: 11725 }],

  // ---------------------------------------------------------------- Union Bank
  ['union debit', 'VM-UNIONB',
    'Your A/c XX3318 is debited for Rs.199.00 on 03-01-2027 towards UPI ref 700312398765. Avl Bal Rs.2,801.00 -Union Bank of India',
    { type: 'transaction', dir: 'debit', amt: 199, key: 'union:bank:3318', bal: 2801 }],
  ['union credit', 'VM-UNIONB',
    'Your A/c XX3318 is credited for Rs.1,000.00 on 02-01-2027 by NEFT from RAVI. Avl Bal Rs.3,000.00 -Union Bank of India',
    { type: 'transaction', dir: 'credit', amt: 1000, key: 'union:bank:3318', bal: 3000 }],

  // ---------------------------------------------------------------- SBI Card
  ['sbi card transaction made', 'VM-SBICRD',
    'Transaction of Rs.2,899.00 made on your SBI Card ending 7712 at MYNTRA on 03-01-2027. Available limit Rs.61,101.00.',
    { type: 'transaction', dir: 'debit', amt: 2899, key: 'sbicard:credit_card:7712', limit: 61101 }],
  ['sbi card payment', 'VM-SBICRD',
    'We have received payment of Rs.9,000.00 towards your SBI Card ending 7712 on 02/01/27. Thank you.',
    { type: 'transaction', dir: 'credit', amt: 9000, key: 'sbicard:credit_card:7712', transfer: true }],
  ['sbi card declined', 'VM-SBICRD',
    'Your transaction of Rs.15,000.00 at CROMA using SBI Card ending 7712 has been declined due to exceeding the available limit.',
    { type: 'service' }],

  // ---------------------------------------------------------------- American Express
  ['amex charged, 5-digit ending', 'VD-AMEXIN',
    'Amex Alert: INR 3,200.00 charged on your American Express Card ending 21009 at TAJ HOTELS on 03/01/2027.',
    { type: 'transaction', dir: 'debit', amt: 3200, key: 'amex:credit_card:1009' }],
  ['amex payment', 'VD-AMEXIN',
    'We have received your payment of INR 25,000.00 towards your American Express Card ending 21009 on 02 Jan 2027.',
    { type: 'transaction', dir: 'credit', amt: 25000, key: 'amex:credit_card:1009', transfer: true }],

  // ---------------------------------------------------------------- Paytm
  ['paytm wallet paid', 'VM-IPAYTM',
    'Rs.60 paid to CHAI SUTTA BAR from your Paytm Wallet. Wallet Balance: Rs.340.50. Order ID 700312399',
    { type: 'transaction', dir: 'debit', amt: 60, key: 'paytm:wallet:', bal: 340.5 }],
  ['paytm wallet top-up', 'VM-IPAYTM',
    'Rs.500 added to Paytm Wallet successfully. Updated Balance: Rs.840.50',
    { type: 'transaction', dir: 'credit', amt: 500, key: 'paytm:wallet:', bal: 840.5, transfer: true }],
  ['paytm payments bank sent', 'VM-PAYTMB',
    'Rs.1,200 sent to ramesh@ptyes from Paytm Payments Bank a/c XX8891. UPI Ref 700355500011',
    { type: 'transaction', dir: 'debit', amt: 1200, key: 'paytm:bank:8891' }],
  ['paytm payments bank received', 'VM-PAYTMB',
    'Received Rs.750 in your Paytm Payments Bank a/c XX8891 from ANJALI. UPI Ref 700355500022',
    { type: 'transaction', dir: 'credit', amt: 750, key: 'paytm:bank:8891' }],

  // ---------------------------------------------------------------- Amazon Pay
  ['amazon pay balance payment', 'VM-AMZPAY',
    'Payment of Rs 349.00 to Swiggy using Amazon Pay balance is successful. Amazon Pay balance: Rs 651.00',
    { type: 'transaction', dir: 'debit', amt: 349, key: 'amazonpay:wallet:', bal: 651 }],
  ['amazon pay top-up', 'VM-AMZPAY',
    'Rs 1,000.00 added to your Amazon Pay balance. Balance: Rs 1,651.00',
    { type: 'transaction', dir: 'credit', amt: 1000, key: 'amazonpay:wallet:', bal: 1651, transfer: true }],

  // ---------------------------------------------------------------- PhonePe (account belongs to the named bank)
  ['phonepe paid from a bank account', 'VM-PHONPE',
    '₹150 paid to Rapido from your HDFC Bank account XX3021 via PhonePe. UPI Ref No 700377712345',
    { type: 'transaction', dir: 'debit', amt: 150, key: 'hdfc:bank:3021' }],
  ['phonepe wallet paid', 'VM-PHONPE',
    'Paid ₹80 to Chai Point from your PhonePe Wallet. Wallet balance ₹420.',
    { type: 'transaction', dir: 'debit', amt: 80, key: 'phonepe:wallet:', bal: 420 }],
  ['phonepe received into a bank account', 'VM-PHONPE',
    'Received ₹500 from Rohit in your ICICI Bank a/c XX517 on PhonePe. UPI Ref 700377754321',
    { type: 'transaction', dir: 'credit', amt: 500, key: 'icici:bank:517' }],

  // ---------------------------------------------------------------- MobiKwik
  ['mobikwik wallet payment', 'VM-MOBIKW',
    'Payment of Rs.120 to SWIGGY successful via MobiKwik Wallet. Updated balance: Rs.380.00',
    { type: 'transaction', dir: 'debit', amt: 120, key: 'mobikwik:wallet:', bal: 380 }],
  ['mobikwik wallet top-up', 'VM-MOBIKW',
    'Rs.500 added to your MobiKwik wallet. Updated balance Rs.880.00',
    { type: 'transaction', dir: 'credit', amt: 500, key: 'mobikwik:wallet:', bal: 880, transfer: true }],
];

describe('issuer phrasing variants', () => {
  it.each(ISSUER_CASES)('%s', (_name, address, body, e) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe(e.type);
    if (e.tpl !== false) expect(a.parsedBy ?? '').toMatch(/^template:/);
    if (e.type === 'transaction') {
      const t = a.txn!;
      expect(t).not.toBeNull();
      expect(t.direction).toBe(e.dir);
      expect(t.amountPaise).toBe(rs(e.amt));
      expect(t.account?.key ?? null).toBe(e.key);
      if (e.bal !== undefined) expect(t.balancePaise).toBe(rs(e.bal));
      if (e.limit !== undefined) expect(t.availableLimitPaise).toBe(rs(e.limit));
      if (e.transfer !== undefined) expect(t.isTransfer).toBe(e.transfer);
      if (e.cat) expect(t.categoryId).toBe(e.cat);
      if (t.account) expect(a.confidence).toBe('high');
    } else {
      expect(a.txn).toBeNull();
      if (e.balance) {
        expect(a.balance?.account.key).toBe(e.balance.key);
        expect(a.balance?.balancePaise).toBe(rs(e.balance.amt));
      }
    }
  });
});

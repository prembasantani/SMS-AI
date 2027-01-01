/** Message types and buckets: OTPs, scams, promotions, people, deliveries, service notices. */
import { describe, expect, it } from 'vitest';
import { analyze, parseSender } from '../src/core';
import { sms } from './helpers';

describe('otp', () => {
  const cases: Array<[string, string, string, string]> = [
    ['bank login', 'VM-HDFCBK', '483920 is your OTP for login to HDFC Bank NetBanking. Valid for 5 mins. Do not share with anyone.', '483920'],
    ['card txn OTP mentions an amount and a card', 'VK-ICICIB', 'OTP for txn of Rs 2,499.00 at AMAZON on your ICICI Bank Card XX4006 is 729104. Valid for 10 mins. Do not share', '729104'],
    ['Google G- prefix', 'VM-GOOGLE', 'G-492817 is your Google verification code.', '492817'],
    ['four digit app code', 'AD-SWIGGY', "Your Swiggy verification code is 5521. Don't share it with anyone.", '5521'],
    ['one time password wording', 'VM-ZOMATO', 'Use 908172 as one time password (OTP) to verify your mobile number on Zomato', '908172'],
    ['colon after OTP', 'JD-SBIOTP-S', 'OTP:660213 for your SBI YONO login. Do not share this with anyone including bank staff.', '660213'],
    ['OTP from a long number', '+919000012345', 'Your Uber code is 7731. Never share this code.', '7731'],
    ['Aadhaar', 'VM-UIDAI', 'OTP for Aadhaar (XX4421) is 118273 (valid for 10 mins). -UIDAI', '118273'],
  ];
  it.each(cases)('%s', (_n, address, body, code) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe('otp');
    expect(a.otp).toBe(code);
    expect(a.txn).toBeNull();
    expect(a.bucket).toBe('important');
  });

  it('a transaction alert with a "never share OTP" footer stays a transaction', () => {
    const a = analyze(sms('VM-SBIINB', 'Your A/c XX3345 debited by Rs 450.00 on 14Dec26 at POS AMAZON. Never share OTP/PIN/CVV with anyone. Call 1800 1234'));
    expect(a.type).toBe('transaction');
    expect(a.otp).toBeNull();
  });
});

describe('spam and phishing', () => {
  const cases: Array<[string, string, string]> = [
    ['KYC block threat with a fake link', '+918888877777', 'Dear SBI customer your YONO account will be blocked today. Update PAN immediately http://sbi-kyc-update.xyz/login'],
    ['instant loan with a short link', 'AX-LNDAPP', 'Instant personal loan up to Rs 3,00,000 approved in 5 mins! No documents. Apply: bit.ly/quickloan2'],
    ['lottery', '+917000011111', 'Congratulations! Your number won Rs 25,00,000 in KBC lucky draw. Call 9876500000 to claim'],
    ['electricity disconnection scam', '+916290011223', 'Dear consumer your electricity power will be disconnected tonight at 9.30pm because your previous month bill was not update. Contact electricity officer 7908011223'],
    ['part-time job', 'VK-HRJOBS', 'Part-time job offer: earn Rs 5000 daily from home. WhatsApp wa.me/919000000001'],
    ['fake bank credit from a phone number with a link', '+919123400000', 'Rs 10,000 credited to your A/c XX4821. To view details click http://bit.ly/hdfc-view'],
  ];
  it.each(cases)('%s', (_n, address, body) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe('spam');
    expect(a.bucket).toBe('promotional');
    expect(a.txn).toBeNull();
  });
});

describe('promotions', () => {
  const cases: Array<[string, string, string]> = [
    ['fashion sale', 'AD-MYNTRA', 'Flat 60% OFF on 1000+ styles! Myntra End of Reason Sale ends tonight. Shop now: myntr.it/abc'],
    ['food coupon', 'VM-ZOMATO', 'Craving pizza? Get 50% off up to Rs 100 on your next order. Use code TRYNEW. Order now!'],
    ['telecom plan ad is not a recharge reminder', 'VM-AIRTEL', 'Recharge with Rs 349 and get 2GB/day + Unlimited calls for 28 days. Recharge now: airtel.in/r'],
    ['bank FD ad', 'VM-KOTAKB', 'Kotak 811: Open an FD at 7.75% p.a. and earn more. Limited period offer. Click kotak.com/fd T&C apply'],
    ['bank loan ad mentioning credit and an a/c', 'VM-HDFCBK', 'Pre-approved Personal Loan of Rs 5,00,000 can be credited to your a/c XX4821 instantly! Apply now: hdfcbk.io/xyz T&C'],
    ['-P suffix', 'JD-ICICIB-P', 'Get up to 10% cashback on ICICI Bank Credit Card XX4006 this Diwali'],
    ['card upgrade', 'VM-SBICRD', 'Your SBI Card is eligible for a credit limit upgrade to Rs 2,50,000. Click sbicard.com/upg to accept. T&C apply'],
    ['OTT', 'VM-NETFLX', 'New on Netflix this week: 5 new thrillers. Watch now at netflix.com'],
  ];
  it.each(cases)('%s', (_n, address, body) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe('promotional');
    expect(a.bucket).toBe('promotional');
    expect(a.txn).toBeNull();
    expect(a.balance).toBeNull();
  });
});

describe('personal', () => {
  const cases: Array<[string, string]> = [
    ['+919900011122', 'Hi bhai, reached home? Call me when free'],
    ['+91 98765 43210', "Mom's birthday dinner at 8, don't be late!"],
    ['9845012345', 'Send the wifi password pls'],
    ['+919812345678', 'Rs 2,000 credited to your A/c XX4821 - HDFC Bank'],
  ];
  it.each(cases)('%s: %s', (address, body) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe('personal');
    expect(a.txn).toBeNull();
    expect(a.senderName).toBe(address);
  });
});

describe('delivery', () => {
  const cases: Array<[string, string]> = [
    ['AX-AMAZON', "Shipped: Your Amazon order for 'Boat Airdopes 141' will be delivered by Wed, 16 Dec. Track: amzn.in/d/abc"],
    ['VM-DELHVY', 'Your shipment AWB 1234567890123 from Flipkart is out for delivery today. Agent: 98xxxxxx21'],
    ['AD-SWIGGY', 'Your Swiggy order is on the way! Delivery partner Ravi will reach in 20 mins.'],
    ['VK-BLUDRT', 'Blue Dart: Shipment 90812345671 has been delivered. Thank you.'],
  ];
  it.each(cases)('%s', (address, body) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe('delivery');
    expect(a.bucket).toBe('important');
  });
});

describe('service', () => {
  const cases: Array<[string, string]> = [
    ['VM-SBIINB', 'Your KYC has been successfully updated for A/c XX3345. -SBI'],
    ['VM-HDFCBK', 'Beneficiary RAHUL SHARMA added to your NetBanking. If not done by you call 18002586161'],
    ['VM-CAMSMF', 'Your SIP of Rs 5,000 in Parag Parikh Flexi Cap Fund Folio 12345678 has been processed. Units: 62.345'],
    ['VM-AIRTEL', 'Recharge of Rs 299 successful for 98XXXXXX12. Validity 28 days'],
    ['VM-HDFCBK', 'Txn of INR 5,000.00 on HDFC Bank Card XX7788 at FLIPKART declined due to insufficient limit'],
    ['VM-SBIUPI', 'Your UPI txn of Rs 300 to SWIGGY failed. Amount if debited will be reversed within 3 days. Ref 634830303030 - SBI'],
    ['VM-PHONPE', 'ANIL KUMAR has requested money Rs 500 from you on PhonePe. Approve only if you know the person'],
    ['VM-HDFCLI', 'Dear Customer, we have received premium of Rs 25,000.00 for policy no 21345678 on 14/12/2026. Thank you. HDFC Life'],
  ];
  it.each(cases)('%s: %s', (address, body) => {
    const a = analyze(sms(address, body));
    expect(a.type).toBe('service');
    expect(a.txn).toBeNull();
  });

  it('balance enquiry reports a balance but no transaction', () => {
    const a = analyze(sms('VM-SBIINB', 'Avl Bal in your A/c XX3345 is Rs 18,240.50 as on 14-Dec-26 -SBI'));
    expect(a.type).toBe('service');
    expect(a.txn).toBeNull();
    expect(a.balance).toEqual({ account: expect.objectContaining({ key: 'sbi:bank:3345' }), balancePaise: 1824050 });
  });

  it('balance "as on <date> is"', () => {
    const a = analyze(sms('VM-KOTAKB', 'Your Kotak Bank a/c X5521 balance as on 14/12/26 is Rs.12,004.00'));
    expect(a.balance?.account.key).toBe('kotak:bank:5521');
    expect(a.balance?.balancePaise).toBe(1200400);
  });
});

describe('sender ids', () => {
  it('parses DLT headers with operator prefix and TRAI suffix', () => {
    expect(parseSender('JD-SBIINB-S')).toMatchObject({ header: 'SBIINB', suffix: 'S', isPhone: false });
    expect(parseSender('VM-HDFCBK')).toMatchObject({ header: 'HDFCBK', suffix: null });
    expect(parseSender('AX-AMAZON-T')).toMatchObject({ header: 'AMAZON', suffix: 'T' });
    expect(parseSender('HDFCBK')).toMatchObject({ header: 'HDFCBK' });
  });
  it('recognises phone numbers and short codes', () => {
    expect(parseSender('+91 98765 43210').isPhone).toBe(true);
    expect(parseSender('09876543210').isPhone).toBe(true);
    expect(parseSender('57575').isShortCode).toBe(true);
  });
  it('names the issuer for bank headers', () => {
    expect(analyze(sms('JD-SBIINB-S', 'Your KYC is updated.')).senderName).toBe('SBI');
    expect(analyze(sms('VK-AxisBk', 'Welcome to Axis Bank mobile banking')).senderName).toBe('Axis Bank');
    expect(analyze(sms('VM-HDFCLI', 'Thank you for choosing HDFC Life')).senderName).toBe('HDFC Life');
  });
});

/**
 * Non-money message families (OTP, promotions, spam, personal, delivery, reminders, service). Each family has
 * group A and group B variants with different wording and senders, so a model trained on A can be tested on B.
 */
import type { MessageType, ReminderKind } from '../../src/core/types';
import { type Group } from './banks';
import { AIRPORTS, CHAT_A, CHAT_B, CITIES, DOCTORS, FIRST, LAST, SHADY_URLS, SHORT_URLS } from './pools';
import { type R, fmtAmt, fmtDate, fmtTime, istMidnight } from './util';

export interface OtherLabel {
  type: MessageType;
  otp?: string;
  reminder?: { kind: ReminderKind; dueAt: number | null; amountPaise: number | null; accountKey: string | null };
  balance?: { accountKey: string; balancePaise: number };
}
export interface OtherMsg {
  address: string;
  body: string;
  label: OtherLabel;
  template: string;
}
export type Family = (r: R, at: number) => OtherMsg;

const DAY = 86_400_000;
const OPS = ['VM', 'VK', 'AD', 'AX', 'JD', 'BZ', 'CP', 'JM', 'TM', 'BP', 'VD', 'JK', 'AM', 'TX'];
export function hdr(r: R, h: string, suffix?: string): string {
  const s = suffix ?? (r.chance(0.25) ? r.pick(['S', 'T']) : '');
  return `${r.pick(OPS)}-${h}${s ? '-' + s : ''}`;
}
function phone(r: R): string {
  const n = r.digits(10, '6789');
  return r.chance(0.8) ? `+91${n}` : n;
}
function maskPhone(r: R): string {
  return `${r.digits(2, '6789')}XXXXXX${r.digits(2, '0123456789')}`;
}
const otpCode = (r: R, n: number) => r.digits(n, '123456789');

// ---------------------------------------------------------------- OTP
export const OTP: Record<Group, Family[]> = {
  A: [
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'HDFCBK'), body: `${c} is your OTP for login to HDFC Bank NetBanking. Valid for 5 mins. Do not share with anyone.`, label: { type: 'otp', otp: c }, template: 'otp.hdfc.login' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'ICICIB'), body: `OTP for txn of ${fmtAmt(r.amount(100, 20000), 'Rs ')} at ${r.pick(['AMAZON', 'FLIPKART', 'MYNTRA', 'MAKEMYTRIP'])} on your ICICI Bank Card XX4006 is ${c}. Valid for 10 mins. Do not share`, label: { type: 'otp', otp: c }, template: 'otp.icici.card' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'AMAZON'), body: `${c} is your Amazon OTP. Do not share it with anyone.`, label: { type: 'otp', otp: c }, template: 'otp.amazon' }; },
    (r) => { const c = otpCode(r, 4); return { address: hdr(r, 'SWIGGY'), body: `Your Swiggy verification code is ${c}. Don't share it with anyone.`, label: { type: 'otp', otp: c }, template: 'otp.swiggy' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'GOOGLE'), body: `G-${c} is your Google verification code.`, label: { type: 'otp', otp: c }, template: 'otp.google' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'SBIOTP'), body: `OTP:${c} for your SBI YONO login. Do not share this with anyone including bank staff.`, label: { type: 'otp', otp: c }, template: 'otp.sbi' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'UIDAI'), body: `OTP for Aadhaar (XX${r.digits(4)}) is ${c} (valid for 10 mins). -UIDAI`, label: { type: 'otp', otp: c }, template: 'otp.uidai' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'FLPKRT'), body: `${c} is the OTP to verify your Flipkart account. Valid for 10 minutes.`, label: { type: 'otp', otp: c }, template: 'otp.flipkart' }; },
  ],
  B: [
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'AXISBK'), body: `Use ${c} as OTP to complete your Axis Bank transaction of ${fmtAmt(r.amount(100, 20000), 'INR ')}. OTP is valid for 3 minutes. Never share your OTP.`, label: { type: 'otp', otp: c }, template: 'otp.axis.txn' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'ZOMATO'), body: `Use ${c} as one time password (OTP) to verify your mobile number on Zomato`, label: { type: 'otp', otp: c }, template: 'otp.zomato' }; },
    (r) => { const c = otpCode(r, 4); return { address: hdr(r, 'UBERIN'), body: `Your Uber code is ${c}. Never share this code.`, label: { type: 'otp', otp: c }, template: 'otp.uber' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'KOTAKB'), body: `Dear Customer, ${c} is the One Time Password for your Kotak Bank net banking login. It is valid for 5 minutes. Please do not share it with anyone.`, label: { type: 'otp', otp: c }, template: 'otp.kotak' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'IRCTCI'), body: `Your OTP for IRCTC registration/login is ${c}. It is valid for 15 minutes.`, label: { type: 'otp', otp: c }, template: 'otp.irctc' }; },
    (r) => { const c = otpCode(r, 6); return { address: hdr(r, 'PHONPE'), body: `${c} is your PhonePe verification code. Please do not share this with anyone. ${r.alnum(11)}`, label: { type: 'otp', otp: c }, template: 'otp.phonepe' }; },
    (r) => { const c = otpCode(r, 8); return { address: hdr(r, 'NSDLCA'), body: `Your verification code for PAN services is ${c}. Do not disclose it to anyone.`, label: { type: 'otp', otp: c }, template: 'otp.nsdl' }; },
  ],
};

// ---------------------------------------------------------------- promotional
export const PROMO: Record<Group, Family[]> = {
  A: [
    (r) => ({ address: hdr(r, 'MYNTRA', r.chance(0.3) ? 'P' : ''), body: `Flat ${r.pick([40, 50, 60, 70])}% OFF on ${r.pick(['1000+', '5000+'])} styles! Myntra End of Reason Sale ends tonight. Shop now: myntr.it/${r.alnum(5)}`, label: { type: 'promotional' }, template: 'promo.myntra' }),
    (r) => ({ address: hdr(r, 'ZOMATO'), body: `Craving ${r.pick(['pizza', 'biryani', 'momos', 'dosa'])}? Get 50% off up to Rs 100 on your next order. Use code ${r.upper(6)}. Order now!`, label: { type: 'promotional' }, template: 'promo.zomato' }),
    (r) => ({ address: hdr(r, 'AIRTEL'), body: `Recharge with Rs ${r.pick([349, 399, 449, 599])} and get ${r.pick(['1.5', '2', '2.5', '3'])}GB/day + Unlimited calls for 28 days. Recharge now: airtel.in/r`, label: { type: 'promotional' }, template: 'promo.airtel' }),
    (r) => ({ address: hdr(r, 'HDFCBK'), body: `Pre-approved Personal Loan of ${fmtAmt(r.amount(100000, 1500000, 'hundred'), 'Rs ')} can be credited to your a/c XX4821 instantly! Apply now: hdfcbk.io/${r.alnum(4)} T&C`, label: { type: 'promotional' }, template: 'promo.hdfc.loan' }),
    (r) => ({ address: hdr(r, 'AMAZON', r.chance(0.3) ? 'P' : ''), body: `Great Indian Festival is LIVE! Up to 75% off on mobiles, electronics & more. Shop now: amzn.in/${r.alnum(6)}`, label: { type: 'promotional' }, template: 'promo.amazon' }),
    (r) => ({ address: hdr(r, 'SBICRD'), body: `Your SBI Card is eligible for a credit limit upgrade to ${fmtAmt(r.amount(150000, 500000, 'hundred'), 'Rs ')}. Click sbicard.com/upg to accept. T&C apply`, label: { type: 'promotional' }, template: 'promo.sbicard.limit' }),
    (r) => ({ address: hdr(r, 'NETFLX'), body: `New on Netflix this week: ${r.pick(['5 new thrillers', 'a new season of your favourite show', 'top 10 Indian films'])}. Watch now at netflix.com`, label: { type: 'promotional' }, template: 'promo.netflix' }),
    (r) => ({ address: hdr(r, 'KOTAKB'), body: `Kotak 811: Open an FD at ${r.pick(['7.25', '7.5', '7.75'])}% p.a. and earn more. Limited period offer. Click kotak.com/fd T&C apply`, label: { type: 'promotional' }, template: 'promo.kotak.fd' }),
    (r) => ({ address: hdr(r, 'BIGBKT'), body: `Weekend Bonanza! Fresh fruits & vegetables at lowest prices. Extra 10% off with code FRESH10. Order on bigbasket.com`, label: { type: 'promotional' }, template: 'promo.bigbasket' }),
    (r) => ({ address: hdr(r, 'ICICIB', 'P'), body: `Get up to 10% cashback on ICICI Bank Credit Card this ${r.pick(['Diwali', 'festive season', 'weekend'])}. T&C apply`, label: { type: 'promotional' }, template: 'promo.icici.p' }),
  ],
  B: [
    (r) => ({ address: hdr(r, 'AJIOIN'), body: `AJIO Big Bold Sale: Min 50-90% off on top brands + extra Rs 300 off. Hurry, limited stock! ajio.me/${r.alnum(5)}`, label: { type: 'promotional' }, template: 'promo.ajio' }),
    (r) => ({ address: hdr(r, 'SWIGGY'), body: `FREE delivery on your next 3 orders! Swiggy One Lite is now just Rs 99. Subscribe today: swig.gy/${r.alnum(4)}`, label: { type: 'promotional' }, template: 'promo.swiggy' }),
    (r) => ({ address: hdr(r, 'JIOINF'), body: `Enjoy True 5G Unlimited data with the Rs ${r.pick([299, 349, 399])} plan. Recharge on MyJio app and get JioHotstar free. Visit jio.com/r`, label: { type: 'promotional' }, template: 'promo.jio' }),
    (r) => ({ address: hdr(r, 'AXISBK'), body: `Dear Customer, you are eligible for an instant Personal Loan up to ${fmtAmt(r.amount(100000, 1000000, 'hundred'), 'Rs ')} at attractive rates. Apply in 2 mins: axisbank.com/pl. T&C`, label: { type: 'promotional' }, template: 'promo.axis.loan' }),
    (r) => ({ address: hdr(r, 'NYKAAC', r.chance(0.3) ? 'P' : ''), body: `Pink Friday Sale is here! Buy 1 Get 1 FREE on makeup + exclusive gifts worth Rs 2000. Don't miss out: nyk.aa/${r.alnum(4)}`, label: { type: 'promotional' }, template: 'promo.nykaa' }),
    (r) => ({ address: hdr(r, 'PLCYBZ'), body: `Term insurance of Rs 1 Crore starting at just Rs ${r.pick([15, 18, 21])}/day! Compare plans from 40+ insurers on Policybazaar. Call 1800-258-5970`, label: { type: 'promotional' }, template: 'promo.policybazaar' }),
    (r) => ({ address: hdr(r, 'BMSHOW'), body: `Advance booking open for ${r.pick(['the biggest release of the year', 'the new Marvel movie', 'the IPL screening'])}! Get Rs 100 off on 2 tickets with code BMS100. Book now`, label: { type: 'promotional' }, template: 'promo.bms' }),
    (r) => ({ address: hdr(r, 'AXISBK', 'P'), body: `Lifetime free Axis Bank credit card with 5% cashback on all online spends. Apply now`, label: { type: 'promotional' }, template: 'promo.axis.p' }),
    (r) => ({ address: hdr(r, 'CROMAR'), body: `Croma Festive Days: Extra Rs 5000 instant discount on laptops with bank cards. No-cost EMI available. Visit your nearest store today`, label: { type: 'promotional' }, template: 'promo.croma' }),
  ],
};

// ---------------------------------------------------------------- spam / phishing
export const SPAM: Record<Group, Family[]> = {
  A: [
    (r) => ({ address: phone(r), body: `Dear SBI customer your YONO account will be blocked today. Update PAN immediately ${r.pick(SHADY_URLS)}`, label: { type: 'spam' }, template: 'spam.kyc.phone' }),
    (r) => ({ address: hdr(r, r.pick(['LNDAPP', 'CASHNW', 'QKLOAN'])), body: `Instant personal loan up to Rs 3,00,000 approved in 5 mins! No documents. Apply: ${r.pick(SHORT_URLS)}`, label: { type: 'spam' }, template: 'spam.loan.hdr' }),
    (r) => ({ address: phone(r), body: `Congratulations! Your number won Rs ${r.pick(['25,00,000', '10,00,000', '50,00,000'])} in KBC lucky draw. Call ${r.digits(10, '6789')} to claim`, label: { type: 'spam' }, template: 'spam.lottery' }),
    (r) => ({ address: phone(r), body: `Dear consumer your electricity power will be disconnected tonight at 9.30pm because your previous month bill was not update. Contact electricity officer ${r.digits(10, '6789')}`, label: { type: 'spam' }, template: 'spam.electricity' }),
    (r) => ({ address: hdr(r, r.pick(['HRJOBS', 'WRKHOM'])), body: `Part-time job offer: earn Rs ${r.pick([3000, 5000, 8000])} daily from home. WhatsApp wa.me/91${r.digits(10, '6789')}`, label: { type: 'spam' }, template: 'spam.job' }),
  ],
  B: [
    (r) => ({ address: phone(r), body: `Your HDFC Bank account has been suspended due to incomplete KYC. Click ${r.pick(SHADY_URLS)} to update your PAN card now`, label: { type: 'spam' }, template: 'spam.kyc2' }),
    (r) => ({ address: phone(r), body: `Your reward points worth Rs ${r.int(2000, 9000)} will expire today. Redeem now at ${r.pick(SHADY_URLS)}`, label: { type: 'spam' }, template: 'spam.rewards' }),
    (r) => ({ address: hdr(r, r.pick(['INDPSX', 'PARCLX'])), body: `India Post: Your parcel is held at our warehouse due to incomplete address. Pay customs fee Rs 25 at ${r.pick(SHADY_URLS)}`, label: { type: 'spam' }, template: 'spam.parcel' }),
    (r) => ({ address: phone(r), body: `Urgent loan within 10 minutes, low CIBIL ok. Whatsapp ${r.digits(10, '6789')} for instant disbursal`, label: { type: 'spam' }, template: 'spam.loan.phone' }),
    (r) => ({ address: phone(r), body: `Rs ${fmtAmt(r.amount(5000, 50000, 'hundred'), 'bare').replace(/\.0$/, '')} credited to your A/c XX${r.digits(4)}. To view details click ${r.pick(SHORT_URLS)}`, label: { type: 'spam' }, template: 'spam.fakecredit' }),
  ],
};

// ---------------------------------------------------------------- personal
const fill = (r: R, s: string) => s.replace('{n}', r.pick(FIRST));
export const PERSONAL: Record<Group, Family[]> = {
  A: [(r) => ({ address: phone(r), body: fill(r, r.pick(CHAT_A)), label: { type: 'personal' }, template: 'personal.a' })],
  B: [(r) => ({ address: phone(r), body: fill(r, r.pick(CHAT_B)), label: { type: 'personal' }, template: 'personal.b' })],
};

// ---------------------------------------------------------------- delivery
const ITEMS = ['Boat Airdopes 141', 'Prestige Induction Cooktop', 'Classmate Notebooks (Pack of 6)', 'Philips Trimmer', 'Milton Bottle 1L', 'Puma Running Shoes', 'Redmi Power Bank'];
export const DELIVERY: Record<Group, Family[]> = {
  A: [
    (r, at) => ({ address: hdr(r, 'AMAZON'), body: `Shipped: Your Amazon order for '${r.pick(ITEMS)}' will be delivered by ${fmtDate(at + 2 * DAY, 'dow, dd Mon')}. Track: amzn.in/d/${r.alnum(6)}`, label: { type: 'delivery' }, template: 'del.amazon.shipped' }),
    (r) => ({ address: hdr(r, 'DELHVY'), body: `Your shipment AWB ${r.digits(13)} from Flipkart is out for delivery today. Agent: ${maskPhone(r)}`, label: { type: 'delivery' }, template: 'del.delhivery' }),
    (r) => ({ address: hdr(r, 'SWIGGY'), body: `Your Swiggy order is on the way! Delivery partner ${r.pick(FIRST)} will reach in ${r.int(10, 35)} mins.`, label: { type: 'delivery' }, template: 'del.swiggy' }),
    (r) => ({ address: hdr(r, 'FLPKRT'), body: `Delivered: Your Flipkart package containing ${r.pick(ITEMS)} has been delivered. Rate your experience: fkrt.it/${r.alnum(5)}`, label: { type: 'delivery' }, template: 'del.flipkart' }),
  ],
  B: [
    (r) => ({ address: hdr(r, 'BLUDRT'), body: `Blue Dart: Shipment ${r.digits(11)} has been delivered. Thank you.`, label: { type: 'delivery' }, template: 'del.bluedart' }),
    (r, at) => ({ address: hdr(r, 'EKARTL'), body: `Ekart: Your order ${r.alnum(3)}${r.digits(9)} will be delivered on ${fmtDate(at + DAY, 'dd Mon yyyy')} by ${r.pick(FIRST)} (${maskPhone(r)}). Keep OTP ready.`, label: { type: 'delivery' }, template: 'del.ekart' }),
    (r) => ({ address: hdr(r, 'MYNTRA'), body: `Your Myntra order with ${r.int(1, 3)} item(s) has been dispatched and is in transit. Track at myntr.it/${r.alnum(5)}`, label: { type: 'delivery' }, template: 'del.myntra' }),
    (r) => ({ address: hdr(r, 'ZEPTON'), body: `Your Zepto order has been picked up and is arriving in ${r.int(6, 14)} minutes.`, label: { type: 'delivery' }, template: 'del.zepto' }),
  ],
};

// ---------------------------------------------------------------- travel / appointment / recharge / bill reminders
function futureDay(r: R, at: number, lo: number, hi: number): number {
  return istMidnight(at) + r.int(lo, hi) * DAY;
}
const rem = (kind: ReminderKind, dueAt: number | null, amountPaise: number | null = null, accountKey: string | null = null) => ({ type: 'reminder' as const, reminder: { kind, dueAt, amountPaise, accountKey } });

export const REMIND: Record<Group, Family[]> = {
  A: [
    (r, at) => {
      const d = futureDay(r, at, 3, 40);
      const [a, b] = [r.pick(AIRPORTS), r.pick(AIRPORTS)];
      const hh = r.int(5, 22), mm = r.pick([0, 15, 30, 45]);
      const dep = d + (hh * 60 + mm) * 60_000;
      return { address: hdr(r, 'INDIGO'), body: `Your IndiGo flight 6E ${r.int(100, 6999)} from ${a} to ${b === a ? 'DEL' : b} on ${fmtDate(d, 'dd Mon yyyy')} at ${fmtTime(dep, '24')} is confirmed. PNR: ${r.alnum(6)}. Web check-in opens 48 hrs before departure.`, label: rem('flight', dep), template: 'rem.indigo' };
    },
    (r, at) => {
      const d = futureDay(r, at, 2, 60);
      const [s1, s2] = [r.pick(['SBC', 'MAS', 'NDLS']), r.pick(['MMCT', 'HYB', 'ERS'])];
      return { address: hdr(r, 'IRCTCI'), body: `PNR:${r.digits(10)},TRN:${r.int(12000, 22999)},DOJ:${fmtDate(d, 'dd-mm-yy')},${r.pick(['SL', '3A', '2A', 'CC'])},${s1}-${s2},DP:${fmtTime(d + r.int(300, 1400) * 60_000, '24')},Boarding at ${s1},Passenger: ${r.pick(FIRST).toUpperCase()}+${r.int(0, 3)}`, label: rem('train', d), template: 'rem.irctc' };
    },
    (r, at) => {
      const d = futureDay(r, at, 1, 14);
      const hh = r.int(9, 18), mm = r.pick([0, 30]);
      const t = d + (hh * 60 + mm) * 60_000;
      return { address: hdr(r, 'APOLLO'), body: `Your appointment with Dr. ${r.pick(DOCTORS)} at Apollo Clinic ${r.pick(CITIES)} is confirmed for ${fmtDate(d, 'dd-Mon-yy')} at ${fmtTime(t, '12')}.`, label: rem('appointment', t), template: 'rem.apollo' };
    },
    (r, at) => {
      const d = futureDay(r, at, 1, 5);
      return { address: hdr(r, 'JIOINF'), body: `Your Jio plan will expire on ${fmtDate(d, 'dd-Mon-yy')}. Recharge now to continue enjoying unlimited services.`, label: rem('recharge', d), template: 'rem.jio' };
    },
    (r, at) => {
      const d = futureDay(r, at, 7, 20);
      const amt = r.amount(400, 3500, 'whole');
      return { address: hdr(r, 'BESCOM'), body: `Dear Consumer, your electricity bill for Acc ID ${r.digits(10)} of ${fmtAmt(amt, 'Rs ')} is due on ${fmtDate(d, 'dd-mm-yyyy')}. Pay via BESCOM Mitra`, label: rem('utility_bill', d, amt), template: 'rem.bescom' };
    },
    (r, at) => {
      const d = futureDay(r, at, 5, 25);
      const amt = r.amount(8000, 45000, 'whole');
      return { address: hdr(r, 'LICIND'), body: `Premium of ${fmtAmt(amt, 'Rs ')} for Policy ${r.digits(9)} is due on ${fmtDate(d, 'dd/mm/yyyy')}. Pay online at licindia.in`, label: rem('insurance', d, amt), template: 'rem.lic' };
    },
  ],
  B: [
    (r, at) => {
      const d = futureDay(r, at, 3, 40);
      const hh = r.int(5, 22), mm = r.pick([0, 10, 25, 40, 55]);
      const dep = d + (hh * 60 + mm) * 60_000;
      return { address: hdr(r, 'AKASAA'), body: `Akasa Air: Booking confirmed! QP ${r.int(1100, 1899)} ${r.pick(AIRPORTS)}-${r.pick(AIRPORTS)} departs ${fmtDate(d, 'dd Mon yyyy')} ${fmtTime(dep, '24')}. PNR ${r.alnum(6)}. Check-in closes 60 min prior.`, label: rem('flight', dep), template: 'rem.akasa' };
    },
    (r, at) => {
      const d = futureDay(r, at, 2, 30);
      const c1 = r.pick(CITIES), c2 = r.pick(CITIES.filter((c) => c !== c1));
      return { address: hdr(r, 'RDBUSS'), body: `redBus: Your ticket TK${r.alnum(6)} is confirmed. Bus: ${r.pick(['SRS Travels', 'VRL Travels', 'Orange Tours', 'KPN Travels'])}, ${c1} to ${c2} on ${fmtDate(d, 'dd-Mon-yy')}, Boarding point ${r.pick(['Madiwala', 'Koyambedu', 'Ameerpet', 'Swargate'])} ${fmtTime(d + r.int(1200, 1400) * 60_000, '24')}, Seat L${r.int(1, 30)}`, label: rem('bus', d), template: 'rem.redbus' };
    },
    (r, at) => {
      const d = futureDay(r, at, 1, 10);
      const t = d + r.int(7, 11) * 3_600_000;
      return { address: hdr(r, 'LALPTH'), body: `Dear ${r.pick(FIRST)}, your home sample collection is scheduled on ${fmtDate(d, 'dd/mm/yyyy')} at ${fmtTime(t, '12')}. Please be fasting for 10-12 hours. - Lal PathLabs`, label: rem('appointment', t), template: 'rem.lalpath' };
    },
    (r, at) => {
      const d = futureDay(r, at, 1, 4);
      return { address: hdr(r, 'AIRTEL'), body: `Your Airtel prepaid pack validity ends on ${fmtDate(d, 'dd Month yyyy')}. Recharge before it ends to avoid interruption of outgoing calls.`, label: rem('recharge', d), template: 'rem.airtel' };
    },
    (r, at) => {
      const d = futureDay(r, at, 5, 18);
      const amt = r.amount(600, 1600, 'whole');
      return { address: hdr(r, 'ACTFBR'), body: `Your ACT Fibernet bill of ${fmtAmt(amt, 'Rs0')} is generated. Due date: ${fmtDate(d, 'dd Mon yyyy')}. Pay at act.in/pay`, label: rem('utility_bill', d, amt), template: 'rem.act' };
    },
    (r, at) => {
      const d = futureDay(r, at, 5, 25);
      const amt = r.amount(10000, 30000, 'whole');
      return { address: hdr(r, 'STARHL'), body: `Dear Policyholder, your Star Health policy ${r.digits(5)}/${r.digits(8)} is due for renewal on ${fmtDate(d, 'dd-mm-yyyy')}. Renewal premium ${fmtAmt(amt, 'Rs.')}. Renew today to stay protected.`, label: rem('insurance', d, amt), template: 'rem.starhealth' };
    },
  ],
};

// ---------------------------------------------------------------- service notices (no money moved)
export const SERVICE: Record<Group, Family[]> = {
  A: [
    (r) => ({ address: hdr(r, 'SBIINB'), body: `Your KYC has been successfully updated for A/c XX3345. -SBI`, label: { type: 'service' }, template: 'svc.sbi.kyc' }),
    (r) => ({ address: hdr(r, 'HDFCBK'), body: `Beneficiary ${r.pick(FIRST).toUpperCase()} ${r.pick(LAST).toUpperCase()} added to your NetBanking. If not done by you call 18002586161`, label: { type: 'service' }, template: 'svc.hdfc.bene' }),
    (r) => ({ address: hdr(r, 'CAMSMF'), body: `Your SIP of ${fmtAmt(r.amount(1000, 10000, 'hundred'), 'Rs ')} in ${r.pick(['Parag Parikh Flexi Cap Fund', 'Nippon India Small Cap Fund', 'HDFC Index Nifty 50 Fund'])} Folio ${r.digits(8)} has been processed. Units: ${r.int(10, 400)}.${r.digits(3)}`, label: { type: 'service' }, template: 'svc.cams.sip' }),
    (r) => ({ address: hdr(r, 'AIRTEL'), body: `Recharge of Rs ${r.pick([199, 299, 479, 719])} successful for ${maskPhone(r)}. Validity ${r.pick([28, 56, 84])} days`, label: { type: 'service' }, template: 'svc.airtel.recharge' }),
    (r) => ({ address: hdr(r, 'HDFCBK'), body: `Txn of ${fmtAmt(r.amount(2000, 50000), 'INR ')} on HDFC Bank Card XX7788 at ${r.pick(['FLIPKART', 'CROMA', 'MAKEMYTRIP'])} declined due to insufficient limit`, label: { type: 'service' }, template: 'svc.hdfc.declined' }),
    (r) => ({ address: hdr(r, 'ICICIB'), body: `Your ICICI Bank Account statement for ${r.pick(['Oct', 'Nov', 'Dec'])} has been sent to your registered email ID. - ICICI Bank`, label: { type: 'service' }, template: 'svc.icici.stmt' }),
    (r) => ({ address: hdr(r, 'HDFCLI'), body: `Dear Customer, we have received premium of ${fmtAmt(r.amount(10000, 50000, 'whole'), 'Rs ')} for policy no ${r.digits(8)}. Thank you. HDFC Life`, label: { type: 'service' }, template: 'svc.hdfclife.premium' }),
    (r) => ({ address: hdr(r, 'ZERODH'), body: `Your order to BUY ${r.int(1, 50)} ${r.pick(['INFY', 'TCS', 'NIFTYBEES', 'HDFCBANK', 'ITC'])} has been executed. Contract note will be emailed. - Zerodha`, label: { type: 'service' }, template: 'svc.zerodha' }),
  ],
  B: [
    (r) => ({ address: hdr(r, 'SBIUPI'), body: `Your UPI txn of Rs ${r.int(100, 2000)} to ${r.pick(['SWIGGY', 'ZOMATO', 'BLINKIT'])} failed. Amount if debited will be reversed within 3 days. Ref ${r.digits(12, '6')} - SBI`, label: { type: 'service' }, template: 'svc.sbi.failed' }),
    (r) => ({ address: hdr(r, 'PHONPE'), body: `${r.pick(FIRST).toUpperCase()} ${r.pick(LAST).toUpperCase()} has requested money Rs ${r.int(100, 3000)} from you on PhonePe. Approve only if you know the person`, label: { type: 'service' }, template: 'svc.phonepe.collect' }),
    (r) => ({ address: hdr(r, 'AXISBK'), body: `Your Axis Bank Mobile Banking MPIN was changed successfully today. If not done by you, call 18604195555`, label: { type: 'service' }, template: 'svc.axis.mpin' }),
    (r) => ({ address: hdr(r, 'KOTAKB'), body: `Cheque book request for your Kotak Bank a/c X5521 has been registered. It will be delivered in 7 working days.`, label: { type: 'service' }, template: 'svc.kotak.chq' }),
    (r) => ({ address: hdr(r, 'NSESMS'), body: `Dear Investor, funds balance reported by your broker as on ${r.int(1, 28)}-${r.pick(['Oct', 'Nov', 'Dec'])} is Rs ${r.int(0, 90000)}.${r.digits(2)} and securities are held. Check your demat account for details. - NSE`, label: { type: 'service' }, template: 'svc.nse' }),
    (r) => ({ address: hdr(r, 'EPFOHO'), body: `Dear Member, your passbook for UAN ${r.digits(12)} is updated with contribution for ${r.pick(['Oct', 'Nov', 'Dec'])} 2026. - EPFO`, label: { type: 'service' }, template: 'svc.epfo' }),
    (r) => ({ address: hdr(r, 'TATAPL'), body: `Dear subscriber, your Tata Play channel pack has been changed successfully. New monthly amount Rs ${r.int(250, 700)}.`, label: { type: 'service' }, template: 'svc.tataplay' }),
  ],
};

// a few genuinely unclear messages
export const UNKNOWN: Record<Group, Family[]> = {
  A: [(r) => ({ address: hdr(r, r.pick(['RWAGRN', 'SOCMSG'])), body: r.pick(['Block C meeting Sunday 11am at clubhouse.', 'Water tanker arrives 7am.', 'Diwali celebration at the park, all welcome']), label: { type: 'unknown' }, template: 'unk.a' })],
  B: [(r) => ({ address: String(r.int(51000, 59999)), body: r.pick(['Reply Y to continue', 'Msg from network', 'Dial *121# for menu', 'Flash: tune in 6pm']), label: { type: 'unknown' }, template: 'unk.b' })],
};

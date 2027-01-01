/**
 * Synthetic corpus: a fictional household's accounts simulated over 12 months, rendered as the SMS those
 * issuers would send, mixed with OTPs, promotions, spam, chats, deliveries, reminders and service messages.
 * Deterministic for a given seed and reference date. Every message carries a ground-truth label.
 */
import type { MessageType, RawSms, ReminderKind } from '../../src/core/types';
import { type Account, type Ev, type EventKind, type Group, STYLES, phonepeCopy } from './banks';
import { DELIVERY, type Family, OTP, PERSONAL, PROMO, REMIND, SERVICE, SPAM, UNKNOWN, hdr } from './other';
import { EMPLOYERS, LENDERS, type Merchant, MERCHANTS, byCat, person } from './pools';
import { type AmtStyle, R, fmtAmt, fmtDate, istMidnight, mulberry32 } from './util';

export interface Label {
  type: MessageType;
  bucket: 'important' | 'promotional';
  group: Group;
  template: string;
  otp?: string;
  txn?: {
    direction: 'debit' | 'credit';
    amountPaise: number;
    accountKey: string | null;
    categoryId: string;
    isTransfer: boolean;
    balancePaise: number | null;
    availableLimitPaise: number | null;
    /** false when the text never names the payee/payer, so the category cannot be inferred from it */
    categoryInferable: boolean;
  };
  reminder?: { kind: ReminderKind; dueAt: number | null; amountPaise: number | null; accountKey: string | null };
  balance?: { accountKey: string; balancePaise: number };
  /** id of the alert this one duplicates (PhonePe copy of a bank alert) */
  duplicateOf?: string;
}

export interface Corpus {
  sms: RawSms[];
  labels: Record<string, Label>;
  /** expected ledger: latest stated balance / limit per account key */
  ledger: Record<string, { balancePaise: number | null; availableLimitPaise: number | null }>;
}

export interface Options {
  seed: number;
  count: number;
  /** end of the 12-month window, epoch ms */
  ref: number;
  groups: Group[];
  idPrefix?: string;
}

const DAY = 86_400_000;
const L = (n: number) => n * 100; // rupees -> paise

function accounts(): Account[] {
  const a = (key: string | null, issuer: string, kind: Account['kind'], shown: string, headers: string[], group: Group, style: string, bal: number, limit?: number): Account =>
    ({ key, issuer, kind, shown, headers, group, style, bal: L(bal), limit: limit ? L(limit) : undefined, debitCard: key?.includes(':debit_card:') });
  return [
    a('hdfc:bank:4821', 'hdfc', 'bank', '4821', ['HDFCBK'], 'A', 'hdfc', 85_000),
    a('hdfc:credit_card:7788', 'hdfc', 'credit_card', '7788', ['HDFCBK'], 'A', 'hdfccc', 2_00_000, 2_00_000),
    a('hdfc:debit_card:5678', 'hdfc', 'bank', '5678', ['HDFCBK'], 'A', 'hdfcdebit', 0),
    a('sbi:bank:3345', 'sbi', 'bank', '3345', ['SBIUPI', 'SBIINB', 'ATMSBI', 'CBSSBI'], 'A', 'sbi', 42_000),
    a('icici:bank:902', 'icici', 'bank', '902', ['ICICIT', 'ICICIB'], 'A', 'icici', 61_000),
    a('icici:credit_card:4006', 'icici', 'credit_card', '4006', ['ICICIB'], 'A', 'icicicc', 1_50_000, 1_50_000),
    a('axis:bank:6612', 'axis', 'bank', '6612', ['AXISBK'], 'A', 'axis', 38_000),
    a('axis:credit_card:9043', 'axis', 'credit_card', '9043', ['AXISBK'], 'A', 'axiscc', 90_000, 90_000),
    a('kotak:bank:5521', 'kotak', 'bank', '5521', ['KOTAKB'], 'A', 'kotak', 27_000),
    a('sbicard:credit_card:5566', 'sbicard', 'credit_card', '5566', ['SBICRD', 'SBIPRM'], 'A', 'sbicard', 1_20_000, 1_20_000),
    a('amex:credit_card:1005', 'amex', 'credit_card', '41005', ['AMEXIN'], 'A', 'amex', 2_50_000, 2_50_000),
    a('paytm:wallet:', 'paytm', 'wallet', '', ['iPaytm', 'PAYTMB'], 'A', 'paytm', 800),
    a('amazonpay:wallet:', 'amazonpay', 'wallet', '', ['AMZPAY'], 'A', 'amazonpay', 1_200),
    a('cosmos:bank:7314', 'cosmos', 'bank', '7314', ['COSMOS'], 'A', 'cosmos', 9_000),
    a('pnb:bank:7781', 'pnb', 'bank', '7781', ['PNBSMS'], 'B', 'pnb', 33_000),
    a('bob:bank:4432', 'bob', 'bank', '4432', ['BOBTXN', 'BOBSMS'], 'B', 'bob', 29_000),
    a('canara:bank:123', 'canara', 'bank', '123', ['CANBNK'], 'B', 'canara', 18_000),
    a('union:bank:9921', 'union', 'bank', '9921', ['UNIONB'], 'B', 'union', 21_000),
    a('idfc:bank:8890', 'idfc', 'bank', '8890', ['IDFCFB'], 'B', 'idfc', 54_000),
    a('indusind:bank:2211', 'indusind', 'bank', '2211', ['INDUSB'], 'B', 'indusind', 36_000),
    a('indusind:credit_card:1107', 'indusind', 'credit_card', '1107', ['INDUSB'], 'B', 'induscc', 1_00_000, 1_00_000),
    a('yes:bank:2290', 'yes', 'bank', '2290', ['YESBNK'], 'B', 'yes', 14_000),
    a('rbl:credit_card:4410', 'rbl', 'credit_card', '4410', ['RBLBNK'], 'B', 'rblcc', 60_000, 60_000),
    a('federal:bank:0912', 'federal', 'bank', '0912', ['FEDBNK'], 'B', 'federal', 75_000),
    a('idbi:bank:5543', 'idbi', 'bank', '5543', ['IDBIBK'], 'B', 'idbi', 23_000),
    a('au:bank:3021', 'au', 'bank', '3021', ['AUBANK'], 'B', 'au', 19_000),
    a('mobikwik:wallet:', 'mobikwik', 'wallet', '', ['MOBIKW'], 'B', 'mobikwik', 500),
    a('sbi:debit_card:6634', 'sbi', 'bank', '6634', ['SBIINB'], 'B', 'sbidebit', 0),
    a('sbi:bank:6634', 'sbi', 'bank', '6634', ['SBIINB', 'CBSSBI'], 'B', 'sbib', 16_000),
    a('saraswat:bank:1290', 'saraswat', 'bank', '1290', ['SARSWT'], 'B', 'saraswat', 11_000),
  ];
}

const BANK_NAME: Record<string, string> = { hdfc: 'HDFC Bank', sbi: 'SBI', icici: 'ICICI Bank', axis: 'Axis Bank', kotak: 'Kotak Bank' };

const EVENT_MIX: ReadonlyArray<readonly [EventKind, number]> = [
  ['spend', 52], ['p2p_out', 12], ['p2p_in', 7], ['refund', 3], ['atm', 5], ['autopay', 3], ['emi', 2], ['interest', 1],
  ['own_transfer', 1], ['wallet_topup', 2], ['cashback', 1], ['salary', 0],
];

const SPEND_CATS: ReadonlyArray<readonly [string, number]> = [
  ['food', 20], ['groceries', 16], ['shopping', 12], ['travel', 14], ['fuel', 7], ['entertainment', 6], ['bills', 6],
  ['recharge', 4], ['health', 6], ['education', 2], ['rent', 1], ['investment', 3], ['insurance', 1],
];

function amountStrings(paise: number): string[] {
  const styles: AmtStyle[] = ['Rs.', 'Rs ', 'INR ', '₹', 'Rs', 'Rs:', 'INR', 'Rs0'];
  return styles.map((s) => fmtAmt(paise, s));
}
function statesAmount(body: string, paise: number, excludeAmt: number): boolean {
  if (paise === excludeAmt) return amountStrings(paise).some((s) => body.split(s).length > 2);
  return amountStrings(paise).some((s) => new RegExp(`${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d,])`).test(body));
}

export function generate(opts: Options): Corpus {
  const r = new R(mulberry32(opts.seed));
  const start = opts.ref - 365 * DAY;
  const accs = accounts().filter((a) => opts.groups.includes(a.group));
  const sms: RawSms[] = [];
  const labels: Record<string, Label> = {};
  const ledger: Corpus['ledger'] = {};
  let seq = 0;
  const id = () => `${opts.idPrefix ?? 's'}${String(++seq).padStart(5, '0')}`;
  const push = (at: number, address: string, body: string, label: Label): string => {
    const i = id();
    sms.push({ id: i, address, body, date: Math.round(at) });
    labels[i] = label;
    return i;
  };
  const addr = (a: Account) => hdr(r, r.pick(a.headers), r.chance(0.3) ? r.pick(['S', 'T']) : '');

  // ---- plan the timeline: money events, then everything else
  const nMoney = Math.round(opts.count * 0.5);
  const nOther = opts.count - nMoney;
  type Plan = { at: number; make: () => void };
  const plans: Plan[] = [];
  const randAt = () => start + r.f() * (opts.ref - start - DAY) + 0;
  const bankAccs = accs.filter((a) => a.kind === 'bank' && a.key && !a.debitCard);
  const cards = accs.filter((a) => a.kind === 'credit_card');
  const wallets = accs.filter((a) => a.kind === 'wallet');
  const debitOnly = accs.filter((a) => a.debitCard);

  const money: Array<{ at: number; kind: EventKind; acct: Account; other?: Account; merchant?: Merchant }> = [];
  // salaries: monthly into the first bank of each group
  for (const g of opts.groups) {
    const salAcc = bankAccs.find((a) => a.group === g && (a.style === 'hdfc' || a.style === 'idbi' || a.style === 'federal' || a.style === 'axis'));
    if (!salAcc) continue;
    for (let mth = 0; mth < 12; mth++) money.push({ at: start + mth * 30.4 * DAY + r.int(0, 2) * DAY + 10 * 3_600_000 + r.int(0, 7200) * 1000, kind: 'salary', acct: salAcc });
  }
  // card statements + payments each month
  const statements: Array<{ at: number; card: Account }> = [];
  for (const c of cards) {
    const day = r.int(3, 24);
    for (let mth = 0; mth < 12; mth++) {
      const at = start + mth * 30.4 * DAY + day * DAY + 9 * 3_600_000;
      statements.push({ at, card: c });
      const payer = r.pick(bankAccs.filter((b) => b.group === c.group && ['hdfc', 'icici', 'sbi', 'axis', 'pnb', 'idfc', 'federal'].includes(b.style)));
      if (payer) money.push({ at: at + r.int(5, 18) * DAY + r.int(0, 36000) * 1000, kind: 'card_payment_bank', acct: payer, other: c });
    }
  }
  while (money.length < nMoney) {
    const kind = r.weighted(EVENT_MIX);
    let acct: Account;
    if (kind === 'spend') {
      const pool = r.chance(0.08) && debitOnly.length ? debitOnly : r.chance(0.35) ? cards : r.chance(0.12) ? wallets : bankAccs;
      if (!pool.length) continue;
      acct = r.pick(pool);
    } else if (kind === 'wallet_topup' || kind === 'cashback') {
      if (!wallets.length) continue;
      acct = r.pick(wallets);
    } else if (kind === 'refund') {
      acct = r.pick(r.chance(0.3) ? cards : bankAccs);
    } else {
      acct = r.pick(bankAccs);
    }
    money.push({ at: randAt(), kind, acct });
  }

  // ---- simulate balances in time order
  money.sort((a, b) => a.at - b.at);
  statements.sort((a, b) => a.at - b.at);
  const outstanding = new Map<Account, number>();
  let si = 0;
  const flushStatements = (upto: number) => {
    while (si < statements.length && statements[si].at <= upto) {
      const { at, card } = statements[si++];
      const due = outstanding.get(card) ?? 0;
      if (due > 0) plans.push({ at, make: () => cardBill(card, at, due) });
    }
  };
  const cardBill = (card: Account, at: number, due: number) => {
    const dueAt = istMidnight(at) + 20 * DAY;
    const minDue = Math.max(L(200), Math.round(due * 0.05 / 100) * 100);
    const name = ({ hdfc: 'HDFC Bank Credit Card', icici: 'ICICI Bank Credit Card', axis: 'Axis Bank Credit Card', sbicard: 'SBI Card', amex: 'American Express Card', indusind: 'IndusInd Bank Credit Card', rbl: 'RBL Bank Credit Card' } as Record<string, string>)[card.issuer];
    const body = card.group === 'A'
      ? `${name} XX${card.shown.slice(-4)} statement: Total Amt Due ${fmtAmt(due, 'Rs ')}, Min Amt Due ${fmtAmt(minDue, 'Rs ')}, payment due by ${fmtDate(dueAt, 'dd-mm-yyyy')}.`
      : `Statement for your ${name} ending ${card.shown.slice(-4)} is generated. Minimum amount due ${fmtAmt(minDue, 'Rs.')}, total amount due ${fmtAmt(due, 'Rs.')}. Pay by ${fmtDate(dueAt, 'dd Mon yyyy')}.`;
    push(at, addr(card), body, { type: 'reminder', bucket: 'important', group: card.group, template: `rem.cardbill.${card.group}`, reminder: { kind: 'card_bill', dueAt, amountPaise: due, accountKey: card.key } });
  };

  const bal = new Map<Account, number>(accs.map((a) => [a, a.bal]));
  for (const mv of money) {
    flushStatements(mv.at);
    const { kind, acct } = mv;
    let merchant: Merchant | undefined;
    let cpName = '', cpVpa = '', cat = 'other';
    let amt = 0;
    let dir: 'debit' | 'credit' = 'debit';
    let isTransfer = false;
    switch (kind) {
      case 'spend': {
        const cats = acct.kind === 'wallet' ? ['food', 'groceries', 'recharge', 'travel', 'entertainment'] : acct.kind === 'credit_card' ? ['food', 'groceries', 'shopping', 'travel', 'fuel', 'entertainment', 'health', 'bills'] : null;
        const c = r.weighted(SPEND_CATS.filter(([x]) => !cats || cats.includes(x)));
        merchant = r.pick(byCat(c));
        amt = r.amount(merchant.lo, merchant.hi);
        cpName = merchant.name; cpVpa = merchant.vpa; cat = merchant.cat;
        break;
      }
      case 'autopay': {
        merchant = r.pick(MERCHANTS.filter((m) => ['NETFLIX', 'SPOTIFY', 'JIOHOTSTAR', 'ACT FIBERNET', 'CULTFIT'].includes(m.name)));
        amt = r.amount(merchant.lo, Math.min(merchant.hi, 1500), 'whole') - 100;
        cpName = merchant.name; cpVpa = merchant.vpa; cat = merchant.cat;
        break;
      }
      case 'p2p_out': case 'p2p_in': {
        const p = person(() => r.f());
        cpName = p.name; cpVpa = p.vpa; cat = 'person';
        amt = r.amount(50, 15000, r.chance(0.6) ? 'ten' : 'any');
        dir = kind === 'p2p_in' ? 'credit' : 'debit';
        break;
      }
      case 'salary': cpName = r.pick(EMPLOYERS); amt = L(r.pick([62_000, 78_500, 85_000, 91_250])); dir = 'credit'; cat = 'salary'; break;
      case 'refund': merchant = r.pick(byCat('shopping')); cpName = merchant.name; cpVpa = merchant.vpa; amt = r.amount(199, 4000); dir = 'credit'; cat = 'refund'; break;
      case 'cashback': cpName = r.pick(['electricity bill', 'recharge', 'Swiggy order', 'DTH recharge']); amt = L(r.int(5, 100)); dir = 'credit'; cat = 'refund'; break;
      case 'atm': amt = L(r.pick([500, 1000, 2000, 2500, 3000, 5000, 10000])); cat = 'cash_withdrawal'; break;
      case 'emi': cpName = r.pick(LENDERS); amt = L(r.pick([2_499, 4_999, 7_430, 12_430])); cat = 'emi'; break;
      case 'interest': amt = r.amount(40, 900); dir = 'credit'; cat = 'other'; break;
      case 'own_transfer': amt = L(r.pick([5_000, 10_000, 20_000])); cat = 'transfer'; isTransfer = true; break;
      case 'wallet_topup': amt = L(r.pick([200, 500, 1000, 2000])); dir = 'credit'; cat = 'transfer'; isTransfer = true; break;
      case 'card_payment_bank': {
        const due = outstanding.get(mv.other!) ?? 0;
        amt = due > 0 ? due : L(r.int(1000, 5000));
        cat = 'transfer'; isTransfer = true;
        break;
      }
      default: break;
    }
    if (amt <= 0) continue;
    // apply
    const before = bal.get(acct) ?? 0;
    let after = before;
    if (acct.kind === 'credit_card') after = dir === 'debit' ? before - amt : Math.min(acct.limit!, before + amt);
    else after = dir === 'debit' ? before - amt : before + amt;
    // an unseen top-up keeps the simulated balance positive (the alerts never show a negative balance)
    while (acct.kind !== 'credit_card' && !acct.debitCard && after < 0) after += L(25_000);
    if (acct.kind === 'credit_card' && after < 0) continue;
    bal.set(acct, after);
    if (acct.kind === 'credit_card') outstanding.set(acct, acct.limit! - after);
    const ev: Ev = { kind, dir, amt, at: mv.at, acct, ref: r.digits(12, '56'), bal: after, cpName, cpVpa, other: mv.other };
    const otherCard = mv.other;
    const style = STYLES[acct.style];
    const body = style(ev, r);
    if (!body) {
      bal.set(acct, before); // this issuer does not send that kind of alert: undo
      if (acct.kind === 'credit_card') outstanding.set(acct, acct.limit! - before);
      continue;
    }
    if (kind === 'card_payment_bank' && otherCard) {
      // the card side, a few hours later
      const cb = bal.get(otherCard) ?? 0;
      const cAfter = Math.min(otherCard.limit!, cb + amt);
      const cardEv: Ev = { ...ev, kind: 'card_payment_card', dir: 'credit', acct: otherCard, bal: cAfter, at: mv.at + r.int(1, 30) * 3_600_000 };
      const cBody = STYLES[otherCard.style](cardEv, r);
      if (cBody) {
        bal.set(otherCard, cAfter);
        outstanding.set(otherCard, otherCard.limit! - cAfter);
        const at2 = cardEv.at;
        const lim = statesAmount(cBody, cAfter, amt) ? cAfter : null;
        plans.push({ at: at2, make: () => {
          push(at2, addr(otherCard), cBody, { type: 'transaction', bucket: 'important', group: otherCard.group, template: `txn.${otherCard.style}.card_payment_card`, txn: { direction: 'credit', amountPaise: amt, accountKey: otherCard.key, categoryId: 'transfer', isTransfer: true, balancePaise: null, availableLimitPaise: lim, categoryInferable: true } });
        } });
      }
    }
    const needsName = ['spend', 'p2p_out', 'p2p_in', 'refund', 'autopay'].includes(kind);
    const lower = body.toLowerCase();
    const categoryInferable = !needsName || lower.includes(cpName.toLowerCase()) || (!!cpVpa && lower.includes(cpVpa.toLowerCase()));
    const statesBal = acct.kind !== 'credit_card' && statesAmount(body, after, amt);
    const statesLim = acct.kind === 'credit_card' && statesAmount(body, after, amt);
    const label: Label = {
      type: 'transaction', bucket: 'important', group: acct.group, template: `txn.${acct.style}.${kind}`,
      txn: { direction: dir, amountPaise: amt, accountKey: acct.key, categoryId: cat, isTransfer, balancePaise: statesBal ? after : null, availableLimitPaise: statesLim ? after : null, categoryInferable },
    };
    const at = mv.at;
    const copy = acct.group === 'A' && acct.kind === 'bank' && !acct.debitCard && acct.key && BANK_NAME[acct.issuer] && (kind === 'spend' || kind === 'p2p_out') && r.chance(0.08);
    plans.push({ at, make: () => {
      const orig = push(at, addr(acct), body, label);
      if (copy) {
        push(at + r.int(2, 40) * 1000, hdr(r, 'PHONPE'), phonepeCopy(ev, BANK_NAME[acct.issuer]), {
          type: 'transaction', bucket: 'important', group: 'A', template: 'txn.phonepe.copy', duplicateOf: orig,
          txn: { ...label.txn!, balancePaise: null, availableLimitPaise: null },
        });
      }
    } });
    // upcoming autopay notice a day before
    if (kind === 'autopay' && acct.key && r.chance(0.6)) {
      const nAt = at - DAY - r.int(0, 20000) * 1000;
      const dueAt = istMidnight(at);
      const nb = acct.group === 'A'
        ? `Your UPI AutoPay mandate for ${merchant!.name} of ${fmtAmt(amt, 'Rs ')} will be debited on ${fmtDate(dueAt, 'dd-Mon-yy')} from A/c XX${acct.shown}. ${BANK_NAME[acct.issuer] ?? ''}`.trim()
        : `AutoPay Alert: ${fmtAmt(amt, 'INR ')} will be debited from your A/c XX${acct.shown} on ${fmtDate(dueAt, 'dd/mm/yyyy')} towards ${merchant!.name} mandate.`;
      plans.push({ at: nAt, make: () => push(nAt, addr(acct), nb, { type: 'reminder', bucket: 'important', group: acct.group, template: `rem.mandate.${acct.group}`, reminder: { kind: 'mandate', dueAt, amountPaise: amt, accountKey: acct.key } }) });
    }
    if (kind === 'emi' && r.chance(0.6)) {
      const nAt = at - r.int(2, 5) * DAY;
      const dueAt = istMidnight(at);
      const nb = acct.group === 'A'
        ? `Your EMI of ${fmtAmt(amt, 'Rs ')} for Loan A/c XX${r.digits(4)} is due on ${fmtDate(dueAt, 'dd/mm/yyyy')}. Please maintain sufficient balance. - Bajaj Finance`
        : `Dear Customer, EMI of ${fmtAmt(amt, 'Rs.')} towards loan ${r.upper(3)}${r.digits(8)} will be presented on ${fmtDate(dueAt, 'dd Mon yyyy')}. Kindly keep funds ready. - Tata Capital`;
      const a2 = acct.group === 'A' ? hdr(r, 'BAJAJF') : hdr(r, 'TATACP');
      plans.push({ at: nAt, make: () => push(nAt, a2, nb, { type: 'reminder', bucket: 'important', group: acct.group, template: `rem.emi.${acct.group}`, reminder: { kind: 'emi', dueAt, amountPaise: amt, accountKey: null } }) });
    }
  }
  flushStatements(opts.ref);

  // balance enquiries (no transaction, but a stated balance)
  const balanceAsks: Array<{ at: number; acct: Account }> = [];
  for (const acct of bankAccs) {
    if (!['sbi', 'kotak', 'canara', 'pnb'].includes(acct.style)) continue;
    for (let k = 0; k < 3; k++) {
      const at = randAt();
      balanceAsks.push({ at, acct });
    }
  }

  // other families
  const fam = (g: Group): Array<readonly [Family[], number]> => [
    [OTP[g], 20], [PROMO[g], 24], [SPAM[g], 8], [PERSONAL[g], 14], [DELIVERY[g], 11], [REMIND[g], 11], [SERVICE[g], 10], [UNKNOWN[g], 2],
  ];
  for (let k = 0; k < nOther; k++) {
    const g = r.pick(opts.groups);
    const families = r.weighted(fam(g));
    const f = r.pick(families);
    const at = randAt();
    const m = f(r, at);
    plans.push({ at, make: () => push(at, m.address, m.body, { ...m.label, bucket: m.label.type === 'promotional' || m.label.type === 'spam' ? 'promotional' : 'important', group: g, template: m.template } as Label) });
  }

  plans.sort((a, b) => a.at - b.at);
  for (const p of plans) p.make();

  // balance enquiries need the running balance at their time: replay labelled balances
  if (balanceAsks.length) {
    const stated = new Map<string, Array<{ at: number; bal: number }>>();
    for (const s of sms) {
      const lb = labels[s.id];
      if (lb.txn?.accountKey && lb.txn.balancePaise !== null && !lb.duplicateOf) {
        const xs = stated.get(lb.txn.accountKey) ?? [];
        xs.push({ at: s.date, bal: lb.txn.balancePaise });
        stated.set(lb.txn.accountKey, xs);
      }
    }
    for (const { at, acct } of balanceAsks) {
      const xs = (stated.get(acct.key!) ?? []).filter((x) => x.at <= at);
      const b = xs.length ? xs[xs.length - 1].bal : acct.bal;
      const body = ({
        sbi: `Avl Bal in your A/c XX${acct.shown} is ${fmtAmt(b, 'Rs ')} as on ${fmtDate(at, 'dd-Mon-yy')} -SBI`,
        kotak: `Your Kotak Bank a/c X${acct.shown} balance as on ${fmtDate(at, 'dd/mm/yy')} is ${fmtAmt(b, 'Rs.')}`,
        canara: `Dear Customer, the available balance in your Canara Bank a/c XXX${acct.shown} is ${fmtAmt(b, 'INR ')} as on ${fmtDate(at, 'dd/mm/yyyy')}`,
        pnb: `Bal in A/c XX${acct.shown} as on ${fmtDate(at, 'dd-mm-yyyy')} is ${fmtAmt(b, 'INR ')} -PNB`,
      } as Record<string, string>)[acct.style];
      push(at, addr(acct), body, { type: 'service', bucket: 'important', group: acct.group, template: `svc.balance.${acct.style}`, balance: { accountKey: acct.key!, balancePaise: b } });
    }
  }
  sms.sort((a, b) => a.date - b.date);
  // expected ledger: the newest message that states a balance / limit, duplicates excluded
  for (const s of sms) {
    const lb = labels[s.id];
    if (lb.balance) ledger[lb.balance.accountKey] = { balancePaise: lb.balance.balancePaise, availableLimitPaise: ledger[lb.balance.accountKey]?.availableLimitPaise ?? null };
    const t = lb.txn;
    if (t?.accountKey && !lb.duplicateOf) {
      const cur = ledger[t.accountKey] ?? { balancePaise: null, availableLimitPaise: null };
      ledger[t.accountKey] = {
        balancePaise: t.balancePaise ?? cur.balancePaise,
        availableLimitPaise: t.availableLimitPaise ?? cur.availableLimitPaise,
      };
    }
  }
  // every account that had a completed transaction exists, even without a stated balance
  for (const s of sms) {
    const k = labels[s.id].txn?.accountKey;
    if (k && !ledger[k]) ledger[k] = { balancePaise: null, availableLimitPaise: null };
  }
  // ids in date order
  const rename = new Map(sms.map((m, i) => [m.id, `${opts.idPrefix ?? 's'}${String(i + 1).padStart(5, '0')}`]));
  const outLabels: Record<string, Label> = {};
  for (const m of sms) {
    const lb = labels[m.id];
    if (lb.duplicateOf) lb.duplicateOf = rename.get(lb.duplicateOf);
    m.id = rename.get(m.id)!;
    outLabels[m.id] = lb;
  }
  return { sms, labels: outLabels, ledger };
}

/** Completed-transaction parsing: direction, amount, balance, reference, counterparty, flags. */
import type { Direction } from './types';
import { findAmounts, type AmountHit, toPaise, titleCase } from './text';
import { issuersInText } from './senders';

// verbs that describe money that has moved
const DEBIT_VERB_RE =
  /\b(?:debited|deducted|spent|withdrawn|withdrawal|wdl|paid|sent|transferred|trf(?:d)?|purchase(?:d)?|charged|debit(?:\s+(?:of|by|for|with)|ed)|dr(?=\.?\s+(?:from|to|a\/c|ac|acct|rs|inr|₹|\d))|txn\s+of|transaction\s+of|^txn(?=\s+(?:rs|inr|₹))|(?:a\s+)?charge\s+of|used\s+for|made\s+a\s+payment|payment\s+of|auto[- ]?debited|nach\s+debit|ach\s+debit|ecs\s+debit)\b/i;
const CREDIT_VERB_RE =
  /\b(?:credited|deposited|received|refund(?:ed)?|reversed|added|credit(?:\s+(?:of|by|for|with))|cr(?=\.?\s+(?:to|in|a\/c|ac|acct|rs|inr|₹|\d))|deposit\s+of|reversal\s+of|cashback\s+of)\b/i;

/** Not (yet) a completed transaction. */
const PENDING_RE =
  /\b(?:will\s+be\s+(?:auto[- ]?)?(?:debited|credited|charged|deducted|deposited|processed|presented|paid|reversed|refunded)|to\s+be\s+(?:debited|credited|paid)|shall\s+be|would\s+be|is\s+due|are\s+due|due\s+(?:on|by|date|for)|payable\s+(?:by|on|before)|scheduled\s+(?:for|on)|upcoming|collect\s+request|has\s+requested|requested\s+(?:money|rs|inr|₹|for)|requesting|request\s+(?:of|for)\s+(?:rs|inr|₹)|failed|declined|unsuccessful|could\s+not|couldn'?t|not\s+(?:been\s+)?(?:processed|completed|successful)|rejected|insufficient|on\s+hold|(?:is|are)\s+pending|initiated|pre-?approved|eligible|get\s+up\s*to|apply\s+now|in\s+case\s+you|if\s+you\s+(?:do\s+)?not)\b/i;
/** money came back: counts even when the text also says "failed" */
const REVERSAL_DONE_RE = /\b(?:has\s+been|have\s+been|is|was)\s+(?:reversed|refunded|credited\s+back)\b|\b(?:reversed|refunded|credited\s+back)\s+(?:to|in|into)\b/i;

const REF_RES: RegExp[] = [
  /\b(?:upi|imps|neft|rtgs)[\/:\-](?:p2[apm]|dr|cr|in|out)?[\/:\-]?(\d{9,16})\b/i,
  /\b(?:upi\s*)?(?:ref(?:erence)?\.?\s*(?:no|num|number|id)?\.?|refno|rrn|utr(?:\s*no)?\.?|upi(?:\s*txn)?\s*(?:id|no)?|txn\s*(?:id|no|ref)\.?|transaction\s*(?:id|ref(?:erence)?|no)\.?|imps\s*ref(?:\s*no)?|neft\s*ref)\s*[:.\-#]?\s*([A-Z0-9]*\d[A-Z0-9]{5,22})\b/i,
  /\b(?:neft|rtgs)[\/:\-*]([A-Z]{4}[A-Z0-9]{8,20})\b/i,
];

const STOP_CP_RE =
  /^(?:a\/c|ac\b|acct|account|acc\b|your|ur\b|yr\b|self|card|bank|beneficiary|bene\b|the\b|you\b|us\b|vpa|upi|ref|rs\b|inr\b|atm\b|net\s*banking|mobile\s*banking|linked|mobile|via|using|on\b|from\b|to\b|for\b|in\b|is\b|txn|transaction|payment|pos\b|ecom|merchant|ifsc|a\s|an\s|info|avl|bal|available|total|wallet|credit card|debit card|pay\b|your\s|\d)/i;
const UPI_SEG_SKIP_RE = /^(?:upi|imps|neft|rtgs|mmt|ach|nach|p2[apm]|dr|cr|in|out|pay|payment|collect|intent|mob|na|null|ybl|ok\w*|paytm|apl|ibl|axl|ref)$/i;

export interface CounterpartyInfo {
  name: string | null;
  vpa: string | null;
  personHint: boolean;
  merchantHint: boolean;
}

function cleanName(raw: string): string | null {
  let s = raw
    .replace(/\s+(?:on|via|ref|refno|upi|using|from|avl|bal|for|at|is|has|was|imps|neft|rtgs|dated|date|txn|info|value)\b.*$/i, '')
    .replace(/\b(?:ref(?:erence)?|rrn|utr)\b.*$/i, '')
    .replace(/[\s.,;:(\-*/]+$/g, '')
    .replace(/^[\s.,;:\-*/]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length < 2) return null;
  if (STOP_CP_RE.test(s)) return null;
  if (/^[\d\s]+$/.test(s)) return null;
  if (/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(s)) return null; // IFSC
  // a bank name on its own is not a counterparty ("to HDFC Bank a/c ..")
  const iss = issuersInText(s);
  if (iss.length && iss[0].index === 0 && s.slice(iss[0].end).replace(/\b(?:ltd|limited|a\/c|ac|account|bank)\b/gi, '').trim().length < 2) return null;
  if (s.length > 40) s = s.slice(0, 40).trim();
  return s;
}

/** Cleans a merchant / payee captured by a template. Null when nothing usable is left. */
export function cleanCounterparty(raw: string): string | null {
  let s = raw.replace(/^(?:vpa|upi)\s+/i, '').replace(/^[A-Z]{2,4}\*(?=\S)/, '').replace(/\*/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/[\s.,;:(\-*/]+$/g, '');
  if (!s) return null;
  if (s.includes('@')) return /^[a-z0-9._-]+@[a-z][a-z0-9]+$/i.test(s) ? s.toLowerCase() : null;
  const n = cleanName(s);
  return n ? display(n) : null;
}

function display(name: string): string {
  if (name.includes('@')) return name.toLowerCase();
  return /[a-z]/.test(name) ? name : titleCase(name);
}

function parseUpiPath(path: string): { name: string | null; person: boolean; merchant: boolean } {
  const segs = path.split(/[\/*:]|-(?=\S)/).map((x) => x.trim()).filter(Boolean);
  const person = segs.some((x) => /^p2[ap]$/i.test(x));
  const merchant = segs.some((x) => /^p2m$/i.test(x));
  for (const seg of segs.slice(1)) {
    if (UPI_SEG_SKIP_RE.test(seg)) continue;
    if (/\d{4,}/.test(seg) && !/@/.test(seg)) continue; // refs, IFSC-ish codes
    if (!/[a-z]{2,}/i.test(seg)) continue;
    if (/@/.test(seg)) continue;
    if (issuersInText(seg).length && seg.replace(/\b(?:bank|ltd|limited)\b/gi, '').trim().split(/\s+/).length <= 2 && /bank|^sbi$|^hdfc$|^icici$|^axis$|^kotak$/i.test(seg)) continue;
    const n = cleanName(seg);
    if (n) return { name: n, person, merchant };
  }
  return { name: null, person, merchant };
}

const VPA_RE = /\b([a-z0-9][a-z0-9._-]{1,48}@[a-z][a-z0-9]{1,20})\b(?!\.[a-z])/i;
const UPI_PATH_RE = /\b(?:UPI|IMPS|NEFT|RTGS|MMT|BIL|ACH|NACH)(?:[\/:\-*][^\/:*\n]{0,40}?){2,7}(?=\s+(?:on|ref|avl|bal|not|call|is|has|was)\b|[.;,](?:\s|$)|\s*$|\s*\()/i;

export function extractCounterparty(text: string, direction: Direction): CounterpartyInfo {
  const vpaM = VPA_RE.exec(text);
  const vpa = vpaM && !/@(?:gmail|yahoo|hotmail|outlook)$/i.test(vpaM[1]) ? vpaM[1].toLowerCase() : null;
  let personHint = !!vpa && /^\d{10}@/.test(vpa);
  if (!personHint && vpa) {
    const local = vpa.split('@')[0];
    // Personal-looking VPA (e.g. "anil.k@oksbi", "rohan@ybl") — exclude merchant QR/aggregator prefixes.
    if (/^[a-z]+(?:[._][a-z]+)*[._]?\d{0,4}$/i.test(local) && !/^(?:paytmqr|bharatpe|q\d|mab\.|yespay|pos|merchant|upiqr|gpay|bqr|razorpay|rzp|payu|cashfree|ccavenue|billdesk|pinelabs|mswipe|instamojo|stripe)/i.test(local)) {
      personHint = /\b(?:from|to|credited to|paid to|sent to|received from)\s+[a-z0-9._-]+@[a-z]/i.test(text);
    }
  }
  let merchantHint = false;
  let name: string | null = null;

  const upi = UPI_PATH_RE.exec(text);
  if (upi) {
    const r = parseUpiPath(upi[0]);
    name = r.name;
    personHint ||= r.person;
    merchantHint ||= r.merchant;
  }
  const tryRe = (re: RegExp): string | null => {
    const m = re.exec(text);
    return m ? cleanName(m[1]) : null;
  };
  const TAIL = String.raw`(?=\s+(?:on|via|ref|refno|upi|using|from|avl|bal|for|is|has|was|imps|neft|rtgs|dated|date|txn|info|value|by|with|and|thru|through)\b|\s*[.;,(]|\s*$|\s+\d{1,2}[-/.]\d|\s+-)`;
  if (!name) {
    // ICICI style "...; RAJESH KUMAR credited."
    name = direction === 'debit' ? tryRe(/[;.]\s*([A-Za-z][A-Za-z .&']{1,40}?)\s+credited\b/) : null;
    if (name) personHint ||= !/\b(?:ltd|pvt|store|services)\b/i.test(name);
  }
  if (!name && direction === 'debit') {
    const at = tryRe(new RegExp(String.raw`\bat\s+([A-Za-z0-9][A-Za-z0-9 .&'*_\-/]{1,40}?)` + TAIL, 'i'));
    if (at && !/^(?:atm|\d)/i.test(at)) {
      name = at.replace(/^[A-Z]{2,4}\*/, '').replace(/\*/g, ' ').replace(/\s+/g, ' ').trim();
      merchantHint = true;
    }
  }
  if (!name && direction === 'debit') {
    // ICICI card style: "spent using ICICI Bank Card XX4006 on 13-Dec-26 on IND*BigBasket."
    const on = tryRe(new RegExp(String.raw`\bon\s+\d{1,2}[-/ ]?[A-Za-z0-9]{2,3}[-/ ]?\d{2,4}\s+(?:on|at)\s+([A-Za-z][A-Za-z0-9 .&'*_\-/]{1,40}?)` + TAIL, 'i'));
    if (on) {
      name = on.replace(/^[A-Z]{2,4}\*/, '').replace(/\*/g, ' ').trim();
      merchantHint = true;
    }
  }
  if (!name) {
    const re =
      direction === 'debit'
        ? new RegExp(String.raw`\b(?:trf\s+to|transfer(?:red)?\s+to|paid\s+to|sent\s+to|payment\s+to|credited\s+to|to)\s*:?\s+(?:(?:mr|ms|mrs|m\/s)\.?\s+)?((?:[A-Za-z][A-Za-z0-9 .&'_\-]{1,40}?))` + TAIL, 'gi')
        : new RegExp(String.raw`\b(?:received\s+from|from|by)\s*:?\s+(?:(?:mr|ms|mrs|m\/s)\.?\s+)?((?:[A-Za-z][A-Za-z0-9 .&'_\-]{1,40}?))` + TAIL, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const n = cleanName(m[1]);
      if (n && !/@/.test(n)) {
        name = n;
        if (/\b(?:mr|ms|mrs)\.?\s+$/i.test(text.slice(m.index, m.index + m[0].length - m[1].length))) personHint = true;
        break;
      }
    }
  }
  if (!name) {
    const info = /\binfo\s*[:\-]\s*([^.\n]{2,60})/i.exec(text);
    if (info) {
      const r = /[\/\-*]/.test(info[1]) ? parseUpiPath('X/' + info[1]) : { name: cleanName(info[1]), person: false, merchant: false };
      name = r.name;
      personHint ||= r.person;
      merchantHint ||= r.merchant;
    }
  }
  if (!name) {
    name = tryRe(new RegExp(String.raw`\b(?:towards|for)\s+(?!rs\b|inr\b|upi\b|txn\b|a\/c\b|your\b|the\b|payment\b)([A-Za-z][A-Za-z0-9 .&'\-]{2,40}?)` + TAIL, 'i'));
    if (name && /^(?:txn|transaction|purchase|payment|bill|order|transfer|subscription|autopay|mandate|emi)\b/i.test(name)) name = null;
  }
  if (name && /\bself\b/i.test(name)) name = null;
  // NSDL Payments Bank / Jupiter style "debited ... for linked <vpa>": a payment to a person's UPI id
  if (vpa && /\bfor\s+linked\s+\S*@/i.test(text)) {
    personHint = true;
    if (name && name.toLowerCase().includes('@')) name = null;
  }
  // a VPA is shown only when no name was found
  if (name && vpa && name.toLowerCase().includes(vpa)) name = null;
  return { name: name ? display(name) : vpa, vpa, personHint, merchantHint };
}

export interface TxnCore {
  direction: Direction;
  amountPaise: number;
  balancePaise: number | null;
  availableLimitPaise: number | null;
  totalLimitPaise: number | null;
  reference: string | null;
  verbIndex: number;
}

/** "Total credit limit", "Sanctioned limit", "Credit limit" (not available) */
export const TOTAL_LIMIT_BEFORE_RE = /\b(?:total|sanctioned|overall)\s+(?:credit\s+)?(?:card\s+)?(?:limit|lmt)\b[^\d]{0,14}$|(?<!avl\.?\s|available\s|avail\.?\s)\bcredit\s+limit\s*(?:is|of|:)?\s*(?:rs\.?|inr|₹)?\s*:?\s*$/i;

function firstIndex(re: RegExp, text: string): number {
  const m = re.exec(text);
  return m ? m.index : -1;
}

export function isPending(text: string): boolean {
  return PENDING_RE.test(text) && !REVERSAL_DONE_RE.test(text);
}

const PAID_FROM_OWN_RE = /\bfrom\s+(?:your|ur)\s+(?:[A-Za-z]+\s+){0,2}(?:a\/c|acct|ac|account)\b/i;
const OWN_CREDITED_RE =
  /\b(?:credited|deposited|received|added|refunded|reversed)\s+(?:back\s+)?(?:to|in|into)\s+(?:your|ur)\b|\b(?:your|ur)\s+[^.;]{0,40}?(?:a\/c|acct|account|card)[^.;]{0,24}?\b(?:is|has\s+been|was)\s+credited\b/i;

/** Direction + amount of a completed money movement, or null. `text` should be footer-stripped. */
export function parseTxnCore(text: string, cardPaymentWording: boolean): TxnCore | null {
  if (isPending(text)) return null;
  const d = firstIndex(DEBIT_VERB_RE, text);
  const c = firstIndex(CREDIT_VERB_RE, text);
  if (d < 0 && c < 0) return null;
  let direction: Direction = d >= 0 && (c < 0 || d < c) ? 'debit' : 'credit';
  if (cardPaymentWording) direction = 'credit';
  // "customer XXXX has been credited ... from your a/c": the payee got it, our account paid
  else if (direction === 'credit' && PAID_FROM_OWN_RE.test(text) && !OWN_CREDITED_RE.test(text)) direction = 'debit';
  const verbIndex = direction === 'debit' ? d : c;

  const amounts = findAmounts(text);
  let amount: AmountHit | null = null;
  const plain = amounts.filter((a) => a.role === 'plain' && a.paise > 0);
  if (plain.length) {
    amount = plain.reduce((best, a) => (Math.abs(a.index - verbIndex) < Math.abs(best.index - verbIndex) ? a : best));
  }
  let amountPaise = amount?.paise ?? null;
  if (amountPaise === null) {
    // SBI style without a currency: "debited by 500.0", "credited by 1,000"
    const m = /\b(?:debited|credited|withdrawn|deposited)\s+(?:by|for|with)\s+([\d,]+(?:\.\d{1,2})?)\b/i.exec(text);
    if (m) amountPaise = toPaise(m[1]);
  }
  if (!amountPaise) return null;
  const bal = amounts.find((a) => a.role === 'balance');
  const isTotal = (a: AmountHit) => TOTAL_LIMIT_BEFORE_RE.test(text.slice(Math.max(0, a.index - 40), a.index));
  const lim = amounts.find((a) => a.role === 'limit' && !isTotal(a));
  const total = amounts.find((a) => a.role === 'limit' && isTotal(a));
  let reference: string | null = null;
  for (const re of REF_RES) {
    const m = re.exec(text);
    if (m) {
      reference = m[1].toUpperCase();
      break;
    }
  }
  return {
    direction,
    amountPaise,
    balancePaise: bal ? bal.paise : null,
    availableLimitPaise: lim ? lim.paise : null,
    totalLimitPaise: total ? total.paise : null,
    reference,
    verbIndex,
  };
}

export const ATM_RE = /\b(?:atm|cash\s+withdrawal|cash\s+wdl|atm\s+wdl|nfs\s*\/?\s*wdl|cash\s+withdrawn|withdrawn\s+at|atw|cwdr|micro\s*atm|aeps\s+withdrawal)\b/i;
export const CARD_PAYMENT_RE =
  /\b(?:payment\s+(?:of\s+)?(?:rs\.?|inr|₹)?\s*[\d,.]*\s*(?:has\s+been\s+|is\s+|was\s+)?(?:received|credited|processed|successful|posted)|thank\s+you\s+for\s+(?:your\s+|the\s+)?payment|(?:we\s+have\s+)?received\s+(?:your\s+|a\s+)?payment|received\s+towards|payment\s+of\s+(?:rs\.?|inr|₹)\s*[\d,]+(?:\.\d+)?\s+(?:for|towards|on|to)\s+[^.;]{0,60}?(?:has\s+been|is|was)\s+(?:successfully\s+)?(?:received|credited)|credited\s+to\s+your\s+(?:\w+\s+){0,3}(?:credit\s+)?card|payment\s+received)\b/i;
export const CARD_BILL_PAID_RE =
  /\b(?:credit\s*card\s*(?:bill\s*)?(?:payment|pymt|pmt)|cc\s*(?:bill\s*)?(?:payment|pymt|pmt|bill)|card\s*bill\s*payment|towards\s+(?:your\s+)?(?:\w+\s+){0,3}(?:credit\s+)?card|to\s+(?:your\s+)?(?:\w+\s+){0,3}credit\s+card|cred\s*club|\bcred\b|\bcheq\b|billdesk\s*[\/\-*]?\s*(?:cc|card)|amex\s*card\s*payment|(?:to|towards|for)\s+(?:[a-z]+\s+){0,2}bank\s+card\b|(?:to|towards|for)\s+(?:rbl|hdfc|icici|sbi|axis|kotak|indusind|idfc|hsbc|citi|bob|yes|amex)\s*(?:bank\s*)?(?:credit\s*)?card\b)\b/i;
export const OWN_TRANSFER_RE =
  /\b(?:to\s+self|self\s+(?:transfer|a\/c|account)|own\s+(?:a\/c|account|accounts)|between\s+your\s+accounts|to\s+your\s+(?:own|linked|other)\s+(?:\w+\s+){0,2}(?:a\/c|account)\b|(?:added|loaded|top\s*up|topped\s*up)\s+(?:to|in|into)\s+(?:your\s+)?(?:\w+\s+){0,2}wallet|wallet\s+(?:top\s*-?\s*up|load|recharge)|add\s+money(?:\s+to\s+wallet)?|money\s+added\s+to\s+(?:your\s+)?(?:\w+\s+)?wallet)\b/i;
export const REFUND_WORD_RE = /\b(?:refund|refunded|reversal|reversed|cashback|cash\s*back|credited\s+back|chargeback)\b/i;

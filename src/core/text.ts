/** Low-level text helpers: money, dates, footers. Pure functions, no platform imports. */

/** Indian Standard Time offset. Dates in SMS bodies are IST regardless of where the code runs. */
export const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86_400_000;

/** "1,23,456.7" -> 12345670. Returns null for junk. Exact (string based, no float maths). */
export function toPaise(num: string): number | null {
  const s = num.replace(/,/g, '').trim();
  const m = /^(\d{1,12})(?:\.(\d{0,2})\d*)?$/.exec(s);
  if (!m) return null;
  const rupees = parseInt(m[1], 10);
  const frac = (m[2] ?? '').padEnd(2, '0');
  return rupees * 100 + parseInt(frac || '0', 10);
}

export interface AmountHit {
  paise: number;
  index: number; // start of the currency marker / number
  end: number;
  /** label taken from the text just before the amount */
  role: 'balance' | 'limit' | 'due' | 'min_due' | 'plain';
}

// Currency first ("Rs.500", "INR 1,200.00", "₹ 99") or currency after ("500 Rs", "1,200.00 INR").
const AMOUNT_RE =
  /(?:\b(?:rs|inr|rupees)\.?|₹)\s*:?\s*(-?\s*\d[\d,]*(?:\.\d+)?)(?:\s*\/-)?|(?<![\dXx*#•])(\d[\d,]*(?:\.\d{1,2})?)[ \t]?(?:\/-|\brs\b\.?|\binr\b|rupees)(?![\d.]*\s*\d)/gi;

const BAL_BEFORE_RE =
  /(?:\b|avl|avbl|avail\.?|available|clear|closing|cl\.?|total|net|curr(?:ent)?\.?|updated|a\/c|acct)bal(?:ance)?\b\.?(?:\s+(?:as\s+(?:on|of)|on)\s+[\w\s/:.,-]{4,24}?)?[^\d.;]{0,24}$|\bbal(?:ance)?\.?\s+(?:in|of|for)\s+(?:your\s+|ur\s+)?(?:[a-z]+\s+){0,3}(?:a\/c|acct|account|ac)\s*(?:no\.?)?\s*[x*#]*\d{0,6}(?:\s+(?:as\s+(?:on|of)|on)\s+[\w/:.-]{4,14})?\s*(?:is|:|-)?\s*$/i;
const LIMIT_BEFORE_RE = /\b(?:limit|lmt|lim)\b\.?(?:\s+(?:is|of|now|available))?\s*[:\-]?\s*(?:is\s*)?$/i;
const MIN_DUE_BEFORE_RE = /(?:min(?:imum)?\.?\s*(?:amount\s*|amt\.?\s*)?(?:due|payable)|mad)\s*(?:is|of|:|-)?\s*[:\-]?\s*$/i;
const DUE_BEFORE_RE = /(?:total\s*(?:amount\s*|amt\.?\s*)?(?:due|payable|outstanding)|amount\s+due|amt\s+due|outstanding|bill(?:ed)?\s+(?:amount|amt)|total\s+due)\s*(?:is|of|:|-)?\s*[:\-]?\s*(?:for[^:]{0,12})?$/i;

/** All money amounts in the text, each labelled by the words in front of it. */
export function findAmounts(text: string): AmountHit[] {
  const out: AmountHit[] = [];
  AMOUNT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AMOUNT_RE.exec(text))) {
    const raw = (m[1] ?? m[2]).replace(/\s+/g, '');
    const negative = raw.startsWith('-');
    const paise = toPaise(raw.replace(/^-/, ''));
    if (paise === null) continue;
    const before = text.slice(Math.max(0, m.index - 72), m.index);
    let role: AmountHit['role'] = 'plain';
    if (MIN_DUE_BEFORE_RE.test(before)) role = 'min_due';
    else if (DUE_BEFORE_RE.test(before)) role = 'due';
    else if (LIMIT_BEFORE_RE.test(before)) role = 'limit';
    else if (BAL_BEFORE_RE.test(before)) role = 'balance';
    out.push({ paise: negative ? -paise : paise, index: m.index, end: m.index + m[0].length, role });
  }
  return out;
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
  january: 0, february: 1, march: 2, april: 3, june: 5, july: 6, august: 7, september: 8, october: 9,
  november: 10, december: 11,
};

const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

export interface DateHit {
  /** epoch ms for 00:00 IST of that day, plus time of day when one was found next to it */
  at: number;
  index: number;
  hasTime: boolean;
  hasYear: boolean;
}

const DATE_RES: Array<{ re: RegExp; parse: (m: RegExpExecArray) => [number, number, number | null] }> = [
  // 2027-01-15
  { re: /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g, parse: (m) => [+m[3], +m[2] - 1, +m[1]] },
  // 15-01-2027, 15/01/27, 15.01.2027
  { re: /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/g, parse: (m) => [+m[1], +m[2] - 1, +m[3]] },
  // 15-Jan-27, 15 Jan 2027, 15th Jan, 01Jan27, 15-Jan
  {
    re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/.,]*${MON}\\b\\.?,?[\\s\\-/.,']*(\\d{4}|\\d{2}(?!\\d|:))?`, 'gi'),
    parse: (m) => [+m[1], MONTHS[m[2].toLowerCase()], m[3] ? +m[3] : null],
  },
  { re: new RegExp(`\\b(\\d{1,2})${MON}(\\d{2,4})\\b`, 'gi'), parse: (m) => [+m[1], MONTHS[m[2].toLowerCase()], +m[3]] },
  // Jan 15, 2027 / January 15
  {
    re: new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b,?(?:\\s+(\\d{4}))?`, 'gi'),
    parse: (m) => [+m[2], MONTHS[m[1].toLowerCase()], m[3] ? +m[3] : null],
  },
];

const TIME_RE = /\b(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm|hrs|hours|a\.m\.|p\.m\.)?|\b(\d{1,2})\s*(am|pm)\b/gi;

function istMidnight(y: number, mo: number, d: number): number {
  return Date.UTC(y, mo, d) - IST_OFFSET_MS;
}

/** Year of an epoch in IST. */
export function istParts(at: number): { y: number; mo: number; d: number } {
  const t = new Date(at + IST_OFFSET_MS);
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth(), d: t.getUTCDate() };
}

/**
 * Dates written in the body, resolved against the SMS time. Dates without a year take the year that puts
 * them closest to (and preferably after) the message.
 */
export function findDates(text: string, smsAt: number): DateHit[] {
  const hits: DateHit[] = [];
  const taken: Array<[number, number]> = [];
  const ref = istParts(smsAt);
  for (const { re, parse } of DATE_RES) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const s = m.index;
      const e = s + m[0].length;
      if (taken.some(([a, b]) => s < b && e > a)) continue;
      let [d, mo, y] = parse(m);
      if (!(mo >= 0 && mo <= 11) || d < 1 || d > 31) continue;
      const hasYear = y !== null;
      if (y !== null && y < 100) y += 2000;
      if (y !== null && (y < 2000 || y > 2100)) continue;
      let at: number;
      if (y === null) {
        at = istMidnight(ref.y, mo, d);
        if (at < smsAt - 120 * DAY_MS) at = istMidnight(ref.y + 1, mo, d);
        else if (at > smsAt + 240 * DAY_MS) at = istMidnight(ref.y - 1, mo, d);
      } else {
        at = istMidnight(y, mo, d);
      }
      taken.push([s, e]);
      // a time of day right after the date ("15-Jan-27 at 10:30 AM", "Dep 06:15")
      const tail = text.slice(e, e + 24);
      TIME_RE.lastIndex = 0;
      const tm = TIME_RE.exec(tail);
      let hasTime = false;
      if (tm && tm.index <= 10) {
        let h = +(tm[1] ?? tm[4]);
        const mi = tm[2] ? +tm[2] : 0;
        const ap = (tm[3] ?? tm[5] ?? '').toLowerCase().replace(/\./g, '');
        if (ap === 'pm' && h < 12) h += 12;
        if (ap === 'am' && h === 12) h = 0;
        if (h < 24 && mi < 60) {
          at += (h * 60 + mi) * 60_000;
          hasTime = true;
        }
      }
      hits.push({ at, index: s, hasTime, hasYear });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  return hits;
}

/**
 * Removes the boilerplate that follows most bank alerts ("Not you? Call...", "SMS BLOCK to...") so keyword
 * matching does not pick up words like "EMI" from "To convert to EMI".
 */
const FOOTER_RE =
  /(?:\bnot\s+(?:you|u|done by you)\b|\bif\s+not\s+(?:done\s+by\s+)?(?:you|u)\b|\bnot\s+initiated\b|\bto\s+(?:block|report|dispute)\b|\bsms\s+block\b|\bcall\s+(?:us\s+)?(?:on|at)?\s*\d|\bfor\s+(?:dispute|queries|help)\b|\bto\s+convert\b|\bconvert\s+(?:this|to)\s+emi\b|\bnever\s+share\b|\bdo\s+not\s+share\b|\bdon'?t\s+share\b|\bT&C\b|\bbeware\b)/i;

export function stripFooter(body: string): string {
  const m = FOOTER_RE.exec(body);
  return m && m.index > 20 ? body.slice(0, m.index) : body;
}

export function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

export function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s.'&-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
}

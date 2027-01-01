/** Due notices, mandates, bookings and appointments. Never produce transactions. */
import type { ReminderKind } from './types';
import { findAmounts, findDates } from './text';

export const FLIGHT_RE =
  /\b(?:flight|boarding\s+pass|web\s+check-?in|check-?in\s+(?:is\s+)?open|departure\s+terminal|dep(?:arture)?\s*[:\-]|\b(?:6E|AI|SG|QP|IX|UK|I5)\s?-?\s?\d{2,4}\b.{0,60}\b(?:dep|departs|departure|from|to)\b|airline|airport|gate\s+no)\b/i;
export const TRAIN_RE =
  /\b(?:PNR\s*(?:no\.?|number)?\s*[:\-]?\s*\d{10}\b|trn\s*[:\-]?\s*\d{5}|train\s+(?:no\.?\s*)?\d{5}|irctc|coach\s+[A-Z]\d|berth|chart\s+(?:is\s+)?prepared|\bCLS\s*[:\-]|\bDOJ\s*[:\-])/i;
export const BUS_RE = /\b(?:bus\s+(?:ticket|booking|operator|no|departs|journey)|redbus|abhibus|boarding\s+point|bus\s+(?:will|is)|seat\s*(?:no\.?|number)s?\s*[:\-]?\s*[A-Z]?\d+.{0,40}\bbus\b|ksrtc|msrtc|tsrtc|apsrtc|volvo|sleeper)\b/i;
export const APPOINTMENT_RE =
  /\b(?:appointment|consultation|teleconsult|booked\s+with\s+dr|with\s+dr\.?\s|vaccination|slot\s+(?:is\s+)?(?:booked|confirmed)|sample\s+collection|home\s+collection|service\s+(?:is\s+)?(?:scheduled|booked)|visit\s+(?:is\s+)?(?:scheduled|confirmed)|test\s+drive\s+(?:is\s+)?(?:scheduled|booked))\b/i;
export const CARD_BILL_RE =
  /\b(?:(?:credit\s+)?card\b.{0,80}\b(?:statement|bill)\b|(?:statement|bill)\b.{0,80}\bcard\b|total\s+(?:amount\s+|amt\.?\s+)?(?:due|payable)|min(?:imum|\.)?\s+(?:amount\s+|amt\.?\s+)?(?:due|payable)|payment\s+due\s+date|\bTAD\b|\bMAD\b)/i;
export const EMI_RE = /\b(?:emi\b.{0,60}\b(?:due|will\s+be|presented|payable|scheduled|bounce|overdue|pending)|(?:loan|instal?ments?)\b.{0,60}\b(?:due|overdue|will\s+be\s+debited)|emi\s+(?:reminder|alert))/i;
export const INSURANCE_RE = /\b(?:premium\b.{0,80}\b(?:due|will\s+be|payable|renew|lapse|grace)|policy\b.{0,80}\b(?:due|renew(?:al)?|lapse|expir\w*|grace\s+period)|renew\s+(?:your\s+)?(?:\w+\s+)?(?:policy|insurance))/i;
export const MANDATE_RE =
  /\b(?:mandate|auto\s*-?\s*pay|standing\s+instruction|\bSI\b|e-?nach|auto[- ]?debit|will\s+be\s+(?:auto[- ]?)?debited|recurring\s+payment|subscription\b.{0,40}\b(?:renew|debit|charged))/i;
export const RECHARGE_RE =
  /\b(?:(?:plan|pack|validity|recharge|services?)\b.{0,60}\b(?:expir\w*|ends?\s+(?:on|today|tomorrow)|ending|will\s+end|valid\s+till|is\s+due|will\s+stop)|(?:expir\w*|ends?)\b.{0,40}\b(?:plan|pack|validity)|(?:outgoing|incoming)\s+(?:calls?|services?)\s+(?:will\s+be\s+)?(?:stopped|barred))/i;
export const UTILITY_RE =
  /\b(?:(?:electricity|power|water|gas|broadband|fibernet|internet|postpaid|landline|dth|piped\s+gas|mobile)\s+bill|bill\b.{0,60}\b(?:due|generated|payable|amount|amt|overdue)|bill\s+(?:no|number|dt|date)|consumer\s+(?:no|number|id)|\bCA\s+no|units\s+consumed|meter\s+reading|disconnection)\b/i;
const GENERIC_REMINDER_RE = /\b(?:reminder|remind|due\s+(?:on|by|date)|is\s+due|last\s+date|expir(?:es|ing|y)|renew|scheduled|booking\s+(?:is\s+)?confirmed|confirmed\s+for|pnr)\b/i;

const DUE_KW_RE =
  /(?:due\s*(?:date)?|by|on|before|expir\w*|valid\s+(?:till|upto|until)|ends?\s+on|dt|doj|date\s+of\s+journey|journey\s+date|dep(?:arture)?|departs|scheduled\s+(?:for|on)|for|at|till|from)\s*[:\-]?\s*(?:date\s*[:\-]?\s*)?$/i;

export function reminderKind(text: string, opts: { cardIssuer: boolean; telecom: boolean; insurer: boolean; travel: string | null }): ReminderKind | null {
  if (FLIGHT_RE.test(text) && (opts.travel === 'flight' || /\b(?:flight|pnr|boarding|check-?in|airport)\b/i.test(text))) return 'flight';
  if (TRAIN_RE.test(text)) return 'train';
  if (BUS_RE.test(text)) return 'bus';
  if (APPOINTMENT_RE.test(text)) return 'appointment';
  if (CARD_BILL_RE.test(text) && (opts.cardIssuer || /\bcredit\s+card\b|\bcard\s+(?:ending|no|xx|\*)/i.test(text))) return 'card_bill';
  if (EMI_RE.test(text)) return 'emi';
  if (INSURANCE_RE.test(text) || (opts.insurer && /\b(?:premium|renew|policy)\b/i.test(text) && GENERIC_REMINDER_RE.test(text))) return 'insurance';
  if (MANDATE_RE.test(text)) return 'mandate';
  if (RECHARGE_RE.test(text) && (opts.telecom || /\b(?:prepaid|recharge|jio|airtel|vi|bsnl|dth)\b/i.test(text))) return 'recharge';
  if (UTILITY_RE.test(text)) return 'utility_bill';
  if (GENERIC_REMINDER_RE.test(text)) return 'other';
  return null;
}

export function pickDueDate(text: string, smsAt: number): number | null {
  const dates = findDates(text, smsAt);
  if (!dates.length) return null;
  const keyed = dates.filter((d) => DUE_KW_RE.test(text.slice(Math.max(0, d.index - 30), d.index)));
  const future = (xs: typeof dates) => xs.filter((d) => d.at >= smsAt - 36 * 3_600_000);
  const pick = future(keyed)[0] ?? keyed[0] ?? future(dates)[0] ?? dates[dates.length - 1];
  return pick.at;
}

export function pickReminderAmount(text: string, kind: ReminderKind): number | null {
  const amts = findAmounts(text).filter((a) => a.paise > 0);
  if (!amts.length) return null;
  if (kind === 'card_bill') {
    const due = amts.find((a) => a.role === 'due');
    if (due) return due.paise;
  }
  const plain = amts.find((a) => a.role === 'plain' || a.role === 'due');
  return plain ? plain.paise : kind === 'card_bill' ? amts.find((a) => a.role === 'min_due')?.paise ?? null : null;
}

const TITLES: Record<ReminderKind, string> = {
  card_bill: 'Credit card bill',
  utility_bill: 'Bill payment',
  emi: 'EMI due',
  mandate: 'Autopay',
  insurance: 'Insurance premium',
  recharge: 'Recharge due',
  flight: 'Flight',
  train: 'Train journey',
  bus: 'Bus journey',
  appointment: 'Appointment',
  other: 'Reminder',
};

export function reminderTitle(kind: ReminderKind, text: string, who: string | null): string {
  let detail: string | null = null;
  if (kind === 'flight') {
    const m = /\b(6E|AI|SG|QP|IX|UK|I5)\s?-?\s?(\d{2,4})\b/.exec(text);
    const r = /\b([A-Z]{3})\s*(?:-|to|→|>)\s*([A-Z]{3})\b/.exec(text);
    detail = [m ? `${m[1]} ${m[2]}` : null, r ? `${r[1]}-${r[2]}` : null].filter(Boolean).join(' ') || who;
  } else if (kind === 'train') {
    const m = /\b(?:trn|train)\s*(?:no\.?)?\s*[:\-]?\s*(\d{5})\b/i.exec(text);
    const r = /\b(?:frm|from)\s*[:\-]?\s*([A-Z]{2,5})\s*(?:to|-)\s*([A-Z]{2,5})\b/.exec(text);
    detail = [m ? m[1] : null, r ? `${r[1]}-${r[2]}` : null].filter(Boolean).join(' ') || null;
  } else if (kind === 'appointment') {
    const m = /\b(Dr\.?\s+[A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?)/.exec(text);
    detail = m ? m[1] : who;
  } else {
    detail = who;
  }
  return detail ? `${TITLES[kind]}: ${detail}` : TITLES[kind];
}

/**
 * Masking for the parser report (Settings -> "Export parser report"). The owner shares the file so templates
 * for his banks can be written, so it must carry the structure of a message and nothing that identifies him:
 * every digit becomes '#', except amounts and the last 4 digits of account / card numbers, and person names
 * become NAME. Pure; no platform imports.
 */
import type { Analysis } from './types';
import { findAmounts } from './text';
import { findMentions } from './accounts';

const HONORIFIC_RE = /\b(Mr|Ms|Mrs|Miss|Shri|Smt|Dr)\.?\s+[A-Za-z][A-Za-z.]*(?:\s+(?!on\b|from\b|to\b|via\b|ref\b|upi\b|for\b|at\b)[A-Za-z][A-Za-z.]*){0,2}/g;
// UPI person-to-person paths: UPI/P2A/<ref>/<NAME>
const P2A_RE = /(\bP2[AP][\/:\-*][^\/:*\s]*[\/:\-*])([A-Za-z][A-Za-z .]{1,40}?)(?=[\/:*]|\s*$|\.\s|\s+-|\s+(?:on|ref|avl|not)\b)/gi;
const VPA_RE = /\b([a-z0-9][a-z0-9._-]{1,48})@([a-z][a-z0-9]{1,20})\b/gi;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function maskForReport(text: string, a?: Analysis | null): string {
  let s = text;
  // names first, while the text still reads naturally
  const cp = a?.txn?.counterparty;
  if (cp && a?.txn?.categoryId === 'person' && !cp.includes('@') && cp.length >= 3) {
    s = s.replace(new RegExp(`\\b${escapeRe(cp)}\\b`, 'gi'), 'NAME');
  }
  s = s.replace(HONORIFIC_RE, (_m, h: string) => `${h} NAME`);
  s = s.replace(P2A_RE, (_m, pre: string) => `${pre}NAME`);
  s = s.replace(VPA_RE, (m, local: string, handle: string) => (/[a-z]{2,}/i.test(local) && !/^(?:[a-z]+\.)?(?:payu|razorpay|paytm|bharatpe|billdesk|cashfree|pinelabs|juspay)/i.test(local) ? `NAME@${handle}` : m));

  // digits to keep: amounts, and the last 4 of account masks
  const keep = new Array<boolean>(s.length).fill(false);
  for (const h of findAmounts(s)) for (let i = h.index; i < h.end; i++) keep[i] = true;
  // format words, not data: UPI P2A / P2M / P2P
  for (const w of s.matchAll(/\bP2[AMP]\b/gi)) keep[w.index! + 1] = true;
  for (const m of findMentions(s, a?.txn?.direction ?? null, null)) {
    const digitsAt: number[] = [];
    for (let i = m.index; i < m.end; i++) if (/\d/.test(s[i])) digitsAt.push(i);
    for (const i of digitsAt.slice(-4)) keep[i] = true;
  }
  let out = '';
  for (let i = 0; i < s.length; i++) out += /\d/.test(s[i]) && !keep[i] ? '#' : s[i];
  return out;
}

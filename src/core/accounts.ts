/**
 * Finds the user's own account in a message. Ledger rules 3-5: the account is issuer + last digits + kind,
 * the issuer comes from the sender id first and the body second, payee banks never create accounts, and
 * digits are only ever taken from a masked number or a number written right after an account/card word.
 */
import type { AccountHint, AccountHintKind, AccountKind, AccountRef } from './types';
import { type Issuer, issuersInText } from './senders';

export type MentionKind = 'account' | 'card' | 'credit_card' | 'debit_card' | 'loan' | 'other';

export interface Mention {
  index: number;
  end: number;
  last: string;
  kind: MentionKind;
  score: number; // > 0 own, < 0 someone else's
  /** bank named right in front of the number ("HDFC Bank A/C *1234") */
  namedIssuer: Issuer | null;
}

// keyword + filler + number
const KEYWORD_MENTION_RE =
  /\b(a\/c|a\/c\.|ac|acct|acc|account|card|cc)(?:\s*(?:no|number|num|nos)\.?)?(?:\s*(?:ending|ends)(?:\s*(?:with|in|:))?)?(?:\s*(?:last\s*\d\s*digits?|no\.?))?\s*[:\-#(]?\s*((?:\d{0,6}[x*#•]{1,}[x*#•\s.]*)?\d{3,6}|\d{7,18})(?![\d,]*\d|\.\d)/gi;
// bare masked number: XX1234, **1234, 4315XXXXXXXX1234, X1234 (needs at least 2 mask chars when bare)
const MASKED_RE = /(?<![A-Za-z0-9])(\d{0,6}[Xx*#•]{2,}[Xx*#•\s]*\d{3,6})(?![\d,]*\d|\.\d)/g;
// single-mask short form: "Sent from x1074"
const FROM_MASK_RE = /\b(?:from|to|in)\s+[Xx*#•](\d{3,6})\b/g;
const ENDING_RE = /\bending(?:\s+(?:with|in))?\s*[:\-]?\s*(\d{3,6})\b/gi;

const OWN_BEFORE_RE = /\b(?:your|ur|yr|my|own)\b[^.;]{0,26}$/i;
const SELF_BEFORE_RE = /\b(?:to|into)\s+(?:your\s+|ur\s+)?(?:self|own|other|linked)\b[^.;]{0,16}$/i;
const LOAN_BEFORE_RE = /\b(?:loan|lan|emi)\b[^.;]{0,14}$/i;
const TO_BEFORE_RE = /\b(?:to|beneficiary|benef\.?|bene|payee|towards|favou?ring|in favou?r of|trf to|transferred to)\b[^.;]{0,24}$/i;
const FROM_BEFORE_RE = /\b(?:from|by|remitter|sender|frm)\b[^.;]{0,24}$/i;
const CREDIT_TO_RE = /\b(?:credited|deposited|received|added)\b[^.;]{0,12}\b(?:to|in|into)\b[^.;]{0,24}$/i;
const DEBIT_FROM_RE = /\b(?:debited|withdrawn|deducted|spent|paid|sent)\b[^.;]{0,12}\b(?:from|on|using|via)\b[^.;]{0,24}$/i;

export function lastDigits(num: string): string {
  const d = num.replace(/\D/g, '');
  return d.length > 4 ? d.slice(-4) : d;
}

const KIND_AFTER_RE = /^\s*(?:bank\s+)?(credit\s*card|debit\s*card|card|a\/c|acct|account)\b/i;

/**
 * Kind word (and issuer name) written after the number: "XXXX4723 RBL Bank credit card: Rs 300 debited".
 * Only what directly follows counts: an optional issuer name, an optional "bank", then the kind word.
 */
function kindAfter(text: string, end: number): { kind: MentionKind | null; issuer: Issuer | null } {
  const after = text.slice(end, end + 48);
  if (/^\s*[.;:,]/.test(after)) return { kind: null, issuer: null };
  let rest = after.replace(/^\s+/, '');
  let issuer: Issuer | null = null;
  const hits = issuersInText(rest);
  if (hits.length && hits[0].index === 0) {
    issuer = hits[0].issuer;
    rest = rest.slice(hits[0].end);
  }
  const m = KIND_AFTER_RE.exec(rest);
  if (!m) return { kind: null, issuer };
  const w = m[1].toLowerCase().replace(/\s+/g, ' ');
  const kind: MentionKind = w.startsWith('credit') ? 'credit_card' : w.startsWith('debit') ? 'debit_card' : w === 'card' ? 'card' : 'account';
  return { kind, issuer };
}

function kindFromContext(keyword: string, before: string): MentionKind {
  const k = keyword.toLowerCase();
  const near = before.slice(-24).toLowerCase();
  if (/\bloan\b|\blan\b/.test(near)) return 'loan';
  if (/\b(?:forex|prepaid|gift|travel|fastag)\s+card\s*$/.test(near + k)) return 'other';
  if (k === 'card' || k === 'cc') {
    if (/credit\s*$/.test(near) || k === 'cc') return 'credit_card';
    if (/debit\s*$/.test(near) || /\b(?:atm|debit)\b/.test(near)) return 'debit_card';
    return 'card';
  }
  if (/credit card\s*$/.test(near)) return 'credit_card';
  return 'account';
}

export function findMentions(text: string, direction: 'debit' | 'credit' | null, senderIssuer: Issuer | null): Mention[] {
  const out: Mention[] = [];
  const spans: Array<[number, number]> = [];
  const named = issuersInText(text);
  const add = (index: number, end: number, num: string, kind: MentionKind) => {
    if (spans.some(([a, b]) => index < b && end > a)) return;
    spans.push([index, end]);
    const last = lastDigits(num);
    const before = text.slice(Math.max(0, index - 48), index);
    const after = text.slice(end, end + 24);
    let score = 0;
    const after2 = kindAfter(text, end);
    // a kind word after the number refines a bare mask or a generic "card" ("XXXX4723 RBL Bank credit card")
    if (after2.kind && (kind === 'account' || (kind === 'card' && after2.kind !== 'account'))) kind = after2.kind;
    const issuerNear =
      named.find((n) => n.end <= index && index - n.end <= 22 && !/[.;]/.test(text.slice(n.end, index))) ??
      (after2.issuer ? { issuer: after2.issuer, index: end, end } : undefined);
    if (OWN_BEFORE_RE.test(before)) score += 3;
    // "to your own a/c": ours, but the destination, not the account a debit alert is about
    if (SELF_BEFORE_RE.test(before)) score -= direction === 'credit' ? 0 : 5;
    if (kind === 'loan' || LOAN_BEFORE_RE.test(before)) kind = 'loan';
    if (direction === 'debit') {
      if (DEBIT_FROM_RE.test(before)) score += 2;
      else if (TO_BEFORE_RE.test(before) && !OWN_BEFORE_RE.test(before.slice(-14))) score -= 3;
      else if (FROM_BEFORE_RE.test(before)) score += 1;
    } else if (direction === 'credit') {
      if (CREDIT_TO_RE.test(before)) score += 2;
      else if (FROM_BEFORE_RE.test(before) && !OWN_BEFORE_RE.test(before.slice(-14))) score -= 3;
      else if (TO_BEFORE_RE.test(before) && /\btowards\b[^.;]{0,20}$/i.test(before)) score += 1;
    }
    if (/^\s*(?:is\s+|has been\s+|was\s+)?(?:debited|credited|dr|cr)\b/i.test(after)) score += 2;
    if (issuerNear && senderIssuer && issuerNear.issuer.id !== senderIssuer.id && !senderIssuer.upiApp) score -= 4;
    if (issuerNear && senderIssuer && issuerNear.issuer.id === senderIssuer.id) score += 1;
    out.push({ index, end, last, kind, score, namedIssuer: issuerNear?.issuer ?? null });
  };

  KEYWORD_MENTION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = KEYWORD_MENTION_RE.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    const numStart = m.index + m[0].length - m[2].length;
    add(numStart, m.index + m[0].length, m[2], kindFromContext(m[1], before));
  }
  MASKED_RE.lastIndex = 0;
  while ((m = MASKED_RE.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    const kind: MentionKind = /\bcredit\s+card\b[^.;]{0,16}$/i.test(before)
      ? 'credit_card'
      : /\bdebit\s+card\b[^.;]{0,16}$/i.test(before)
        ? 'debit_card'
        : /\bcard\b[^.;]{0,16}$/i.test(before)
          ? 'card'
          : /\bloan\b[^.;]{0,16}$/i.test(before)
            ? 'loan'
            : 'account';
    add(m.index, m.index + m[0].length, m[1], kind);
  }
  FROM_MASK_RE.lastIndex = 0;
  while ((m = FROM_MASK_RE.exec(text))) add(m.index + m[0].length - m[1].length, m.index + m[0].length, m[1], 'account');
  ENDING_RE.lastIndex = 0;
  while ((m = ENDING_RE.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    const kind: MentionKind = /\bcredit\s+card\b/i.test(before) ? 'credit_card' : /\bdebit\s+card\b/i.test(before) ? 'debit_card' : /\bcard\b/i.test(before) ? 'card' : 'account';
    add(m.index + m[0].length - m[1].length, m.index + m[0].length, m[1], kind);
  }
  out.sort((a, b) => a.index - b.index);
  return out;
}

export function makeRef(issuer: Issuer, kind: AccountKind, last: string): AccountRef {
  return { key: `${issuer.id}:${kind}:${last}`, issuerId: issuer.id, issuerName: issuer.name, kind, last };
}

/** A recognised bank's debit card: its own 'bank'-kind account, keyed apart from the bank a/c. */
export function makeDebitCardRef(issuer: Issuer, last: string): AccountRef {
  return { key: `${issuer.id}:debit_card:${last}`, issuerId: issuer.id, issuerName: issuer.name, kind: 'bank', last, isDebitCard: true };
}

export function isDebitCardKey(key: string): boolean {
  return /(?:^|:)debit_card:/.test(key);
}

export interface ResolveInput {
  text: string;
  direction: 'debit' | 'credit' | null;
  senderIssuer: Issuer | null;
  /** alphanumeric sender that is neither a known issuer nor a known non-bank sender */
  senderUnknown: boolean;
  /** body hints that a "card" is a credit card (available limit stated, "spent") */
  creditCardHints: boolean;
}

export interface Resolved {
  account: AccountRef | null;
  /** an own mention exists but is a debit card or loan, or could not be tied to an issuer */
  unresolvedReason: string | null;
  /** issuer ('' when unknown), kind word and digits of the own mention that was considered */
  hint: AccountHint | null;
}

export function hintKindOf(kind: MentionKind): AccountHintKind {
  return kind === 'credit_card' || kind === 'debit_card' || kind === 'card' ? kind : 'account';
}

/** The hint an account key stands for ("icici:bank:902" -> icici / bank / 902). */
export function hintFromRef(ref: AccountRef): AccountHint {
  return { issuerId: ref.issuerId, kind: ref.isDebitCard ? 'debit_card' : ref.kind, last: ref.last };
}

const VPA_HANDLE_RE = /\b[a-z0-9][a-z0-9._-]{0,64}@[a-z][a-z0-9.]{1,32}\b/gi;

export function signatureIssuer(text: string): Issuer | null {
  const clean = text.includes('@') ? text.replace(VPA_HANDLE_RE, (m) => ' '.repeat(m.length)) : text;
  const tail = clean.slice(-40);
  const hits = issuersInText(tail);
  if (hits.length && /^[\s\-–,.]*(?:regards,?|team|thanks?,?|-)?[\s\-–]*$/i.test(tail.slice(0, hits[hits.length - 1].index).slice(-12)))
    return hits[hits.length - 1].issuer;
  // "... -SBI" / "- Axis Bank"
  const m = /[-–]\s*([A-Za-z ]{2,30})\.?\s*$/.exec(clean);
  if (m) {
    const h = issuersInText(m[1]);
    if (h.length) return h[0].issuer;
  }
  return null;
}

/** Trailing unknown bank signature like "-TBSB Bank" (generic, not tied to any hardcoded user bank). */
export function signatureBankIssuer(text: string): Issuer | null {
  const clean = text.includes('@') ? text.replace(VPA_HANDLE_RE, (m) => ' '.repeat(m.length)) : text;
  const m = /[-–]\s*([A-Z][A-Za-z0-9 .&]{1,24}\s+Bank)\b\.?\s*$/.exec(clean);
  if (!m) return null;
  const name = m[1].replace(/\s+/g, ' ').trim();
  const slug = name.toLowerCase().replace(/\s+bank$/, '').replace(/[^a-z0-9]+/g, '');
  if (!slug || slug.length < 2) return null;
  return { id: slug, name, kinds: ['bank'], headers: [], body: new RegExp(`\\b${slug}\\b`, 'i') };
}

/** Picks the account the alert is about, or null (needs review). Never invents one. */
export function resolveAccount(inp: ResolveInput): Resolved {
  const { text, direction, senderIssuer, senderUnknown, creditCardHints } = inp;
  const mentions = findMentions(text, direction, senderIssuer);
  // a real account number beats a debit card number in the same alert ("a/c XX3345 ... debit card XX6634")
  const rank = (x: Mention) => (x.kind === 'debit_card' ? 1 : 0);
  const own = mentions
    .filter((x) => x.score >= 0 && x.kind !== 'other')
    .sort((a, b) => rank(a) - rank(b) || b.score - a.score || a.index - b.index);

  // wallets without a number
  const walletWord = /\bwallet\b|\bamazon pay balance\b|\bpaytm balance\b|\bmobikwik balance\b|\bola money\b/i.test(text);

  for (const m of own) {
    if (m.kind === 'loan') continue;
    let issuer: Issuer | null = null;
    if (senderIssuer && !senderIssuer.upiApp) issuer = senderIssuer;
    else if (senderIssuer?.upiApp || senderUnknown) issuer = m.namedIssuer ?? (senderUnknown ? signatureIssuer(text) ?? signatureBankIssuer(text) : null);
    const hint: AccountHint = { issuerId: issuer?.id ?? '', kind: hintKindOf(m.kind), last: m.last };
    const fail = (reason: string): Resolved => ({ account: null, unresolvedReason: reason, hint });
    const ok = (account: AccountRef): Resolved => ({ account, unresolvedReason: null, hint: hintFromRef(account) });
    if (!issuer) return fail('no issuer for account');

    let kind: AccountKind | null = null;
    if (m.kind === 'debit_card') {
      if (!issuer.kinds.includes('bank')) return fail('debit card from a non-bank issuer');
      return ok(makeDebitCardRef(issuer, m.last));
    }
    if (m.kind === 'credit_card') kind = 'credit_card';
    else if (m.kind === 'card') {
      if (issuer.kinds.length === 1 && issuer.kinds[0] === 'credit_card') kind = 'credit_card';
      else if (issuer.kinds.includes('credit_card') && creditCardHints) kind = 'credit_card';
      // a bank that issues no credit cards under this name (SBI: those are "SBI Card") means a debit card
      else if (issuer.kinds.includes('bank') && !issuer.kinds.includes('credit_card') && !issuer.kinds.includes('wallet'))
        return ok(makeDebitCardRef(issuer, m.last));
      else return fail('card type unclear');
    } else {
      // a/c, account, bare masked number
      if (issuer.kinds.includes('bank')) kind = 'bank';
      else if (issuer.kinds.includes('credit_card')) kind = 'credit_card';
      else if (issuer.kinds.includes('wallet')) kind = 'wallet';
    }
    if (!kind || !issuer.kinds.includes(kind)) return fail('issuer does not offer this kind');
    return ok(makeRef(issuer, kind, m.last));
  }

  if (senderIssuer && senderIssuer.kinds.includes('wallet') && !senderIssuer.upiApp && (walletWord || senderIssuer.kinds[0] === 'wallet')) {
    if (walletWord || !mentions.length) {
      const account = makeRef(senderIssuer, 'wallet', '');
      return { account, unresolvedReason: null, hint: hintFromRef(account) };
    }
  }
  if (senderIssuer?.upiApp && walletWord) {
    const account = makeRef(senderIssuer, 'wallet', '');
    return { account, unresolvedReason: null, hint: hintFromRef(account) };
  }
  if (mentions.length) return { account: null, unresolvedReason: 'only payee accounts found', hint: null };
  // no digits at all ("credited to your SBI Credit Card"): keep issuer + kind so a later pass can attach the
  // transaction when exactly one such account exists
  const issuer = senderIssuer && !senderIssuer.upiApp ? senderIssuer : senderUnknown ? signatureIssuer(text) : null;
  if (!issuer) return { account: null, unresolvedReason: 'no account number', hint: null };
  const kind: AccountHintKind | null = /\bcredit\s*card\b/i.test(text)
    ? 'credit_card'
    : /\bdebit\s*card\b/i.test(text)
      ? 'debit_card'
      : /\bcard\b/i.test(text)
        ? 'card'
        : /\b(?:a\/c|acct|account)\b/i.test(text)
          ? 'account'
          : issuer.kinds.length === 1
            ? issuer.kinds[0]
            : null;
  return { account: null, unresolvedReason: 'no account number', hint: kind ? { issuerId: issuer.id, kind, last: '' } : null };
}

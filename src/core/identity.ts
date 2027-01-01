/**
 * Account identity after parsing (docs/V2.md "Account identity"). Pure functions, shared by src/db and the
 * evaluation tools.
 *
 * 1. Keys are `issuer:kind:last`; kind here is bank | credit_card | debit_card | wallet (the key segment).
 * 2. A short mask (3 digits, "icici:bank:417") is the same account as the one longer account of that issuer
 *    and kind whose digits end with it ("icici:bank:6417"). With no such account it is its own account; with
 *    several it is ambiguous and the transaction stays unassigned. Different digits are always different.
 * 3. Final pass for transactions without an account: a learned mapping first (match 'exact'); then, within the issuer and
 *    kind, partial digits matching exactly one account ('suffix'), or no digits and exactly one account of
 *    that issuer and kind ('only-candidate'). Anything else stays unassigned.
 */
import type { AccountHint, AccountHintKind } from './types';

export type KeyKind = 'bank' | 'credit_card' | 'debit_card' | 'wallet' | 'loan';
/** How an account was attached. A learned mapping is the owner's own choice, so it counts as 'exact'. */
export type AccountMatch = 'exact' | 'suffix' | 'only-candidate';

export interface KeyParts {
  issuerId: string;
  kind: KeyKind;
  last: string;
}

const KINDS: ReadonlySet<string> = new Set(['bank', 'credit_card', 'debit_card', 'wallet', 'loan']);

/** "hdfc:debit_card:5678" -> parts; null for cash, manual or malformed keys. */
export function parseKey(key: string): KeyParts | null {
  const m = /^([^:]+):([a-z_]+):(\d*)$/.exec(key);
  if (!m || !KINDS.has(m[2])) return null;
  return { issuerId: m[1], kind: m[2] as KeyKind, last: m[3] };
}

export function hintOfKey(key: string): AccountHint | null {
  const p = parseKey(key);
  return p ? { issuerId: p.issuerId, kind: p.kind, last: p.last } : null;
}

export interface Canonical {
  /** null: ambiguous short mask */
  key: string | null;
  match: 'exact' | 'suffix' | null;
}

/**
 * Maps every raw key to its canonical account. Keys must be from one source (no prefixes mixed).
 * Only masks shorter than 4 digits are ever merged.
 */
export function canonicalize(rawKeys: Iterable<string>): Map<string, Canonical> {
  const keys = [...new Set(rawKeys)];
  const parts = new Map<string, KeyParts>();
  for (const k of keys) {
    const p = parseKey(k);
    if (p) parts.set(k, p);
  }
  const out = new Map<string, Canonical>();
  for (const k of keys) {
    const p = parts.get(k);
    if (!p || p.last.length === 0 || p.last.length >= 4) {
      out.set(k, { key: k, match: 'exact' });
      continue;
    }
    const longer = keys.filter((o) => {
      const q = parts.get(o);
      return !!q && o !== k && q.issuerId === p.issuerId && q.kind === p.kind && q.last.length > p.last.length && q.last.endsWith(p.last);
    });
    if (longer.length === 0) out.set(k, { key: k, match: 'exact' });
    else if (longer.length === 1) out.set(k, { key: longer[0], match: 'suffix' });
    else out.set(k, { key: null, match: null });
  }
  return out;
}

/** Canonical accounts (the ones that exist as rows the user sees). */
export function canonicalKeys(map: Map<string, Canonical>): string[] {
  return [...map.entries()].filter(([raw, c]) => c.key === raw).map(([raw]) => raw);
}

function kindsFor(kind: AccountHintKind): KeyKind[] {
  switch (kind) {
    case 'card':
      return ['credit_card', 'debit_card'];
    case 'account':
      return ['bank'];
    default:
      return [kind];
  }
}

export interface LearnedRule {
  issuerId: string;
  kind: string;
  last: string;
  accountKey: string;
}

export function ruleId(h: { issuerId: string; kind: string; last: string }): string {
  return `${h.issuerId}|${h.kind}|${h.last}`;
}

export interface HintResolution {
  key: string | null;
  match: AccountMatch | null;
  reason: string | null;
  /** placed by a learned mapping */
  learned?: boolean;
}

/**
 * Final pass for one transaction without an exact account. `accounts` are canonical keys of the same source;
 * `rules` are learned mappings (keyed by ruleId).
 */
export function resolveHint(hint: AccountHint | null, accounts: readonly string[], rules: ReadonlyMap<string, string>): HintResolution {
  if (!hint || !hint.issuerId) return { key: null, match: null, reason: 'no account in the text' };
  const learned = rules.get(ruleId(hint));
  if (learned) return { key: learned, match: 'exact', reason: null, learned: true };
  const kinds = kindsFor(hint.kind);
  const same = accounts.filter((k) => {
    const p = parseKey(k);
    return !!p && p.issuerId === hint.issuerId && kinds.includes(p.kind);
  });
  if (hint.last) {
    const hits = same.filter((k) => parseKey(k)!.last.endsWith(hint.last));
    if (hits.length === 1) return { key: hits[0], match: 'suffix', reason: null };
    return { key: null, match: null, reason: hits.length ? 'several accounts match these digits' : 'no account with these digits' };
  }
  if (same.length === 1) return { key: same[0], match: 'only-candidate', reason: null };
  return { key: null, match: null, reason: same.length ? 'several accounts of this issuer and kind' : 'no account of this issuer and kind' };
}

/**
 * Full resolution of one transaction: its parsed (raw) key, else its hint.
 * `canon` is canonicalize() of the source's raw keys.
 */
export function resolveTxnAccount(
  rawKey: string | null,
  hint: AccountHint | null,
  canon: ReadonlyMap<string, Canonical>,
  accounts: readonly string[],
  rules: ReadonlyMap<string, string>,
): HintResolution {
  if (rawKey) {
    const c = canon.get(rawKey);
    if (c?.key) return { key: c.key, match: c.match, reason: null };
    if (!c) return { key: rawKey, match: 'exact', reason: null };
    // ambiguous short mask: a learned mapping may still place it
    const h = hint ?? hintOfKey(rawKey);
    const learned = h ? rules.get(ruleId(h)) : undefined;
    if (learned) return { key: learned, match: 'exact', reason: null, learned: true };
    return { key: null, match: null, reason: 'several accounts match these digits' };
  }
  return resolveHint(hint, accounts, rules);
}

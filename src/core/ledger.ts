/**
 * Ledger helpers for the app. Rules (docs/PLAN.md): accounts come only from completed transactions or stated
 * balances (never reminders, promotions or cash), duplicates count once, the shown balance is the latest one
 * the bank stated, never a running sum.
 */
import type { AccountRef, Analysis, ParsedTxn } from './types';
import { parseKey, resolveHint } from './identity';
import { ISSUER_BY_ID } from './senders';

const DUP_WINDOW_MS = 2 * 60 * 1000;

/**
 * Ledger rule 8: the same reference, or the same account + amount + direction within 2 minutes.
 * Two alerts that both carry a reference and the references differ are different transactions.
 */
export function dedupeKeyMatches(a: ParsedTxn, b: ParsedTxn): boolean {
  if (a.direction !== b.direction || a.amountPaise !== b.amountPaise) return false;
  if (a.reference && b.reference) return a.reference === b.reference;
  if (a.account && b.account && a.account.key === b.account.key) return Math.abs(a.occurredAt - b.occurredAt) <= DUP_WINDOW_MS;
  return false;
}

/** Removes duplicate alerts; when two copies match, the one tied to an account is kept. Order is preserved. */
export function dedupeTransactions<T extends ParsedTxn>(txns: T[]): T[] {
  const kept: T[] = [];
  const byRef = new Map<string, number>();
  const order = txns.map((t, i) => i).sort((i, j) => txns[i].occurredAt - txns[j].occurredAt || i - j);
  const sorted: number[] = [];
  for (const i of order) {
    const t = txns[i];
    let dup = -1;
    if (t.reference) {
      const k = byRef.get(`${t.reference}|${t.direction}|${t.amountPaise}`);
      if (k !== undefined) dup = k;
    }
    if (dup < 0) {
      for (let s = sorted.length - 1; s >= 0; s--) {
        const other = kept[sorted[s]];
        if (t.occurredAt - other.occurredAt > DUP_WINDOW_MS) break;
        if (dedupeKeyMatches(other, t)) {
          dup = sorted[s];
          break;
        }
      }
    }
    if (dup >= 0) {
      if (!kept[dup].account && t.account) kept[dup] = t;
      continue;
    }
    kept.push(t);
    sorted.push(kept.length - 1);
    if (t.reference) byRef.set(`${t.reference}|${t.direction}|${t.amountPaise}`, kept.length - 1);
  }
  const rank = new Map(txns.map((t, i) => [t, i]));
  return kept.sort((x, y) => (rank.get(x) ?? 0) - (rank.get(y) ?? 0));
}

export interface LedgerAccount {
  ref: AccountRef;
  /** latest balance stated by the issuer, or null if no message stated one */
  balancePaise: number | null;
  balanceAt: number | null;
  /** credit cards: latest stated available limit */
  availableLimitPaise: number | null;
  limitAt: number | null;
  txnCount: number;
  firstSeenAt: number;
  lastSeenAt: number;
  /** other keys merged into this account (e.g. "icici:bank:123" seen as a 3-digit mask of "icici:bank:0123") */
  aliases: string[];
}

export type LedgerInput = Analysis | { analysis: Analysis; date: number };

function unwrap(x: LedgerInput): { a: Analysis; at: number } {
  if ('analysis' in x) return { a: x.analysis, at: x.date };
  return { a: x, at: x.txn?.occurredAt ?? 0 };
}

/** AccountRef for a key ("sbicard:credit_card:5566"), or null. */
export function refOfKey(key: string): AccountRef | null {
  const p = parseKey(key);
  if (!p) return null;
  const issuerName = ISSUER_BY_ID[p.issuerId]?.name ?? p.issuerId;
  if (p.kind === 'debit_card') return { key, issuerId: p.issuerId, issuerName, kind: 'bank', last: p.last, isDebitCard: true };
  return { key, issuerId: p.issuerId, issuerName, kind: p.kind, last: p.last };
}

/**
 * Accounts with their latest stated balance. Pass `{ analysis, date }` so balance-only messages have a time;
 * a bare Analysis uses txn.occurredAt (0 for balance-only messages).
 */
export function buildAccounts(inputs: LedgerInput[]): LedgerAccount[] {
  const map = new Map<string, LedgerAccount>();
  const touch = (ref: AccountRef, at: number): LedgerAccount => {
    let acc = map.get(ref.key);
    if (!acc) {
      acc = { ref, balancePaise: null, balanceAt: null, availableLimitPaise: null, limitAt: null, txnCount: 0, firstSeenAt: at, lastSeenAt: at, aliases: [] };
      map.set(ref.key, acc);
    }
    acc.firstSeenAt = Math.min(acc.firstSeenAt, at);
    acc.lastSeenAt = Math.max(acc.lastSeenAt, at);
    return acc;
  };
  const setBal = (acc: LedgerAccount, paise: number, at: number) => {
    if (acc.balanceAt === null || at >= acc.balanceAt) {
      acc.balancePaise = paise;
      acc.balanceAt = at;
    }
  };
  const txns: Array<ParsedTxn & { __at: number }> = [];
  for (const x of inputs) {
    const { a, at } = unwrap(x);
    if (a.type === 'transaction' && a.txn) txns.push({ ...a.txn, __at: at });
    if (a.balance) setBal(touch(a.balance.account, at), a.balance.balancePaise, at);
  }
  const counted = dedupeTransactions(txns);
  const apply = (acc: LedgerAccount, t: ParsedTxn & { __at: number }) => {
    acc.txnCount++;
    if (t.balancePaise !== null) setBal(acc, t.balancePaise, t.__at);
    if (t.availableLimitPaise !== null && (acc.limitAt === null || t.__at >= acc.limitAt)) {
      acc.availableLimitPaise = t.availableLimitPaise;
      acc.limitAt = t.__at;
    }
  };
  for (const t of counted) if (t.account) apply(touch(t.account, t.__at), t);
  // merge short masks into the one longer number they are a suffix of
  const all = [...map.values()];
  for (const short of all) {
    const { issuerId, kind, last } = short.ref;
    if (last.length >= 4 || !last) continue;
    const debit = !!short.ref.isDebitCard;
    const targets = all.filter((o) => o !== short && o.ref.issuerId === issuerId && o.ref.kind === kind && !!o.ref.isDebitCard === debit && o.ref.last.length > last.length && o.ref.last.endsWith(last));
    if (targets.length > 1) {
      // ambiguous: the short mask could be either account, so it is neither (its transactions stay unassigned)
      map.delete(short.ref.key);
      continue;
    }
    if (targets.length !== 1) continue;
    const t = targets[0];
    t.txnCount += short.txnCount;
    t.firstSeenAt = Math.min(t.firstSeenAt, short.firstSeenAt);
    t.lastSeenAt = Math.max(t.lastSeenAt, short.lastSeenAt);
    if (short.balanceAt !== null) setBal(t, short.balancePaise as number, short.balanceAt);
    if (short.limitAt !== null && (t.limitAt === null || short.limitAt >= t.limitAt)) {
      t.availableLimitPaise = short.availableLimitPaise;
      t.limitAt = short.limitAt;
    }
    t.aliases.push(short.ref.key, ...short.aliases);
    map.delete(short.ref.key);
  }
  // final pass: a transaction without an account joins the one account its issuer / kind / digits allow
  const keys = [...map.keys()];
  for (const t of counted) {
    if (t.account || !t.accountHint) continue;
    const r = resolveHint(t.accountHint, keys, new Map());
    const acc = r.key ? map.get(r.key) : undefined;
    if (acc) apply(acc, t);
  }
  return [...map.values()].sort((x, y) => x.ref.issuerName.localeCompare(y.ref.issuerName) || x.ref.kind.localeCompare(y.ref.kind) || x.ref.last.localeCompare(y.ref.last));
}

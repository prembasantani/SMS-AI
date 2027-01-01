/**
 * Pure money and aggregation logic (no database, React Native or Expo imports).
 * All amounts are integer paise (Ledger rule 9).
 */
import type { Direction, ReminderKind } from '../core/types';

export interface LedgerTxn {
  id: string;
  source: 'device' | 'demo' | 'manual';
  direction: Direction;
  amountPaise: number;
  categoryId: string;
  isTransfer: boolean;
  excluded: boolean;
  duplicateOf: string | null;
  accountKey: string | null;
  occurredAt: number;
  counterparty: string | null;
}

/** Categories that move money between the user's own pockets rather than spending it. */
export const TRANSFER_CATEGORY = 'transfer';
export const CASH_WITHDRAWAL_CATEGORY = 'cash_withdrawal';
export const CASH_ACCOUNT_KEY = 'cash';

/** A transaction counts once (rule 8), only if the user has not excluded it. */
export function counts(t: LedgerTxn): boolean {
  return !t.excluded && t.duplicateOf == null;
}

/**
 * Spend: debits that are not transfers (rule 7). ATM withdrawals (rule 2) move bank money into cash;
 * they are reported separately and not counted as spend, because the cash is spent later through
 * manual cash entries (rule 1). Counting both would double count.
 */
export function isSpend(t: LedgerTxn): boolean {
  return (
    counts(t) &&
    t.direction === 'debit' &&
    !t.isTransfer &&
    t.categoryId !== TRANSFER_CATEGORY &&
    t.categoryId !== CASH_WITHDRAWAL_CATEGORY
  );
}

export function isIncome(t: LedgerTxn): boolean {
  return counts(t) && t.direction === 'credit' && !t.isTransfer && t.categoryId !== TRANSFER_CATEGORY;
}

export function isCashWithdrawal(t: LedgerTxn): boolean {
  return counts(t) && t.direction === 'debit' && t.categoryId === CASH_WITHDRAWAL_CATEGORY;
}

export interface MonthRange {
  key: string; // "2025-01"
  start: number; // inclusive, local time
  end: number; // exclusive
}

export function monthRange(ts: number, offset = 0): MonthRange {
  const d = new Date(ts);
  const start = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`;
  return { key, start: start.getTime(), end: end.getTime() };
}

export interface CategoryTotal {
  categoryId: string;
  paise: number;
  count: number;
}

export interface Summary {
  spentPaise: number;
  incomePaise: number;
  cashWithdrawnPaise: number;
  byCategory: CategoryTotal[]; // spend only, largest first
}

export function summarize(txns: LedgerTxn[], range?: { start: number; end: number }): Summary {
  let spent = 0;
  let income = 0;
  let cash = 0;
  const cats = new Map<string, CategoryTotal>();
  for (const t of txns) {
    if (range && (t.occurredAt < range.start || t.occurredAt >= range.end)) continue;
    if (isSpend(t)) {
      spent += t.amountPaise;
      const c = cats.get(t.categoryId) ?? { categoryId: t.categoryId, paise: 0, count: 0 };
      c.paise += t.amountPaise;
      c.count += 1;
      cats.set(t.categoryId, c);
    } else if (isIncome(t)) {
      income += t.amountPaise;
    } else if (isCashWithdrawal(t)) {
      cash += t.amountPaise;
    }
  }
  const byCategory = [...cats.values()].sort((a, b) => b.paise - a.paise || a.categoryId.localeCompare(b.categoryId));
  return { spentPaise: spent, incomePaise: income, cashWithdrawnPaise: cash, byCategory };
}

/** Sum of spend per account in a range (for card "spent this month" lines). */
export function spendByAccount(txns: LedgerTxn[], range: { start: number; end: number }): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of txns) {
    if (!t.accountKey || t.occurredAt < range.start || t.occurredAt >= range.end || !isSpend(t)) continue;
    out.set(t.accountKey, (out.get(t.accountKey) ?? 0) + t.amountPaise);
  }
  return out;
}

// ---------- Budgets ----------

export const OVERALL_BUDGET = 'overall';

export interface Budget {
  id: string; // OVERALL_BUDGET or a category id
  limitPaise: number;
}

export type AlertLevel = 80 | 100;

export interface BudgetProgress {
  id: string;
  limitPaise: number;
  spentPaise: number;
  ratio: number; // spent / limit, may exceed 1
  level: 0 | AlertLevel;
}

export function budgetLevel(spent: number, limit: number): 0 | AlertLevel {
  if (limit <= 0) return 0;
  // integer maths: spent / limit >= 0.8  <=>  spent * 5 >= limit * 4
  if (spent >= limit) return 100;
  if (spent * 5 >= limit * 4) return 80;
  return 0;
}

export function budgetProgress(budgets: Budget[], summary: Summary): BudgetProgress[] {
  const byCat = new Map(summary.byCategory.map((c) => [c.categoryId, c.paise]));
  return budgets.map((b) => {
    const spent = b.id === OVERALL_BUDGET ? summary.spentPaise : byCat.get(b.id) ?? 0;
    return {
      id: b.id,
      limitPaise: b.limitPaise,
      spentPaise: spent,
      ratio: b.limitPaise > 0 ? spent / b.limitPaise : 0,
      level: budgetLevel(spent, b.limitPaise),
    };
  });
}

export interface AlertToFire {
  budgetId: string;
  level: AlertLevel;
  /** levels to record as sent; crossing 100 directly also records 80 so it never fires later */
  record: AlertLevel[];
  spentPaise: number;
  limitPaise: number;
}

/**
 * Each budget alerts at most once per level per month. `sent` holds "budgetId:level" for this month.
 * If both levels are newly crossed, only the 100% alert is sent.
 */
export function alertsToFire(progress: BudgetProgress[], sent: Set<string>): AlertToFire[] {
  const out: AlertToFire[] = [];
  for (const p of progress) {
    if (p.level === 0) continue;
    const levels: AlertLevel[] = p.level === 100 ? [80, 100] : [80];
    const fresh = levels.filter((l) => !sent.has(`${p.id}:${l}`));
    if (fresh.length === 0) continue;
    const top = fresh[fresh.length - 1];
    out.push({ budgetId: p.id, level: top, record: fresh, spentPaise: p.spentPaise, limitPaise: p.limitPaise });
  }
  return out;
}

// ---------- Balances (rule 10) ----------

export interface StatedBalance {
  paise: number;
  at: number;
}

/** The shown balance is the most recent one the bank stated; older statements never overwrite it. */
export function newerBalance(current: StatedBalance | null, stated: StatedBalance): StatedBalance {
  if (!current || stated.at >= current.at) return stated;
  return current;
}

// ---------- Reminders ----------

const DAY = 86_400_000;

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function normTitle(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Several SMS usually announce the same bill (e.g. "due in 5 days", "due tomorrow").
 * They collapse to one reminder: same kind, same account (or title), same due day.
 */
export function reminderKey(input: {
  prefix: string;
  kind: ReminderKind;
  title: string;
  accountKey: string | null;
  dueAt: number | null;
  messageDate: number;
}): string {
  const who = input.accountKey ?? normTitle(input.title);
  const when = input.dueAt != null ? dayKey(input.dueAt) : `nodue-${dayKey(input.messageDate)}`;
  return `${input.prefix}${input.kind}|${who}|${when}`;
}

const TRAVEL: ReminderKind[] = ['flight', 'train', 'bus', 'appointment'];

/**
 * When to notify for a reminder: travel and appointments 3 hours before; bills at 9:00 the day before.
 * Returns null if the due time has passed. A notify time already past but before the due time becomes
 * "in one minute".
 */
export function reminderNotifyAt(kind: ReminderKind, dueAt: number | null, now: number): number | null {
  if (dueAt == null || dueAt <= now) return null;
  let at: number;
  if (TRAVEL.includes(kind)) {
    at = dueAt - 3 * 3_600_000;
  } else {
    const d = new Date(dueAt - DAY);
    at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0, 0).getTime();
  }
  if (at <= now) at = now + 60_000;
  return Math.min(at, dueAt);
}

// ---------- Money formatting and parsing ----------

/** Indian digit grouping: 1,23,45,678 */
function groupIndian(intPart: string): string {
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  let rest = intPart.slice(0, -3);
  const groups: string[] = [];
  while (rest.length > 2) {
    groups.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest) groups.unshift(rest);
  return `${groups.join(',')},${last3}`;
}

export function formatPaise(paise: number, opts: { sign?: boolean; decimals?: boolean } = {}): string {
  const neg = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  const showDecimals = opts.decimals ?? true;
  let s = `₹${groupIndian(String(rupees))}`;
  if (showDecimals) s += `.${String(p).padStart(2, '0')}`;
  if (neg) return `-${s}`;
  if (opts.sign) return `+${s}`;
  return s;
}

/** "1,234.5" -> 123450. Returns null for invalid, negative or more than 2 decimal places. */
export function parseRupees(input: string): number | null {
  const s = input.replace(/[₹,\s]/g, '');
  const m = /^(\d{1,10})(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return null;
  const rupees = Number(m[1]);
  const p = Number((m[2] ?? '').padEnd(2, '0') || '0');
  return rupees * 100 + p;
}

// ---------- Account balances (docs/V2.md "Balance logic") ----------

export interface BalanceTxn {
  id: string;
  direction: Direction;
  amountPaise: number;
  occurredAt: number;
  /** not a duplicate and not excluded */
  counts: boolean;
  /** counts as spend (isSpend) */
  spend: boolean;
  /** balance stated in the alert (bank / wallet) */
  balancePaise: number | null;
  /** available limit stated in the alert (cards) */
  availableLimitPaise: number | null;
}

export interface StatedValue {
  kind: 'balance' | 'limit';
  paise: number;
  at: number;
}

export interface BalanceInput {
  /** credit cards track the available limit; everything else the balance */
  isCard: boolean;
  /** the account's transactions, plus those of debit cards linked to it */
  txns: BalanceTxn[];
  /** balance-only / limit-only messages of the account (and linked cards) */
  stated: StatedValue[];
  /** "Set current balance" (for cards: the available limit) */
  user: { paise: number; at: number } | null;
  totalLimitPaise: number | null;
  month: { start: number; end: number };
}

export interface BalanceResult {
  /** bank / wallet: the balance; cards: the available limit. null = no anchor */
  balancePaise: number | null;
  source: 'bank' | 'user' | null;
  anchorAt: number | null;
  estimated: boolean;
  /**
   * The estimate could not be trusted: the anchor is older than STALE_ANCHOR_MS with alerts after it, or a
   * bank/wallet estimate went below zero (alerts are missing, typically salary or cash deposits). The value
   * is then the anchor itself, not a guess, and the UI asks the user to update it.
   */
  stale: boolean;
  availableLimitPaise: number | null;
  outstandingPaise: number | null;
  spentThisMonthPaise: number;
}

/** An anchor older than this, with transactions after it, is too old to estimate from. */
export const STALE_ANCHOR_MS = 45 * 24 * 60 * 60 * 1000;

/**
 * One balance per account. Anchor = the latest value the bank stated, or the user's entry if that is newer. Then
 * anchor + credits after it − debits after it, skipping duplicates and excluded alerts; transfers count
 * because money moved. `estimated` when anything was added after the anchor. Integer paise throughout.
 */
export function computeBalance(inp: BalanceInput): BalanceResult {
  const want: StatedValue['kind'] = inp.isCard ? 'limit' : 'balance';
  let anchor: { paise: number; at: number; txnId: string | null } | null = null;
  for (const t of inp.txns) {
    const v = inp.isCard ? t.availableLimitPaise : t.balancePaise;
    if (!t.counts || v == null) continue;
    if (!anchor || t.occurredAt > anchor.at || (t.occurredAt === anchor.at && anchor.txnId === null)) anchor = { paise: v, at: t.occurredAt, txnId: t.id };
  }
  for (const s of inp.stated) {
    if (s.kind !== want) continue;
    if (!anchor || s.at > anchor.at) anchor = { paise: s.paise, at: s.at, txnId: null };
  }
  let source: BalanceResult['source'] = anchor ? 'bank' : null;
  // The user's entry wins when it is newer than the bank's last statement (e.g. after "Update" on a stale balance).
  if (inp.user && (!anchor || inp.user.at > anchor.at)) {
    anchor = { paise: inp.user.paise, at: inp.user.at, txnId: null };
    source = 'user';
  }
  let spent = 0;
  for (const t of inp.txns) if (t.spend && t.counts && t.occurredAt >= inp.month.start && t.occurredAt < inp.month.end) spent += t.amountPaise;

  let value: number | null = null;
  let estimated = false;
  let stale = false;
  if (anchor) {
    value = anchor.paise;
    let latest = anchor.at;
    for (const t of inp.txns) {
      if (!t.counts || t.id === anchor.txnId || t.occurredAt <= anchor.at) continue;
      value += t.direction === 'credit' ? t.amountPaise : -t.amountPaise;
      estimated = true;
      if (t.occurredAt > latest) latest = t.occurredAt;
    }
    if (estimated && (latest - anchor.at > STALE_ANCHOR_MS || (!inp.isCard && value < 0))) {
      value = anchor.paise;
      estimated = false;
      stale = true;
    }
  }
  return {
    balancePaise: value,
    source,
    anchorAt: anchor?.at ?? null,
    estimated,
    stale,
    availableLimitPaise: inp.isCard ? value : null,
    outstandingPaise: inp.isCard && value !== null && inp.totalLimitPaise != null ? inp.totalLimitPaise - value : null,
    spentThisMonthPaise: spent,
  };
}

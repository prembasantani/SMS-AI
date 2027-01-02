/**
 * Pure money and aggregation logic (no database, React Native or Expo imports).
 * All amounts are integer paise (Ledger rule 9).
 */
import { normalizeCounterparty } from '../core/categories';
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

export interface ParsedBudgetId {
  isOverall: boolean;
  accountKeys: string[];
  categoryId: string | null;
}

/**
 * Encodes a budget scope into a deterministic string ID compatible with the existing `budgets(id, limit_paise)` table:
 * - All accounts, all categories -> `'overall'`
 * - All accounts, one category   -> `'<categoryId>'`
 * - One or more accounts/cards   -> `'acct:<sortedKeys>::<categoryId|*>'`
 */
export function makeBudgetId(accountKeys: string[], categoryId: string | null): string {
  const uniq = [...new Set(accountKeys.filter(Boolean))].sort();
  if (uniq.length === 0) return categoryId && categoryId !== OVERALL_BUDGET ? categoryId : OVERALL_BUDGET;
  return `acct:${uniq.join(',')}::${categoryId && categoryId !== OVERALL_BUDGET ? categoryId : '*'}`;
}

export function parseBudgetId(id: string): ParsedBudgetId {
  if (id === OVERALL_BUDGET) return { isOverall: true, accountKeys: [], categoryId: null };
  if (id.startsWith('acct:')) {
    const body = id.slice(5);
    const sep = body.indexOf('::');
    const acctPart = sep >= 0 ? body.slice(0, sep) : body;
    const catPart = sep >= 0 ? body.slice(sep + 2) : '*';
    const accountKeys = acctPart.split(',').filter(Boolean);
    const categoryId = catPart && catPart !== '*' ? catPart : null;
    return { isOverall: false, accountKeys, categoryId };
  }
  return { isOverall: false, accountKeys: [], categoryId: id };
}

export interface Budget {
  id: string; // OVERALL_BUDGET, a category id, or makeBudgetId(accountKeys, categoryId)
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

export function budgetProgress(
  budgets: Budget[],
  summary: Summary,
  txns?: LedgerTxn[],
  expandAccount?: (key: string) => string[],
): BudgetProgress[] {
  const byCat = new Map(summary.byCategory.map((c) => [c.categoryId, c.paise]));
  return budgets.map((b) => {
    const parsed = parseBudgetId(b.id);
    let spent = 0;
    if (parsed.isOverall) {
      spent = summary.spentPaise;
    } else if (parsed.accountKeys.length === 0) {
      spent = parsed.categoryId ? byCat.get(parsed.categoryId) ?? 0 : summary.spentPaise;
    } else if (txns) {
      const allowed = new Set<string>();
      for (const k of parsed.accountKeys) {
        if (expandAccount) for (const ek of expandAccount(k)) allowed.add(ek);
        else allowed.add(k);
      }
      for (const t of txns) {
        if (!isSpend(t)) continue;
        if (!t.accountKey || !allowed.has(t.accountKey)) continue;
        if (parsed.categoryId && t.categoryId !== parsed.categoryId) continue;
        spent += t.amountPaise;
      }
    }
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

export type LiabilityKind = 'user' | 'txns';

/** A balance someone stated: the bank in an SMS, or the user as a correction. */
export interface Anchor {
  at: number;
  paise: number;
  kind: 'bank' | 'user';
}

export interface RunningTxn {
  direction: Direction;
  amountPaise: number;
  occurredAt: number;
  counts: boolean;
  /** balance the bank stated in this alert (after the movement) */
  balancePaise?: number | null;
}

/**
 * The one balance rule: walk the ledger oldest first. Credits add, debits subtract, a stated or corrected
 * balance replaces the running value from its time onwards. Events before `cutoff` are applied, plus a
 * correction dated exactly at `cutoff` (so "as of the start of the month" is that month's opening).
 *
 * Without a correction the ledger starts from 0, except that a first value stated by the bank is walked
 * backwards, because it tells us what was there before. Returns null when there is nothing to go on.
 *
 * `card`: the value is the amount owed. Spends add, refunds and payments subtract, and it never drops below 0
 * (a payment larger than the recorded spends settled spends older than the imported SMS).
 */
export function balanceAt(txns: RunningTxn[], anchors: Anchor[], cutoff = Infinity, card = false): number | null {
  const events = [
    ...txns
      .filter((t) => t.counts)
      .map((t) => ({
        at: t.occurredAt,
        order: 0,
        delta: (t.direction === 'credit') !== card ? t.amountPaise : -t.amountPaise,
        set: card ? null : t.balancePaise ?? null,
        kind: 'bank' as Anchor['kind'],
      })),
    ...anchors.map((a) => ({ at: a.at, order: 1, delta: 0, set: a.paise as number | null, kind: a.kind })),
  ].sort((a, b) => a.at - b.at || a.order - b.order);
  if (!events.length) return null;

  let value = 0;
  if (!card) {
    let sum = 0;
    for (const e of events) {
      sum += e.delta;
      if (e.set != null) {
        if (e.kind === 'bank') value = e.set - sum;
        break;
      }
    }
  }
  for (const e of events) {
    if (e.at > cutoff || (e.at === cutoff && e.order === 0)) break;
    value += e.delta;
    if (card) value = Math.max(0, value);
    if (e.set != null) value = e.set;
  }
  return value;
}

export interface BalanceInput {
  isCard: boolean;
  /** the account's transactions, plus those of debit cards linked to it */
  txns: BalanceTxn[];
  /** balance-only / limit-only messages of the account (and linked cards) */
  stated: StatedValue[];
  /** balance corrections by the user (cards: available limit) */
  user: { paise: number; at: number } | null;
  userHistory?: Array<{ paise: number; at: number }>;
  /** "Set outstanding" corrections for credit cards */
  userOutstanding?: { paise: number; at: number } | null;
  userOutstandingHistory?: Array<{ paise: number; at: number }>;
  month: { start: number; end: number };
}

export interface BalanceResult {
  /** bank / wallet / loan: balance; cards: available limit as last stated, moved by later alerts */
  balancePaise: number | null;
  source: 'bank' | 'user' | 'txns' | null;
  anchorAt: number | null;
  availableLimitPaise: number | null;
  /** credit cards: amount owed, never negative; null for other accounts */
  outstandingPaise: number | null;
  liabilityKind: LiabilityKind | null;
  spentThisMonthPaise: number;
  /** the corrections and bank statements `balanceAt` needs for this account (cards: outstanding corrections) */
  anchors: Anchor[];
}

const userAnchors = (latest: { paise: number; at: number } | null | undefined, history: Array<{ paise: number; at: number }> = []): Anchor[] =>
  [...history, ...(latest ? [latest] : [])].map((a) => ({ at: a.at, paise: a.paise, kind: 'user' as const }));

/** Current balance of one account, calculated from every counted alert and correction (see `balanceAt`). */
export function computeBalance(inp: BalanceInput): BalanceResult {
  const want: StatedValue['kind'] = inp.isCard ? 'limit' : 'balance';
  const stated: Anchor[] = inp.stated.filter((s) => s.kind === want).map((s) => ({ at: s.at, paise: s.paise, kind: 'bank' }));
  const user = userAnchors(inp.user, inp.userHistory);
  const counted = inp.txns.filter((t) => t.counts);

  let spent = 0;
  let latestTxnAt: number | null = null;
  for (const t of counted) {
    if (latestTxnAt == null || t.occurredAt > latestTxnAt) latestTxnAt = t.occurredAt;
    if (t.spend && t.occurredAt >= inp.month.start && t.occurredAt < inp.month.end) spent += t.amountPaise;
  }

  const fromTxns: Anchor[] = counted.flatMap((t) => {
    const v = inp.isCard ? t.availableLimitPaise : t.balancePaise;
    return v == null ? [] : [{ at: t.occurredAt, paise: v, kind: 'bank' as const }];
  });
  const last = [...fromTxns, ...stated, ...user].reduce<Anchor | null>((best, a) => (!best || a.at >= best.at ? a : best), null);

  if (inp.isCard) {
    // the available limit is information only: it moves from the last stated value and never becomes a debt
    let available: number | null = null;
    if (last) {
      available = last.paise;
      for (const t of counted) if (t.occurredAt > last.at) available += t.direction === 'credit' ? t.amountPaise : -t.amountPaise;
    }
    const anchors = userAnchors(inp.userOutstanding, inp.userOutstandingHistory);
    return {
      balancePaise: available,
      source: last?.kind ?? null,
      anchorAt: last?.at ?? null,
      availableLimitPaise: available,
      outstandingPaise: balanceAt(inp.txns, anchors, Infinity, true) ?? 0,
      liabilityKind: anchors.length ? 'user' : 'txns',
      spentThisMonthPaise: spent,
      anchors,
    };
  }

  const anchors = [...stated, ...user];
  return {
    balancePaise: balanceAt(inp.txns, anchors),
    source: last?.kind ?? (counted.length ? 'txns' : null),
    anchorAt: last?.at ?? latestTxnAt,
    availableLimitPaise: null,
    outstandingPaise: null,
    liabilityKind: null,
    spentThisMonthPaise: spent,
    anchors,
  };
}

// ---------- Portfolio summary & section totals (Assets, Liabilities, Net Value) ----------

export interface PortfolioAccountInput {
  kind: 'bank' | 'credit_card' | 'wallet' | 'loan';
  /** linked debit cards roll up into their bank account and are skipped here */
  linkedTo?: string | null;
  balancePaise: number | null;
  outstandingPaise?: number | null;
}

export interface PortfolioSummary {
  /** Bank, loose debit cards and wallets. Never includes credit cards. */
  totalAssetsPaise: number;
  /** Card outstanding plus loan balances. Always >= 0. */
  totalLiabilitiesPaise: number;
  netWorthPaise: number;
  /** accounts with no alerts and no entry at all */
  accountsWithoutBalance: number;
}

export interface SectionTotals {
  bankPaise: number | null;
  cardOwedPaise: number | null;
  loanOwedPaise: number | null;
  walletPaise: number | null;
}

export function computeSectionTotals(items: PortfolioAccountInput[]): SectionTotals {
  const out: SectionTotals = { bankPaise: null, cardOwedPaise: null, loanOwedPaise: null, walletPaise: null };
  const add = (k: keyof SectionTotals, v: number | null | undefined) => {
    if (v != null) out[k] = (out[k] ?? 0) + v;
  };
  for (const a of items) {
    if (a.linkedTo) continue;
    if (a.kind === 'bank') add('bankPaise', a.balancePaise);
    else if (a.kind === 'wallet') add('walletPaise', a.balancePaise);
    else if (a.kind === 'loan') add('loanOwedPaise', a.balancePaise == null ? null : Math.abs(a.balancePaise));
    else add('cardOwedPaise', a.outstandingPaise);
  }
  return out;
}

export function computePortfolioSummary(items: PortfolioAccountInput[]): PortfolioSummary {
  let assets = 0;
  let liabilities = 0;
  let missing = 0;
  for (const a of items) {
    if (a.linkedTo) continue;
    const v = a.kind === 'credit_card' ? a.outstandingPaise ?? null : a.balancePaise;
    if (v == null) missing += 1;
    else if (a.kind === 'credit_card') liabilities += Math.max(0, v);
    else if (a.kind === 'loan') liabilities += Math.abs(v);
    else assets += v;
  }
  return { totalAssetsPaise: assets, totalLiabilitiesPaise: liabilities, netWorthPaise: assets - liabilities, accountsWithoutBalance: missing };
}

// ---------- Time-series spend analytics ----------

export type Granularity = 'day' | 'week' | 'month';

export interface SpendBucket {
  key: string;
  label: string;
  shortLabel: string;
  start: number;
  end: number;
  totalPaise: number;
  count: number;
  byCategory: CategoryTotal[];
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function analyticsWindow(granularity: Granularity, now: number, count?: number): { start: number; end: number; buckets: Array<{ key: string; label: string; shortLabel: string; start: number; end: number }> } {
  const n = count ?? (granularity === 'day' ? 14 : granularity === 'week' ? 8 : 6);
  const d = new Date(now);
  const buckets: Array<{ key: string; label: string; shortLabel: string; start: number; end: number }> = [];

  if (granularity === 'day') {
    const todayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    for (let i = n - 1; i >= 0; i--) {
      const s = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - i);
      const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1);
      const mon = MONTH_SHORT[s.getMonth()];
      buckets.push({
        key: `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`,
        label: `${s.getDate()} ${mon}`,
        shortLabel: `${s.getDate()}`,
        start: s.getTime(),
        end: e.getTime(),
      });
    }
  } else if (granularity === 'week') {
    const dow = (d.getDay() + 6) % 7; // Monday = 0
    const thisMon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
    for (let i = n - 1; i >= 0; i--) {
      const s = new Date(thisMon.getFullYear(), thisMon.getMonth(), thisMon.getDate() - i * 7);
      const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 7);
      const endInc = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6);
      const sMon = MONTH_SHORT[s.getMonth()];
      const eMon = MONTH_SHORT[endInc.getMonth()];
      buckets.push({
        key: `w-${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`,
        label: sMon === eMon ? `${s.getDate()}–${endInc.getDate()} ${sMon}` : `${s.getDate()} ${sMon}–${endInc.getDate()} ${eMon}`,
        shortLabel: `${s.getDate()}/${s.getMonth() + 1}`,
        start: s.getTime(),
        end: e.getTime(),
      });
    }
  } else {
    for (let i = n - 1; i >= 0; i--) {
      const s = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const e = new Date(s.getFullYear(), s.getMonth() + 1, 1);
      const mon = MONTH_SHORT[s.getMonth()];
      buckets.push({
        key: `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}`,
        label: `${mon} ${s.getFullYear()}`,
        shortLabel: mon,
        start: s.getTime(),
        end: e.getTime(),
      });
    }
  }
  return {
    start: buckets[0].start,
    end: buckets[buckets.length - 1].end,
    buckets,
  };
}

/** Filters transactions to a set of account keys (including merged/linked keys). When null/undefined, returns all. */
export function filterByAccounts(txns: LedgerTxn[], accountKeys?: ReadonlySet<string> | null): LedgerTxn[] {
  if (!accountKeys) return txns;
  return txns.filter((t) => t.accountKey != null && accountKeys.has(t.accountKey));
}

export interface CashFlowSummary {
  spentPaise: number;
  receivedPaise: number;
  netPaise: number;
  spendCount: number;
  incomeCount: number;
}

/**
 * Cash-flow summary for `[range.start, range.end)` using existing ledger rules:
 * card bill payments, self-transfers, duplicates, excluded items and ATM withdrawals are excluded.
 */
export function computeCashFlow(
  txns: LedgerTxn[],
  range?: { start: number; end: number },
  accountKeys?: ReadonlySet<string> | null,
): CashFlowSummary {
  let spent = 0;
  let received = 0;
  let spendCount = 0;
  let incomeCount = 0;
  for (const t of txns) {
    if (accountKeys && (t.accountKey == null || !accountKeys.has(t.accountKey))) continue;
    if (range && (t.occurredAt < range.start || t.occurredAt >= range.end)) continue;
    if (isSpend(t)) {
      spent += t.amountPaise;
      spendCount += 1;
    } else if (isIncome(t)) {
      received += t.amountPaise;
      incomeCount += 1;
    }
  }
  return {
    spentPaise: spent,
    receivedPaise: received,
    netPaise: received - spent,
    spendCount,
    incomeCount,
  };
}

export interface PeriodComparison {
  currentPaise: number;
  previousPaise: number;
  deltaPaise: number;
  /** Percentage change vs previous period, or null when previousPaise <= 0. */
  pctChange: number | null;
}

/** Compares current spend against the equivalent previous period, handling zero previous cleanly. */
export function comparePeriods(currentPaise: number, previousPaise: number): PeriodComparison {
  const deltaPaise = currentPaise - previousPaise;
  const pctChange = previousPaise > 0 ? Math.round((deltaPaise / previousPaise) * 100) : null;
  return { currentPaise, previousPaise, deltaPaise, pctChange };
}

/** Computes the equivalent previous `[start, end)` range for a bucket of `granularity`. */
export function previousBucketRange(granularity: Granularity, bucket: { start: number; end: number }): { start: number; end: number } {
  const s = new Date(bucket.start);
  if (granularity === 'day') {
    return {
      start: new Date(s.getFullYear(), s.getMonth(), s.getDate() - 1).getTime(),
      end: bucket.start,
    };
  }
  if (granularity === 'week') {
    return {
      start: new Date(s.getFullYear(), s.getMonth(), s.getDate() - 7).getTime(),
      end: bucket.start,
    };
  }
  return {
    start: new Date(s.getFullYear(), s.getMonth() - 1, 1).getTime(),
    end: bucket.start,
  };
}

export interface MerchantTotal {
  key: string;
  name: string;
  paise: number;
  count: number;
}

/**
 * Ranked normalised merchants for spend transactions in `range`, respecting optional account and category filters.
 * Excludes transfers, card bill payments, duplicates, excluded items and ATM withdrawals via `isSpend()`.
 */
export function topMerchants(
  txns: LedgerTxn[],
  range?: { start: number; end: number },
  opts: { limit?: number; accountKeys?: ReadonlySet<string> | null; categoryId?: string | null } = {},
): MerchantTotal[] {
  const limit = opts.limit ?? 8;
  const map = new Map<string, MerchantTotal>();
  for (const t of txns) {
    if (opts.accountKeys && (t.accountKey == null || !opts.accountKeys.has(t.accountKey))) continue;
    if (range && (t.occurredAt < range.start || t.occurredAt >= range.end)) continue;
    if (!isSpend(t)) continue;
    if (opts.categoryId && t.categoryId !== opts.categoryId) continue;
    const raw = (t.counterparty ?? '').trim();
    const norm = raw ? normalizeCounterparty(raw) : '';
    const key = norm || 'unknown';
    const cur = map.get(key);
    if (cur) {
      cur.paise += t.amountPaise;
      cur.count += 1;
    } else {
      const display = raw ? raw.replace(/\s+/g, ' ').trim() : 'Unknown merchant';
      map.set(key, { key, name: display, paise: t.amountPaise, count: 1 });
    }
  }
  return [...map.values()]
    .sort((a, b) => b.paise - a.paise || b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Aggregates spend across all accounts (or filtered `accountKeys`) into Day, Week or Month buckets. */
export function aggregateSpendSeries(
  txns: LedgerTxn[],
  granularity: Granularity,
  now: number,
  count?: number,
  accountKeys?: ReadonlySet<string> | null,
): SpendBucket[] {
  const { buckets } = analyticsWindow(granularity, now, count);
  const out: SpendBucket[] = buckets.map((b) => ({ ...b, totalPaise: 0, count: 0, byCategory: [] }));
  const maps = buckets.map(() => new Map<string, CategoryTotal>());

  for (const t of txns) {
    if (accountKeys && (t.accountKey == null || !accountKeys.has(t.accountKey))) continue;
    if (!isSpend(t)) continue;
    for (let i = 0; i < out.length; i++) {
      const b = out[i];
      if (t.occurredAt >= b.start && t.occurredAt < b.end) {
        b.totalPaise += t.amountPaise;
        b.count += 1;
        const m = maps[i];
        const cur = m.get(t.categoryId) ?? { categoryId: t.categoryId, paise: 0, count: 0 };
        cur.paise += t.amountPaise;
        cur.count += 1;
        m.set(t.categoryId, cur);
        break;
      }
    }
  }

  for (let i = 0; i < out.length; i++) {
    out[i].byCategory = [...maps[i].values()].sort((a, b) => b.paise - a.paise || a.categoryId.localeCompare(b.categoryId));
  }
  return out;
}

// ---------- Statement month opening & closing balances (v4) ----------

export interface MonthBalanceResult {
  /** Balance entering the month (same as last closing balance of the prior active month). */
  openingPaise: number | null;
  /** Balance at the end of the month (equals openingPaise when the month has 0 transactions). */
  closingPaise: number | null;
  /** Timestamp of the most recent counted transaction strictly before `monthStart` (or anchorAt fallback). */
  lastActivityAt: number | null;
}

/**
 * Opening and closing of one month from the same rule as the current balance. Credit cards are reported as
 * negative amounts (money owed).
 */
export function computeMonthBalances(
  txns: RunningTxn[],
  anchors: Anchor[],
  monthStart: number,
  monthEnd: number,
  card = false,
): MonthBalanceResult {
  const opening = balanceAt(txns, anchors, monthStart, card);
  const closing = balanceAt(txns, anchors, monthEnd - 1, card);
  let lastBefore: number | null = null;
  for (const t of txns) if (t.counts && t.occurredAt < monthStart && (lastBefore == null || t.occurredAt > lastBefore)) lastBefore = t.occurredAt;
  const signed = (v: number | null) => (v == null ? null : card && v ? -v : v);
  return { openingPaise: signed(opening), closingPaise: signed(closing), lastActivityAt: lastBefore };
}

export interface MonthNetSummary {
  /** Received - Spent (positive = net inflow, negative = net outflow). */
  netPaise: number;
  /** True when Opening + Received - Spent equals Closing exactly (or when no anchor exists). */
  reconciled: boolean;
  /** Non-zero difference Closing - (Opening + Received - Spent) caused by transfers, ATM withdrawals, or manual adjustments. */
  adjustmentPaise: number | null;
}

/** Explains monthly net movement and checks whether Opening + Received - Spent = Closing. */
export function computeMonthNet(
  openingPaise: number | null | undefined,
  closingPaise: number | null | undefined,
  spentPaise: number,
  receivedPaise: number,
): MonthNetSummary {
  const netPaise = receivedPaise - spentPaise;
  if (openingPaise == null || closingPaise == null) {
    return { netPaise, reconciled: true, adjustmentPaise: null };
  }
  const diff = closingPaise - (openingPaise + netPaise);
  return {
    netPaise,
    reconciled: diff === 0,
    adjustmentPaise: diff === 0 ? null : diff,
  };
}

// ---------- Combined account timeline (transactions + audit entries, v8) ----------

export type TimelineEntry<T, A> =
  | { kind: 'txn'; key: string; at: number; txn: T }
  | { kind: 'audit'; key: string; at: number; audit: A };

/**
 * Merges actual transactions (`occurred_at`) and local audit entries (`created_at`) into a single
 * newest-first timeline without duplicating or mixing audit rows into transaction counts or totals.
 */
export function buildAccountTimeline<
  T extends { id: string; occurred_at: number },
  A extends { id: string; created_at: number; kind?: string },
>(txns: T[], audits: A[]): TimelineEntry<T, A>[] {
  const out: TimelineEntry<T, A>[] = [];
  for (const txn of txns) out.push({ kind: 'txn', key: `t:${txn.id}`, at: txn.occurred_at, txn });
  for (const audit of audits) {
    if (audit.kind === 'balance_removed' || audit.kind === 'outstanding_removed') continue;
    out.push({ kind: 'audit', key: `a:${audit.id}`, at: audit.created_at, audit });
  }
  out.sort((a, b) => {
    if (b.at !== a.at) return b.at - a.at;
    // Tie-break deterministically: audit edit recorded right at/after a txn sits just above it.
    if (a.kind !== b.kind) return a.kind === 'audit' ? -1 : 1;
    return b.key.localeCompare(a.key);
  });
  return out;
}

// ---------- Account picker & ghost-ledger filtering ----------

export interface FilterableAccount {
  key: string;
  txn_count: number;
  linkedTo?: string | null;
  linkedCards?: string[];
  balance_paise?: number | null;
  avail_limit_paise?: number | null;
}

export interface FilterableBalance {
  balancePaise?: number | null;
  availableLimitPaise?: number | null;
  outstandingPaise?: number | null;
  statementDuePaise?: number | null;
  source?: 'bank' | 'user' | 'txns' | null;
  liabilityKind?: 'user' | 'txns' | null;
}

/**
 * True when the account has transactions or a user entry. Accounts known only from a number in a balance,
 * limit or reminder message are hidden.
 */
export function hasAccountActivity<A extends FilterableAccount>(
  a: A,
  allAccounts: A[],
  balance?: FilterableBalance | null,
): boolean {
  if ((a.txn_count ?? 0) > 0) return true;
  if (a.linkedCards && a.linkedCards.length > 0) {
    const childHasTxn = a.linkedCards.some((ck) => (allAccounts.find((x) => x.key === ck)?.txn_count ?? 0) > 0);
    if (childHasTxn) return true;
  }
  // no transactions: only something the user entered keeps the ledger visible
  return balance?.source === 'user' || balance?.liabilityKind === 'user';
}

/**
 * Accounts shown in the TxnSheet picker:
 * - Only top-level accounts (parent clubbed + non-clubbed accounts). Linked debit cards are folded into
 *   their parent bank account and hidden here so users don't see e.g. both Kotak Bank and Kotak Debit Card.
 * - Excludes Cash and pure 0-transaction ghost shells (unless currently selected on the transaction).
 */
export function filterPickerAccounts<A extends FilterableAccount>(
  accounts: A[],
  currentAcctKey?: string | null,
): A[] {
  const topKeys = new Set(accounts.filter((a) => !a.linkedTo).map((a) => a.key));
  return accounts.filter((a) => {
    if (a.key === CASH_ACCOUNT_KEY) return false;
    if (currentAcctKey && a.key === currentAcctKey) return true;
    // Hide debit cards linked to a visible parent bank account.
    if (a.linkedTo && topKeys.has(a.linkedTo)) return false;
    // Hide pure 0-transaction empty shells with no balance/limit.
    return hasAccountActivity(a, accounts, null);
  });
}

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

export type LiabilityKind = 'user' | 'limit' | 'statement_due' | 'unknown';

export interface BalanceInput {
  /** credit cards track the available limit; everything else the balance */
  isCard: boolean;
  /** the account's transactions, plus those of debit cards linked to it */
  txns: BalanceTxn[];
  /** balance-only / limit-only messages of the account (and linked cards) */
  stated: StatedValue[];
  /** "Set current balance" (for cards: the available limit) */
  user: { paise: number; at: number } | null;
  /** direct "Set outstanding owed" override for credit cards */
  userOutstanding?: { paise: number; at: number } | null;
  /** latest known statement/current due for credit cards (used as lower-bound fallback when total outstanding is unknown) */
  statementDuePaise?: number | null;
  totalLimitPaise: number | null;
  month: { start: number; end: number };
}

export interface BalanceResult {
  /** bank / wallet / loan: computed balance; cards: available limit (null when no limit anchor). null = no anchor and no transactions */
  balancePaise: number | null;
  /** 'bank' = stated by bank SMS, 'user' = entered by user, 'txns' = accumulated from transactions only (no anchor), null = no data */
  source: 'bank' | 'user' | 'txns' | null;
  anchorAt: number | null;
  estimated: boolean;
  /**
   * The anchor is older than STALE_ANCHOR_MS with alerts after it. The value is then the anchor itself,
   * not a guess, and the UI asks the user to update it.
   * Negative bank/wallet estimates are intentionally kept (not flagged stale) so the user can audit alerts.
   */
  stale: boolean;
  availableLimitPaise: number | null;
  /**
   * Credit cards: known money owed (>= 0) or null when unknown.
   * Priority: (1) user-set outstanding, (2) max(0, totalLimit - availableLimit), (3) statement due fallback, (4) null (unknown).
   * Never negative and never inferred from payments exceeding spends.
   */
  outstandingPaise: number | null;
  /** How `outstandingPaise` was determined for credit cards; null for non-cards. */
  liabilityKind: LiabilityKind | null;
  spentThisMonthPaise: number;
  /** true when a bank/wallet/loan balance was derived purely from transactions without a bank/user anchor */
  derivedFromTxns: boolean;
}

/** An anchor older than this, with transactions after it, is too old to estimate from. */
export const STALE_ANCHOR_MS = 45 * 24 * 60 * 60 * 1000;

/**
 * One balance per account. Anchor = the latest value the bank stated, or the user's entry if that is newer. Then
 * anchor + credits after it − debits after it, skipping duplicates and excluded alerts; transfers count
 * because money moved. `estimated` when anything was added after the anchor.
 *
 * Non-cards with NO anchor but counted transactions compute net movement (credits − debits) with
 * `source: 'txns'`, `estimated: true`, `derivedFromTxns: true`.
 *
 * Credit cards NEVER infer negative outstanding or "excess credit" from payments exceeding spends.
 * Liability priority: (1) user-set outstanding, (2) max(0, totalLimit − availableLimit),
 * (3) known statement due fallback (labeled clearly as statement/current due), (4) unknown (null).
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
  let countedTxns = 0;
  let netTxns = 0;
  let latestTxnAt: number | null = null;
  for (const t of inp.txns) {
    if (!t.counts) continue;
    countedTxns += 1;
    netTxns += t.direction === 'credit' ? t.amountPaise : -t.amountPaise;
    if (latestTxnAt == null || t.occurredAt > latestTxnAt) latestTxnAt = t.occurredAt;
    if (t.spend && t.occurredAt >= inp.month.start && t.occurredAt < inp.month.end) spent += t.amountPaise;
  }

  let value: number | null = null;
  let estimated = false;
  let stale = false;
  let derivedFromTxns = false;
  if (anchor) {
    value = anchor.paise;
    let latest = anchor.at;
    for (const t of inp.txns) {
      if (!t.counts || t.id === anchor.txnId || t.occurredAt <= anchor.at) continue;
      value += t.direction === 'credit' ? t.amountPaise : -t.amountPaise;
      estimated = true;
      if (t.occurredAt > latest) latest = t.occurredAt;
    }
    if (estimated && latest - anchor.at > STALE_ANCHOR_MS) {
      value = anchor.paise;
      estimated = false;
      stale = true;
    }
  } else if (countedTxns > 0 && !inp.isCard) {
    // Non-card with no bank/user anchor: derive accumulated net movement from counted transactions.
    source = 'txns';
    estimated = true;
    derivedFromTxns = true;
    value = netTxns;
  }

  let outstandingPaise: number | null = null;
  let liabilityKind: LiabilityKind | null = null;
  let cardEstimated = estimated;
  let cardSource = source;
  let cardAnchorAt = anchor?.at ?? (derivedFromTxns ? latestTxnAt : null);

  if (inp.isCard) {
    if (inp.userOutstanding != null) {
      let owed = Math.max(0, inp.userOutstanding.paise);
      let moved = false;
      for (const t of inp.txns) {
        if (!t.counts || t.occurredAt <= inp.userOutstanding.at) continue;
        owed += t.direction === 'debit' ? t.amountPaise : -t.amountPaise;
        moved = true;
      }
      outstandingPaise = Math.max(0, owed);
      liabilityKind = 'user';
      if (moved) cardEstimated = true;
      if (!anchor || inp.userOutstanding.at > anchor.at) {
        cardSource = 'user';
        cardAnchorAt = inp.userOutstanding.at;
      }
    } else if (value !== null && inp.totalLimitPaise != null) {
      // Clamp to >= 0: never present available > total as negative outstanding or "excess credit".
      outstandingPaise = Math.max(0, inp.totalLimitPaise - value);
      liabilityKind = 'limit';
    } else if (inp.statementDuePaise != null && inp.statementDuePaise > 0) {
      outstandingPaise = inp.statementDuePaise;
      liabilityKind = 'statement_due';
    } else {
      outstandingPaise = null;
      liabilityKind = 'unknown';
    }
  }

  return {
    balancePaise: value,
    source: cardSource,
    anchorAt: cardAnchorAt,
    estimated: cardEstimated,
    stale,
    availableLimitPaise: inp.isCard ? value : null,
    outstandingPaise,
    liabilityKind,
    spentThisMonthPaise: spent,
    derivedFromTxns,
  };
}

// ---------- Portfolio summary & section totals (Assets, Liabilities, Net Value) ----------

export interface PortfolioAccountInput {
  kind: 'bank' | 'credit_card' | 'wallet' | 'loan';
  /** linked debit cards roll up into their bank account and are skipped here */
  linkedTo?: string | null;
  balancePaise: number | null;
  outstandingPaise?: number | null;
  liabilityKind?: LiabilityKind | null;
  estimated?: boolean;
  derivedFromTxns?: boolean;
}

export interface PortfolioSummary {
  /** Sum of bank/savings + loose debit cards + wallets (including negative estimates). Never includes cards. */
  totalAssetsPaise: number;
  /** Sum of known credit card owed amounts (including statement-due fallbacks) + loan balances owed. Always >= 0. */
  totalLiabilitiesPaise: number;
  /** totalAssetsPaise - totalLiabilitiesPaise. */
  netWorthPaise: number;
  /** Accounts with neither a balance anchor nor any counted transactions (or unknown card liability). */
  accountsWithoutBalance: number;
  /** Accounts whose value is derived from transactions only (no bank/user anchor). */
  estimatedAccountCount: number;
  /** Number of credit cards or loans whose liability is unknown (totalLiabilitiesPaise is partial when > 0). */
  unknownLiabilityCount: number;
  /** True when at least one credit card or loan has unknown liability. */
  liabilitiesPartial: boolean;
  /** True when at least one credit card uses statement due as a lower-bound liability fallback. */
  hasStatementDueFallback: boolean;
}

export interface SectionTotals {
  bankPaise: number | null;
  /** Total known credit card owed across cards (always >= 0; includes statement-due fallbacks). */
  cardOwedPaise: number | null;
  /** Number of credit cards whose liability is unknown. */
  cardUnknownCount: number;
  /** True when any credit card in the section uses statement due as its liability fallback. */
  cardHasStatementDueFallback: boolean;
  loanOwedPaise: number | null;
  walletPaise: number | null;
}

export function computeSectionTotals(items: PortfolioAccountInput[]): SectionTotals {
  let bank = 0;
  let hasBank = false;
  let cardOwed = 0;
  let hasCardKnown = false;
  let cardUnknown = 0;
  let cardDueFallback = false;
  let loan = 0;
  let hasLoan = false;
  let wallet = 0;
  let hasWallet = false;
  for (const a of items) {
    if (a.linkedTo) continue;
    if (a.kind === 'bank') {
      if (a.balancePaise != null) {
        bank += a.balancePaise;
        hasBank = true;
      }
    } else if (a.kind === 'wallet') {
      if (a.balancePaise != null) {
        wallet += a.balancePaise;
        hasWallet = true;
      }
    } else if (a.kind === 'loan') {
      if (a.balancePaise != null) {
        loan += Math.abs(a.balancePaise);
        hasLoan = true;
      }
    } else if (a.kind === 'credit_card') {
      if (a.outstandingPaise != null) {
        hasCardKnown = true;
        cardOwed += Math.max(0, a.outstandingPaise);
        if (a.liabilityKind === 'statement_due') cardDueFallback = true;
      } else {
        cardUnknown += 1;
      }
    }
  }
  return {
    bankPaise: hasBank ? bank : null,
    cardOwedPaise: hasCardKnown ? cardOwed : null,
    cardUnknownCount: cardUnknown,
    cardHasStatementDueFallback: cardDueFallback,
    loanOwedPaise: hasLoan ? loan : null,
    walletPaise: hasWallet ? wallet : null,
  };
}

/**
 * Portfolio summary (v8 liability rules):
 * - Total Assets: bank/savings + loose debit cards + wallets (including negative bank estimates).
 *   Credit-card available limits and balances are NEVER added to Total Assets.
 * - Total Liabilities: every credit card's known owed amount (user, limit diff >= 0, or statement-due fallback)
 *   + loan balances owed. Never netted across cards. Tracks `liabilitiesPartial` when any liability is unknown.
 * - Net Value = Total Assets - Total Liabilities.
 */
export function computePortfolioSummary(items: PortfolioAccountInput[]): PortfolioSummary {
  let assets = 0;
  let liabilities = 0;
  let missing = 0;
  let estimated = 0;
  let unknownLiability = 0;
  let dueFallback = false;
  for (const a of items) {
    if (a.linkedTo) continue;
    if (a.derivedFromTxns) estimated += 1;
    if (a.kind === 'credit_card') {
      if (a.outstandingPaise == null) {
        missing += 1;
        unknownLiability += 1;
        continue;
      }
      liabilities += Math.max(0, a.outstandingPaise);
      if (a.liabilityKind === 'statement_due') dueFallback = true;
    } else if (a.kind === 'loan') {
      if (a.balancePaise == null) {
        missing += 1;
        unknownLiability += 1;
        continue;
      }
      liabilities += Math.abs(a.balancePaise);
    } else {
      if (a.balancePaise == null) {
        missing += 1;
        continue;
      }
      assets += a.balancePaise;
    }
  }
  return {
    totalAssetsPaise: assets,
    totalLiabilitiesPaise: liabilities,
    netWorthPaise: assets - liabilities,
    accountsWithoutBalance: missing,
    estimatedAccountCount: estimated,
    unknownLiabilityCount: unknownLiability,
    liabilitiesPartial: unknownLiability > 0,
    hasStatementDueFallback: dueFallback,
  };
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
 * Computes exact opening and closing balances for `[monthStart, monthEnd)` by rolling backward
 * from the account's current trusted balance (`currentBalancePaise`).
 * Guaranteed consistent with AccountCard to the exact paisa. Returns nulls when there is no
 * anchor balance or when the balance is stale.
 */
export function computeMonthBalances(
  currentBalancePaise: number | null | undefined,
  anchorAt: number | null | undefined,
  stale: boolean | undefined,
  txns: Array<{ direction: Direction; amountPaise: number; occurredAt: number; counts: boolean }>,
  monthStart: number,
  monthEnd: number,
): MonthBalanceResult {
  if (currentBalancePaise == null || stale) {
    return { openingPaise: null, closingPaise: null, lastActivityAt: null };
  }
  let netAfterMonth = 0;
  let netInMonth = 0;
  let lastBefore: number | null = null;
  for (const t of txns) {
    if (!t.counts) continue;
    const delta = t.direction === 'credit' ? t.amountPaise : -t.amountPaise;
    if (t.occurredAt >= monthEnd) netAfterMonth += delta;
    else if (t.occurredAt >= monthStart) netInMonth += delta;
    else if (lastBefore == null || t.occurredAt > lastBefore) lastBefore = t.occurredAt;
  }
  const closingPaise = currentBalancePaise - netAfterMonth;
  const openingPaise = closingPaise - netInMonth;
  const lastActivityAt = lastBefore ?? (anchorAt != null && anchorAt < monthStart ? anchorAt : null);
  return { openingPaise, closingPaise, lastActivityAt };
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
  A extends { id: string; created_at: number },
>(txns: T[], audits: A[]): TimelineEntry<T, A>[] {
  const out: TimelineEntry<T, A>[] = [];
  for (const txn of txns) out.push({ kind: 'txn', key: `t:${txn.id}`, at: txn.occurred_at, txn });
  for (const audit of audits) out.push({ kind: 'audit', key: `a:${audit.id}`, at: audit.created_at, audit });
  out.sort((a, b) => {
    if (b.at !== a.at) return b.at - a.at;
    // Tie-break deterministically: audit edit recorded right at/after a txn sits just above it.
    if (a.kind !== b.kind) return a.kind === 'audit' ? -1 : 1;
    return b.key.localeCompare(a.key);
  });
  return out;
}

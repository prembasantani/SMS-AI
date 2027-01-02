/**
 * Final account resolution pass over the stored rows (docs/V2.md "Account identity"). Runs inside write()
 * after each import batch, after a reanalysis and when a learned mapping changes. Idempotent: it recomputes
 * every derived account key from what was parsed (txns.raw_account_key + hint columns), the set of known
 * accounts and the learned mappings, and only writes rows whose result changed.
 */
import { canonicalize, canonicalKeys, resolveTxnAccount, ruleId } from '../core';
import type { AccountHint, AccountHintKind } from '../core/types';
import type { Db } from './database';
import { DEMO_PREFIX } from './keys';

type Src = 'device' | 'demo';
const SOURCES: Src[] = ['device', 'demo'];

const strip = (src: Src, key: string) => (src === 'demo' && key.startsWith(DEMO_PREFIX) ? key.slice(DEMO_PREFIX.length) : key);
const add = (src: Src, key: string | null) => (key == null ? null : src === 'demo' ? DEMO_PREFIX + key : key);

export async function resolveAccountsTx(d: Db): Promise<void> {
  for (const src of SOURCES) {
    const accRows = await d.getAllAsync<{ key: string; resolved_key: string | null }>(
      'SELECT key, resolved_key FROM accounts WHERE source = ?',
      src,
    );
    const canon = canonicalize(accRows.map((r) => strip(src, r.key)));
    const keys = canonicalKeys(canon);
    for (const r of accRows) {
      const c = canon.get(strip(src, r.key));
      const resolved = add(src, c?.key ?? null);
      if (resolved !== r.resolved_key) await d.runAsync('UPDATE accounts SET resolved_key = ? WHERE key = ?', resolved, r.key);
    }

    const ruleRows = await d.getAllAsync<{ issuer_id: string; kind: string; last: string; account_key: string }>(
      'SELECT issuer_id, kind, last, account_key FROM account_rules WHERE source = ?',
      src,
    );
    const rules = new Map(ruleRows.map((r) => [ruleId({ issuerId: r.issuer_id, kind: r.kind, last: r.last }), strip(src, r.account_key)]));

    const groups = await d.getAllAsync<{
      raw_account_key: string | null;
      hint_issuer: string | null;
      hint_kind: string | null;
      hint_last: string | null;
      account_key: string | null;
      account_match: string | null;
      unassigned_reason: string | null;
    }>(
      `SELECT raw_account_key, hint_issuer, hint_kind, hint_last, account_key, account_match, unassigned_reason
       FROM txns WHERE source = ?
       GROUP BY raw_account_key, hint_issuer, hint_kind, hint_last, account_key, account_match, unassigned_reason`,
      src,
    );
    for (const g of groups) {
      const hint: AccountHint | null =
        g.hint_issuer != null && g.hint_kind != null ? { issuerId: g.hint_issuer, kind: g.hint_kind as AccountHintKind, last: g.hint_last ?? '' } : null;
      const raw = g.raw_account_key ? strip(src, g.raw_account_key) : null;
      const r = resolveTxnAccount(raw, hint, canon, keys, rules);
      const key = add(src, r.key);
      const reason = r.key ? null : r.reason;
      if (key === g.account_key && r.match === g.account_match && reason === g.unassigned_reason) continue;
      await d.runAsync(
        `UPDATE txns SET account_key = ?, account_match = ?, unassigned_reason = ?
         WHERE source = ? AND raw_account_key IS ? AND hint_issuer IS ? AND hint_kind IS ? AND hint_last IS ?
           AND account_key IS ? AND account_match IS ? AND unassigned_reason IS ?`,
        key,
        r.match,
        reason,
        src,
        g.raw_account_key,
        g.hint_issuer,
        g.hint_kind,
        g.hint_last,
        g.account_key,
        g.account_match,
        g.unassigned_reason,
      );
    }

    // stated balances follow their account; ambiguous short masks state nothing
    const stated = await d.getAllAsync<{ raw_account_key: string; account_key: string | null }>(
      'SELECT DISTINCT raw_account_key, account_key FROM stated_balances WHERE source = ?',
      src,
    );
    for (const s of stated) {
      const c = canon.get(strip(src, s.raw_account_key));
      const key = c ? add(src, c.key) : s.raw_account_key;
      if (key !== s.account_key) {
        await d.runAsync('UPDATE stated_balances SET account_key = ? WHERE source = ? AND raw_account_key = ?', key, src, s.raw_account_key);
      }
    }

    await markCrossAccountTransfersTx(d, src);
  }
}

const DAY_MS = 86_400_000;
const CARD_PAY_HINT_RE = /\b(?:cred|cheq|billdesk|razorpay|bbps|cc|card|bill|payment|pymt|pmt|neft|imps)\b/i;
const FLEX_CATS = new Set(['transfer', 'bills', 'people', 'other', 'unassigned', '']);

interface XferRow {
  id: string;
  account_key: string;
  kind: string;
  issuer_id: string;
  issuer_name: string;
  direction: 'debit' | 'credit';
  amount_paise: number;
  reference: string | null;
  occurred_at: number;
  is_transfer: number;
  counterparty: string | null;
  category_id: string;
  body: string | null;
}

/**
 * Links cross-account movements between the user's own accounts (e.g. a bank debit paying a credit
 * card bill, or a self-transfer sharing the same reference) so they still move balances and card
 * outstanding without being counted as monthly Spend. Idempotent and never overwrites user edits.
 */
async function markCrossAccountTransfersTx(d: Db, src: Src): Promise<void> {
  const rows = await d.getAllAsync<XferRow>(
    `SELECT t.id, t.account_key, a.kind, a.issuer_id, a.issuer_name, t.direction, t.amount_paise,
            t.reference, t.occurred_at, t.is_transfer, t.counterparty, t.category_id, m.body
     FROM txns t
     JOIN accounts a ON a.key = t.account_key
     LEFT JOIN messages m ON m.id = t.message_id
     WHERE t.source = ? AND t.duplicate_of IS NULL AND t.account_key IS NOT NULL
     ORDER BY t.occurred_at ASC`,
    src,
  );
  if (rows.length < 2) return;

  const toMark = new Set<string>();
  const pairedDebits = new Set<string>();

  // 1. Exact reference match across two different own accounts (opposite direction, same amount).
  const byRef = new Map<string, XferRow[]>();
  for (const r of rows) {
    if (!r.reference) continue;
    const k = `${r.reference}|${r.amount_paise}`;
    const list = byRef.get(k);
    if (list) list.push(r);
    else byRef.set(k, [r]);
  }
  for (const group of byRef.values()) {
    if (group.length < 2) continue;
    const debits = group.filter((r) => r.direction === 'debit');
    const credits = group.filter((r) => r.direction === 'credit');
    for (const cr of credits) {
      const db = debits.find((x) => x.account_key !== cr.account_key && Math.abs(x.occurred_at - cr.occurred_at) <= 7 * DAY_MS);
      if (!db) continue;
      if (db.is_transfer === 0) toMark.add(db.id);
      if (cr.is_transfer === 0) toMark.add(cr.id);
      pairedDebits.add(db.id);
    }
  }

  // 2. Credit card payment received paired with an unmatched bank/debit/wallet debit of the same amount.
  const cardPayments = rows.filter((r) => r.kind === 'credit_card' && r.direction === 'credit' && r.is_transfer === 1);
  const debitsByAmt = new Map<number, XferRow[]>();
  for (const r of rows) {
    if (r.direction !== 'debit' || r.kind === 'credit_card' || r.is_transfer === 1 || pairedDebits.has(r.id)) continue;
    const list = debitsByAmt.get(r.amount_paise);
    if (list) list.push(r);
    else debitsByAmt.set(r.amount_paise, [r]);
  }
  for (const cp of cardPayments) {
    const pool = (debitsByAmt.get(cp.amount_paise) ?? []).filter(
      (x) => !pairedDebits.has(x.id) && x.account_key !== cp.account_key && x.occurred_at >= cp.occurred_at - 3 * DAY_MS && x.occurred_at <= cp.occurred_at + DAY_MS,
    );
    if (pool.length === 0) continue;
    const issuerTokens = [cp.issuer_id, ...cp.issuer_name.toLowerCase().split(/\s+/)].filter((w) => w.length >= 3 && w !== 'bank' && w !== 'card');
    const matchesIssuerOrBill = (x: XferRow): boolean => {
      const hay = `${x.counterparty ?? ''} ${x.body ?? ''}`.toLowerCase();
      if (CARD_PAY_HINT_RE.test(hay)) return true;
      return issuerTokens.some((tok) => hay.includes(tok));
    };
    const hinted = pool.filter(matchesIssuerOrBill);
    if (hinted.length === 1) {
      toMark.add(hinted[0].id);
      pairedDebits.add(hinted[0].id);
      continue;
    }
    const tight = pool.filter(
      (x) => FLEX_CATS.has(x.category_id) && x.occurred_at >= cp.occurred_at - DAY_MS && x.occurred_at <= cp.occurred_at + 6 * 3_600_000,
    );
    if (tight.length === 1) {
      toMark.add(tight[0].id);
      pairedDebits.add(tight[0].id);
    }
  }

  for (const id of toMark) {
    await d.runAsync('UPDATE txns SET is_transfer = 1 WHERE id = ?', id);
  }
}

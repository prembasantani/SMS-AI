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
  }
}

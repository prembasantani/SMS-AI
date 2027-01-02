/**
 * Sync engine: imports SMS (device store or sample data) in batches, analyses each message with the core
 * classifier and writes messages, transactions, accounts and reminders. Work is split into batches with a
 * yield between them so the UI stays responsive during a 20k+ first import. Progress is resumable: the
 * cursor is saved after each batch.
 */
import { useEffect, useState } from 'react';

import { analyze, dedupeKeyMatches, normalizeCounterparty, PARSER_VERSION } from '../core';
import type { AccountRef, Analysis, CategoryOverrides, ParsedTxn, RawSms } from '../core/types';
import { chunk, db, write, type Db } from './database';
import { emit } from './events';
import { resolveAccountsTx } from './identity';
import { DEMO_PREFIX, fingerprint, prefixFor, threadKeyFor, type Source } from './keys';
import { formatPaise, reminderKey, reminderNotifyAt } from './ledger';
import { native, smsAvailable, type DeviceSms } from './native';
import {
  accountBalances,
  checkBudgetAlerts,
  deleteLocalTx,
  getAccount,
  getSetting,
  K_MANUAL_MATCHES,
  listAccounts,
  listOverrides,
  pushBlockedToNative,
  refreshThreadsTx,
  reminderNotificationId,
  setSetting,
  type ManualMatchPrompt,
} from './repo';

// ---------- progress state ----------

export type SyncPhase = 'idle' | 'import' | 'incremental' | 'demo' | 'reanalyze' | 'rebuild';

export interface SyncState {
  phase: SyncPhase;
  processed: number;
  total: number | null;
  error: string | null;
  lastSyncAt: number | null;
}

let state: SyncState = { phase: 'idle', processed: 0, total: null, error: null, lastSyncAt: null };
const stateListeners = new Set<(s: SyncState) => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  for (const l of [...stateListeners]) l(state);
}

export function getSyncState(): SyncState {
  return state;
}

export function useSyncState(): SyncState {
  const [s, setS] = useState(state);
  useEffect(() => {
    stateListeners.add(setS);
    setS(state);
    return () => {
      stateListeners.delete(setS);
    };
  }, []);
  return s;
}

const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

// ---------- ingest ----------

interface Incoming {
  source: Exclude<Source, 'manual'>;
  rawId: string;
  deviceThreadId: string | null;
  address: string;
  body: string;
  date: number;
  read: boolean;
  box: string;
  subId: number;
  deliveryStatus: string | null;
  deliveryTime?: number | null;
  deliveryDiag?: string | null;
}

interface IngestOptions {
  overrides: CategoryOverrides;
  /** schedule notifications for new future reminders (incremental sync only, not bulk imports) */
  autoNotify: boolean;
}

function fallbackAnalysis(address: string): Analysis {
  return { bucket: 'important', type: 'unknown', senderName: address, otp: null, txn: null, reminder: null, balance: null, parsedBy: 'generic', confidence: 'low', reason: 'analysis failed' };
}

function analyseSafe(m: Incoming, overrides: CategoryOverrides): Analysis {
  if (m.box !== 'inbox') {
    return { bucket: 'important', type: 'personal', senderName: m.address, otp: null, txn: null, reminder: null, balance: null, parsedBy: 'generic', confidence: 'high' };
  }
  try {
    return analyze({ id: m.rawId, address: m.address, body: m.body, date: m.date }, overrides);
  } catch (e) {
    console.warn('[pawket] analyze failed', e);
    return fallbackAnalysis(m.address);
  }
}

/** Rule 1: SMS never creates or touches a cash account. */
function usableAccount(ref: AccountRef | null): AccountRef | null {
  if (!ref || !ref.key || ref.issuerId === 'cash') return null;
  return ref;
}

interface TxnCandidate {
  id: string;
  account_key: string | null;
  direction: ParsedTxn['direction'];
  amount_paise: number;
  reference: string | null;
  occurred_at: number;
  counterparty: string | null;
  category_id: string;
  is_transfer: number;
  balance_paise: number | null;
  avail_limit_paise: number | null;
  issuer_id: string | null;
  issuer_name: string | null;
  kind: AccountRef['kind'] | null;
  last: string | null;
}

function candidateToParsed(c: TxnCandidate, prefix: string): ParsedTxn {
  const rawKey = c.account_key && c.account_key.startsWith(prefix) ? c.account_key.slice(prefix.length) : c.account_key;
  return {
    direction: c.direction,
    amountPaise: c.amount_paise,
    account:
      rawKey && c.kind
        ? { key: rawKey, issuerId: c.issuer_id ?? '', issuerName: c.issuer_name ?? '', kind: c.kind, last: c.last ?? '' }
        : null,
    counterparty: c.counterparty,
    categoryId: c.category_id,
    isTransfer: c.is_transfer === 1,
    reference: c.reference,
    balancePaise: c.balance_paise,
    availableLimitPaise: c.avail_limit_paise,
    occurredAt: c.occurred_at,
  };
}

const DEDUPE_WINDOW = 2 * 60_000;

async function findDuplicate(d: Db, source: string, id: string, txn: ParsedTxn, prefix: string): Promise<string | null> {
  const rows = await d.getAllAsync<TxnCandidate>(
    `SELECT t.id, t.raw_account_key AS account_key, t.direction, t.amount_paise, t.reference, t.occurred_at, t.counterparty,
        t.category_id, t.is_transfer, t.balance_paise, t.avail_limit_paise, a.issuer_id, a.issuer_name, a.kind, a.last
     FROM txns t LEFT JOIN accounts a ON a.key = t.raw_account_key
     WHERE t.source = ? AND t.id <> ? AND t.duplicate_of IS NULL AND (
       (t.reference IS NOT NULL AND t.reference = ?) OR
       (t.amount_paise = ? AND t.direction = ? AND t.occurred_at BETWEEN ? AND ?))
     LIMIT 20`,
    source,
    id,
    txn.reference,
    txn.amountPaise,
    txn.direction,
    txn.occurredAt - DEDUPE_WINDOW,
    txn.occurredAt + DEDUPE_WINDOW,
  );
  for (const c of rows) {
    try {
      if (dedupeKeyMatches(candidateToParsed(c, prefix), txn)) return c.id;
    } catch {
      // treat a classifier error as "not a duplicate"
    }
  }
  return null;
}

async function upsertAccount(d: Db, source: string, prefix: string, ref: AccountRef, seenAt: number): Promise<string> {
  const key = prefix + ref.key;
  await d.runAsync(
    `INSERT INTO accounts (key, source, issuer_id, issuer_name, kind, last, first_seen, last_seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET issuer_name = excluded.issuer_name,
       first_seen = MIN(first_seen, excluded.first_seen), last_seen = MAX(last_seen, excluded.last_seen)`,
    key,
    source,
    ref.issuerId,
    ref.issuerName,
    ref.kind,
    ref.last,
    seenAt,
    seenAt,
  );
  return key;
}

/** Rule 10: keep the most recent stated balance; an older message never overwrites a newer one. */
async function setStatedBalance(d: Db, key: string, paise: number, at: number) {
  await d.runAsync(
    'UPDATE accounts SET balance_paise = ?, balance_at = ? WHERE key = ? AND (balance_at IS NULL OR balance_at <= ?)',
    paise,
    at,
    key,
    at,
  );
}

async function setStatedLimit(d: Db, key: string, paise: number, at: number) {
  await d.runAsync(
    'UPDATE accounts SET avail_limit_paise = ?, limit_at = ? WHERE key = ? AND (limit_at IS NULL OR limit_at <= ?)',
    paise,
    at,
    key,
    at,
  );
}

interface NewReminder {
  key: string;
  kind: string;
  title: string;
  dueAt: number | null;
  amountPaise: number | null;
}

/** Writes the rows derived from one analysed message (transaction, account, balance, reminder). */
async function deriveTx(d: Db, m: Incoming, messageId: string, fp: string, a: Analysis, newReminders: NewReminder[]) {
  const prefix = prefixFor(m.source);
  if (a.txn) {
    const t = a.txn;
    const ref = usableAccount(t.account);
    const acctKey = ref ? await upsertAccount(d, m.source, prefix, ref, m.date) : null;
    const dup = await findDuplicate(d, m.source, fp, t, prefix);
    const cp = t.counterparty ? t.counterparty : null;
    let cpNorm: string | null = null;
    if (cp) {
      try {
        cpNorm = normalizeCounterparty(cp);
      } catch {
        cpNorm = cp.toLowerCase();
      }
    }
    const hint = t.accountHint ?? null;
    await d.runAsync(
      `INSERT OR REPLACE INTO txns (id, source, message_id, account_key, direction, amount_paise, counterparty, counterparty_norm,
         category_id, is_transfer, reference, balance_paise, avail_limit_paise, occurred_at, duplicate_of, note,
         raw_account_key, hint_issuer, hint_kind, hint_last, account_match, unassigned_reason, parsed_by, confidence,
         total_limit_paise)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      fp,
      m.source,
      messageId,
      acctKey,
      t.direction,
      Math.round(t.amountPaise),
      cp,
      cpNorm,
      t.categoryId || 'other',
      t.isTransfer ? 1 : 0,
      t.reference,
      t.balancePaise,
      t.availableLimitPaise,
      t.occurredAt || m.date,
      dup,
      acctKey,
      hint ? hint.issuerId : null,
      hint ? hint.kind : null,
      hint ? hint.last : null,
      acctKey ? 'exact' : null,
      acctKey ? null : t.unresolvedReason ?? null,
      a.parsedBy ?? null,
      a.confidence ?? null,
      t.totalLimitPaise ?? null,
    );
    if (acctKey && t.totalLimitPaise != null) await d.runAsync('UPDATE accounts SET total_limit_paise = ? WHERE key = ?', t.totalLimitPaise, acctKey);
    if (acctKey && t.balancePaise != null) await setStatedBalance(d, acctKey, t.balancePaise, m.date);
    if (acctKey && t.availableLimitPaise != null) await setStatedLimit(d, acctKey, t.availableLimitPaise, m.date);

    // Flag (never silently delete) any manual entry matching this SMS (same account/clubbed parent, amount, direction, ±1 day).
    if (acctKey && dup == null) {
      const occurredAt = t.occurredAt || m.date;
      const mergeTarget = await d.getFirstAsync<{ target_key: string }>('SELECT target_key FROM account_merges WHERE source_key = ?', acctKey);
      const resolvedKey = mergeTarget?.target_key ?? acctKey;
      const matches = await d.getAllAsync<{ id: string; account_key: string; amount_paise: number; direction: 'debit' | 'credit'; occurred_at: number }>(
        `SELECT id, account_key, amount_paise, direction, occurred_at FROM txns
         WHERE source = 'manual' AND (account_key = ? OR account_key = ?) AND amount_paise = ? AND direction = ?
           AND ABS(occurred_at - ?) <= 86400000
         LIMIT 3`,
        acctKey,
        resolvedKey,
        Math.round(t.amountPaise),
        t.direction,
        occurredAt,
      );
      if (matches.length > 0) {
        const curRaw = (await d.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', K_MANUAL_MATCHES))?.value;
        let prompts: ManualMatchPrompt[] = [];
        if (curRaw) {
          try {
            const p = JSON.parse(curRaw);
            if (Array.isArray(p)) prompts = p as ManualMatchPrompt[];
          } catch {
            prompts = [];
          }
        }
        let added = false;
        for (const mm of matches) {
          if (!prompts.some((p) => p.smsTxnId === fp && p.manualTxnId === mm.id)) {
            prompts.push({
              smsTxnId: fp,
              manualTxnId: mm.id,
              accountKey: acctKey,
              amountPaise: mm.amount_paise,
              direction: mm.direction,
              occurredAt: mm.occurred_at,
            });
            added = true;
          }
        }
        if (added) {
          await d.runAsync(
            'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
            K_MANUAL_MATCHES,
            JSON.stringify(prompts.slice(-20)),
          );
        }
      }
    }
  }
  if (a.balance) {
    const ref = usableAccount(a.balance.account);
    if (ref) {
      const key = await upsertAccount(d, m.source, prefix, ref, m.date);
      const kind = ref.kind === 'credit_card' ? 'limit' : 'balance';
      if (kind === 'limit') await setStatedLimit(d, key, a.balance.balancePaise, m.date);
      else await setStatedBalance(d, key, a.balance.balancePaise, m.date);
      await d.runAsync(
        `INSERT OR REPLACE INTO stated_balances (id, source, message_id, raw_account_key, account_key, kind, paise, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        fp,
        m.source,
        messageId,
        key,
        key,
        kind,
        a.balance.balancePaise,
        m.date,
      );
    }
  }
  if (a.reminder) {
    const r = a.reminder;
    const ref = usableAccount(r.account);
    const acctKey = ref ? await upsertAccount(d, m.source, prefix, ref, m.date) : null;
    const key = reminderKey({ prefix, kind: r.kind, title: r.title, accountKey: acctKey, dueAt: r.dueAt, messageDate: m.date });
    const res = await d.runAsync(
      `INSERT INTO reminders (key, source, message_id, kind, title, due_at, amount_paise, account_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         amount_paise = COALESCE(excluded.amount_paise, amount_paise),
         message_id = CASE WHEN excluded.created_at >= created_at THEN excluded.message_id ELSE message_id END,
         created_at = MAX(created_at, excluded.created_at)`,
      key,
      m.source,
      messageId,
      r.kind,
      r.title,
      r.dueAt,
      r.amountPaise,
      acctKey,
      m.date,
    );
    if (res.changes > 0) newReminders.push({ key, kind: r.kind, title: r.title, dueAt: r.dueAt, amountPaise: r.amountPaise });
  }
}

function toRow(m: Incoming) {
  const prefix = prefixFor(m.source);
  const { key } = threadKeyFor(m.address);
  return {
    id: m.source === 'demo' ? `${DEMO_PREFIX}${m.rawId}` : `d:${m.rawId}`,
    fp: fingerprint(m.source, m.box, m.address, m.date, m.body),
    threadKey: prefix + key,
  };
}

interface ExistingMsgFlags {
  id: string;
  read: number;
  box: string;
  date: number;
  sub_id: number;
  delivery_status: string | null;
  delivery_time: number | null;
  delivery_diag: string | null;
  thread_key: string;
}

async function fetchExistingByIds(ids: string[]): Promise<Map<string, ExistingMsgFlags>> {
  const map = new Map<string, ExistingMsgFlags>();
  for (const part of chunk(ids, 400)) {
    const ph = part.map(() => '?').join(',');
    const rows = await db().getAllAsync<ExistingMsgFlags>(
      `SELECT id, read, box, date, sub_id, delivery_status, delivery_time, delivery_diag, thread_key
       FROM messages WHERE id IN (${ph})`,
      ...part,
    );
    for (const r of rows) map.set(r.id, r);
  }
  return map;
}

function sameFlags(existing: ExistingMsgFlags, m: Incoming): boolean {
  const readInt = m.read ? 1 : 0;
  if (m.source !== 'device') return existing.read === readInt;
  const nextDeliv = m.deliveryStatus ?? existing.delivery_status;
  const nextTime = m.deliveryTime ?? existing.delivery_time;
  const nextDiag = m.deliveryDiag ?? existing.delivery_diag;
  return (
    existing.read === readInt &&
    existing.box === m.box &&
    existing.date === m.date &&
    existing.sub_id === m.subId &&
    (existing.delivery_status ?? '') === (nextDeliv ?? '') &&
    (existing.delivery_time ?? null) === (nextTime ?? null) &&
    (existing.delivery_diag ?? '') === (nextDiag ?? '')
  );
}

/** Imports one batch. Already-stored messages skip analysis and only update changed flags. Returns new count. */
async function ingest(batch: Incoming[], opts: IngestOptions): Promise<number> {
  if (batch.length === 0) return 0;
  const keyed = batch.map((m) => ({ m, ...toRow(m) }));
  const existing = await fetchExistingByIds(keyed.map((k) => k.id));

  const toUpdate: { m: Incoming; id: string; fp: string; threadKey: string }[] = [];
  const toInsert: { m: Incoming; id: string; fp: string; threadKey: string }[] = [];
  for (const k of keyed) {
    const cur = existing.get(k.id);
    if (cur) {
      if (!sameFlags(cur, k.m)) toUpdate.push(k);
    } else {
      toInsert.push(k);
    }
  }

  // Only analyse genuinely NEW messages (outside the write transaction, yielding every 100).
  const prepared: { m: Incoming; a: Analysis; id: string; fp: string; threadKey: string }[] = [];
  for (let i = 0; i < toInsert.length; i++) {
    const k = toInsert[i];
    prepared.push({ ...k, a: analyseSafe(k.m, opts.overrides) });
    if (i % 100 === 99) await yieldToUi();
  }

  if (toUpdate.length === 0 && prepared.length === 0) return 0;

  const newReminders: NewReminder[] = [];
  let changed = false;
  const inserted = await write(async (d) => {
    let count = 0;
    const touched = new Set<string>();

    // Update mutable flags only for existing messages whose flags actually changed.
    for (const u of toUpdate) {
      const readInt = u.m.read ? 1 : 0;
      const r =
        u.m.source === 'device'
          ? await d.runAsync(
              `UPDATE messages
               SET read = ?, box = ?, date = ?, sub_id = ?,
                   delivery_status = COALESCE(?, delivery_status),
                   delivery_time = COALESCE(?, delivery_time),
                   delivery_diag = COALESCE(?, delivery_diag)
               WHERE id = ?`,
              readInt,
              u.m.box,
              u.m.date,
              u.m.subId,
              u.m.deliveryStatus,
              u.m.deliveryTime ?? null,
              u.m.deliveryDiag ?? null,
              u.id,
            )
          : await d.runAsync('UPDATE messages SET read = ? WHERE fp = ? AND read <> ?', readInt, u.fp, readInt);
      if (r.changes > 0) touched.add(u.threadKey);
    }

    if (prepared.length > 0) {
      const insert = await d.prepareAsync(
        `INSERT OR IGNORE INTO messages (id, fp, source, device_id, device_thread_id, thread_key, address, body, date, read,
           box, sub_id, bucket, type, sender_name, otp, parsed_by, confidence, delivery_status, delivery_time, delivery_diag)
         VALUES ($id, $fp, $source, $device_id, $device_thread_id, $thread_key, $address, $body, $date, $read,
           $box, $sub_id, $bucket, $type, $sender_name, $otp, $parsed_by, $confidence, $delivery_status, $delivery_time, $delivery_diag)`,
      );
      try {
        for (const p of prepared) {
          const res = await insert.executeAsync({
            $id: p.id,
            $fp: p.fp,
            $source: p.m.source,
            $device_id: p.m.source === 'device' ? p.m.rawId : null,
            $device_thread_id: p.m.deviceThreadId,
            $thread_key: p.threadKey,
            $address: p.m.address,
            $body: p.m.body,
            $date: p.m.date,
            $read: p.m.read ? 1 : 0,
            $box: p.m.box,
            $sub_id: p.m.subId,
            $bucket: p.a.bucket,
            $type: p.a.type,
            $sender_name: p.a.senderName || p.m.address,
            $otp: p.a.otp,
            $parsed_by: p.a.parsedBy ?? null,
            $confidence: p.a.confidence ?? null,
            $delivery_status: p.m.deliveryStatus,
            $delivery_time: p.m.deliveryTime ?? null,
            $delivery_diag: p.m.deliveryDiag ?? null,
          });
          if (res.changes === 0) continue;
          count++;
          touched.add(p.threadKey);
          if (p.m.box !== 'inbox' && p.m.source === 'device' && !p.m.rawId.startsWith(LOCAL_PREFIX)) {
            await d.runAsync(
              `DELETE FROM messages WHERE thread_key = ? AND device_id LIKE 'local-%' AND body = ? AND ABS(date - ?) < 120000`,
              p.threadKey,
              p.m.body,
              p.m.date,
            );
          }
          if (p.m.box === 'inbox') await deriveTx(d, p.m, p.id, p.fp, p.a, newReminders);
        }
      } finally {
        await insert.finalizeAsync();
      }
    }

    changed = touched.size > 0;
    if (touched.size > 0) await refreshThreadsTx([...touched]);
    if (count > 0) await resolveAccountsTx(d);
    return count;
  });
  if (opts.autoNotify && smsAvailable()) {
    const now = Date.now();
    for (const r of newReminders) {
      const at = reminderNotifyAt(r.kind as never, r.dueAt, now);
      if (at == null) continue;
      const amount = r.amountPaise != null ? ` · ${formatPaise(r.amountPaise)}` : '';
      await native.scheduleNotification(reminderNotificationId(r.key), at, r.title, `Due ${new Date(r.dueAt!).toDateString()}${amount}`);
      await write((d) =>
        d.runAsync('INSERT OR IGNORE INTO reminder_state (key, status, notify_at) VALUES (?, NULL, ?)', r.key, at),
        { transaction: false },
      );
    }
  }
  if (inserted > 0) emit('messages', 'money', 'reminders', 'budgets');
  // status or read changes alone also need the screens to refresh
  else if (changed) emit('messages');
  return inserted;
}

// ---------- device sync ----------

const BATCH = 500;
const K_FULL_DONE = 'sync.full_done';
const K_CURSOR = 'sync.cursor';
const K_NEWEST = 'sync.newest';

function fromDevice(s: DeviceSms): Incoming | null {
  if (s.type === 'draft') return null;
  return {
    source: 'device',
    rawId: s.id,
    deviceThreadId: s.threadId || null,
    address: s.address || 'Unknown',
    body: s.body ?? '',
    date: s.date,
    read: s.read,
    box: s.type,
    subId: s.subId ?? -1,
    deliveryStatus: s.deliveryStatus ?? null,
    deliveryTime: s.deliveryTime ?? null,
    deliveryDiag: s.deliveryDiag ?? null,
  };
}

/** Next exclusive `beforeDate` for newest-first paging; re-reads the boundary millisecond (duplicates are ignored). */
function nextCursor(prev: number, batch: DeviceSms[]): number {
  let oldest = Infinity;
  for (const s of batch) oldest = Math.min(oldest, s.date);
  let next = oldest + 1;
  if (prev !== 0 && next >= prev) next = oldest;
  return next;
}

let running: Promise<void> | null = null;
let again = false;

async function deviceSyncOnce(): Promise<void> {
  if (!smsAvailable() || !(await native.hasPermissions())) return;
  const overrides = await listOverrides();
  let newest = Number((await getSetting(K_NEWEST)) ?? 0);
  const fullDone = (await getSetting(K_FULL_DONE)) === '1';

  if (!fullDone) {
    setState({ phase: 'import', processed: 0, total: null, error: null });
    let cursor = Number((await getSetting(K_CURSOR)) ?? 0);
    let processed = 0;
    for (;;) {
      const batch = await native.getMessages({ sinceDate: 0, beforeDate: cursor, limit: BATCH });
      if (batch.length === 0) break;
      await ingest(batch.map(fromDevice).filter((x): x is Incoming => !!x), { overrides, autoNotify: false });
      for (const s of batch) newest = Math.max(newest, s.date);
      const next = nextCursor(cursor, batch);
      processed += batch.length;
      setState({ processed });
      await setSetting(K_NEWEST, String(newest));
      if (next === cursor || batch.length < BATCH) {
        cursor = next;
        break;
      }
      cursor = next;
      await setSetting(K_CURSOR, String(cursor));
      await yieldToUi();
    }
    await setSetting(K_FULL_DONE, '1');
    await setSetting(K_CURSOR, null);
  }

  setState({ phase: 'incremental', processed: 0, total: null });
  let before = 0;
  const since = Math.max(0, newest - 1);
  let maxSeen = newest;
  for (;;) {
    const batch = await native.getMessages({ sinceDate: since, beforeDate: before, limit: BATCH });
    if (batch.length === 0) break;
    await ingest(batch.map(fromDevice).filter((x): x is Incoming => !!x), { overrides, autoNotify: fullDone });
    for (const s of batch) maxSeen = Math.max(maxSeen, s.date);
    if (batch.length < BATCH) break;
    const next = nextCursor(before, batch);
    if (next === before) break;
    before = next;
    await yieldToUi();
  }
  if (maxSeen !== newest) await setSetting(K_NEWEST, String(maxSeen));
  if (fullDone) await reconcileRecent(overrides);
  await lookupContacts();
  await checkBudgetAlerts();
}

const RECONCILE = 300;

/**
 * Reconciles a recent device snapshot: compares IDs and mutable flags only, never re-analyses stored
 * messages, analyses only genuinely new rows, and removes local rows deleted elsewhere.
 */
export async function reconcileDeviceBatch(batch: DeviceSms[], overrides?: CategoryOverrides): Promise<{ inserted: number; deleted: number }> {
  const incoming = batch.map(fromDevice).filter((x): x is Incoming => !!x);
  const ov = overrides ?? (await listOverrides());
  const inserted = await ingest(incoming, { overrides: ov, autoNotify: false });
  if (batch.length === 0) return { inserted, deleted: 0 };
  const oldest = batch.reduce((mn, s) => Math.min(mn, s.date), Infinity);
  const present = new Set(batch.map((s) => s.id));
  const local = await db().getAllAsync<{ id: string; device_id: string; thread_key: string }>(
    `SELECT id, device_id, thread_key FROM messages WHERE source = 'device' AND date > ? AND box <> 'draft' AND device_id NOT LIKE 'local-%'`,
    oldest,
  );
  const gone = local.filter((r) => !present.has(r.device_id));
  if (gone.length > 0) {
    await write((d) => deleteLocalTx(d, gone));
    emit('messages', 'money', 'reminders', 'budgets');
  }
  return { inserted, deleted: gone.length };
}

/**
 * Incremental import only sees new messages. Read flags and deletions made elsewhere (the OTP
 * notification's Delete, another SMS app) are picked up by comparing ids and flags of the newest few hundred.
 */
async function reconcileRecent(overrides: CategoryOverrides): Promise<void> {
  const batch = await native.getMessages({ sinceDate: 0, beforeDate: 0, limit: RECONCILE });
  await reconcileDeviceBatch(batch, overrides);
}

const lookedUp = new Set<string>();

async function lookupContacts(): Promise<void> {
  const rows = await db().getAllAsync<{ key: string; address: string }>(
    `SELECT key, address FROM threads WHERE is_phone = 1 AND source = 'device' AND key NOT IN (SELECT key FROM contacts)`,
  );
  const todo = rows.filter((r) => !lookedUp.has(r.key));
  if (todo.length === 0) return;
  let added = 0;
  for (const part of chunk(todo, 200)) {
    const names = await native.lookupContacts(part.map((r) => r.address));
    await write(async (d) => {
      for (const r of part) {
        lookedUp.add(r.key);
        const name = names[r.address];
        if (name) {
          await d.runAsync('INSERT OR REPLACE INTO contacts (key, name) VALUES (?, ?)', r.key, name);
          added++;
        }
      }
    });
  }
  if (added > 0) emit('messages');
}

/** Adds a message the app just sent, so the chat shows it without waiting for the next sync. */
export async function recordSent(row: { id: string; threadId: string; address: string; date: number; subId: number }, body: string): Promise<void> {
  // LOCAL_PREFIX ids: the phone did not save the message, so this app keeps the only copy
  const local = row.id.startsWith(LOCAL_PREFIX);
  await ingest(
    [{ source: 'device', rawId: row.id, deviceThreadId: row.threadId || null, address: row.address, body, date: row.date, read: true, box: local ? 'sent' : 'outbox', subId: row.subId, deliveryStatus: local ? null : 'pending' }],
    { overrides: await listOverrides(), autoNotify: false },
  );
}

export const LOCAL_PREFIX = 'local-';

/**
 * Imports new device SMS. Safe to call often (on app start, on resume, on every received SMS): calls made
 * while a sync runs are folded into one follow-up run.
 */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      // Deliver new messages first so incoming/sent SMS never wait behind a parser upgrade.
      do {
        again = false;
        await deviceSyncOnce();
      } while (again);
      // Re-analyse stored messages strictly once after a parser update (no-op on normal syncs).
      let upgradeError: string | null = null;
      try {
        await upgradeParserIfNeeded();
      } catch (e) {
        console.warn('[pawket] upgrade failed', e);
        upgradeError = e instanceof Error ? e.message : String(e);
      }
      setState({ phase: 'idle', error: upgradeError, lastSyncAt: Date.now() });
    } catch (e) {
      console.warn('[pawket] sync failed', e);
      setState({ phase: 'idle', error: e instanceof Error ? e.message : String(e) });
    } finally {
      running = null;
      emit('sync');
    }
  })();
  return running;
}

/** Runs an exclusive job (demo load, rebuild, reanalyse) after any running sync. */
async function exclusive(phase: SyncPhase, job: () => Promise<void>): Promise<void> {
  while (running) await running.catch(() => undefined);
  running = (async () => {
    setState({ phase, processed: 0, total: null, error: null });
    try {
      await job();
      setState({ phase: 'idle', lastSyncAt: Date.now() });
    } catch (e) {
      console.warn(`[pawket] ${phase} failed`, e);
      setState({ phase: 'idle', error: e instanceof Error ? e.message : String(e) });
      throw e;
    } finally {
      running = null;
      emit('messages', 'money', 'reminders', 'budgets', 'sync', 'settings');
    }
  })();
  return running;
}

// ---------- demo data ----------

function loadSample(): RawSms[] {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const data = require('../../data/sample-sms.json') as RawSms[] | { messages: RawSms[] };
  return Array.isArray(data) ? data : data.messages;
}

export const K_DEMO = 'demo.loaded';

/** Loads data/sample-sms.json as demo rows (kept separate with 'demo:' keys, removable). */
export function loadDemoData(): Promise<void> {
  return exclusive('demo', async () => {
    const sample = loadSample();
    const overrides = await listOverrides();
    const newest = sample.reduce((mx, s) => Math.max(mx, s.date), 0);
    setState({ total: sample.length });
    let processed = 0;
    for (const part of chunk(sample, 250)) {
      const batch: Incoming[] = part.map((s) => ({
        source: 'demo',
        rawId: s.id,
        deviceThreadId: null,
        address: s.address,
        body: s.body,
        date: s.date,
        // the last two days of sample messages start unread so the badges have something to show
        read: s.date < newest - 2 * 86_400_000,
        box: 'inbox',
        subId: -1,
        deliveryStatus: null,
      }));
      await ingest(batch, { overrides, autoNotify: false });
      processed += part.length;
      setState({ processed });
      await yieldToUi();
    }
    await setSetting(K_DEMO, '1');
  });
}

export function removeDemoData(): Promise<void> {
  return exclusive('demo', async () => {
    await write(async (d) => {
      for (const table of ['messages', 'txns', 'accounts', 'reminders', 'threads', 'stated_balances', 'account_rules']) {
        await d.runAsync(`DELETE FROM ${table} WHERE source = 'demo'`);
      }
      await d.runAsync(`DELETE FROM txn_edits WHERE fp LIKE 'demo:%'`);
      await d.runAsync(`DELETE FROM account_state WHERE key LIKE 'demo:%'`);
      await d.runAsync(`DELETE FROM reminder_state WHERE key LIKE 'demo:%'`);
      await d.runAsync(`DELETE FROM blocked WHERE key LIKE 'demo:%'`);
    });
    await setSetting(K_DEMO, null);
  });
}

// ---------- rebuild / reanalyse ----------

/** Drops the device index (keeping every user edit) and imports the device store again. */
export async function rebuildFromSms(): Promise<void> {
  await exclusive('rebuild', async () => {
    await write(async (d) => {
      await d.runAsync(`DELETE FROM messages WHERE source = 'device' AND COALESCE(device_id, '') NOT LIKE 'local-%'`);
      for (const table of ['txns', 'accounts', 'reminders', 'threads', 'stated_balances']) {
        await d.runAsync(`DELETE FROM ${table} WHERE source = 'device'`);
      }
      await d.runAsync(`DELETE FROM settings WHERE key IN (?, ?, ?)`, K_FULL_DONE, K_CURSOR, K_NEWEST);
      const localThreads = await d.getAllAsync<{ thread_key: string }>(
        `SELECT DISTINCT thread_key FROM messages WHERE source = 'device' AND device_id LIKE 'local-%'`,
      );
      if (localThreads.length > 0) await refreshThreadsTx(localThreads.map((r) => r.thread_key));
    });
  });
  await syncNow();
  await pushBlockedToNative();
}

export interface RecalcAccountDiff {
  accountKey: string;
  label: string;
  kind: string;
  oldPaise: number | null;
  newPaise: number | null;
  changed: boolean;
}

export interface RecalcResult {
  scope: 'all' | 'account';
  processed: number;
  total: number;
  diffs: RecalcAccountDiff[];
  removedAdjustments: number;
}

function accountHeadlinePaise(b: { kind: string; balancePaise: number | null; outstandingPaise?: number | null } | undefined): number | null {
  if (!b) return null;
  if (b.kind === 'credit_card') return b.outstandingPaise ?? 0;
  return b.balancePaise ?? null;
}

/**
 * Deliberate user-triggered recalculation from stored SMS (never touches normal incremental sync).
 * - Preserves all messages (including `local-*` sent copies), `txn_edits`, cash entries, clubbing,
 *   custom names and overrides.
 * - Keeps user balance/outstanding adjustments unless `removeAdjustments` is explicitly true.
 * - Analyses outside the write transaction so the UI stays responsive, then commits atomically so
 *   an interruption leaves zero half-updated figures.
 * - When `accountKey` is provided, only that account (and its clubbed/linked keys) is updated;
 *   no other account's figures change.
 */
export async function recalculateAccounts(opts: {
  accountKey?: string | null;
  removeAdjustments?: boolean;
  onProgress?: (processed: number, total: number) => void;
} = {}): Promise<RecalcResult> {
  while (running) await running.catch(() => undefined);
  const scope: 'all' | 'account' = opts.accountKey ? 'account' : 'all';
  const removeAdj = !!opts.removeAdjustments;
  const overrides = await listOverrides();
  const beforeAccts = await listAccounts();
  const beforeBals = new Map((await accountBalances()).map((b) => [b.accountKey, b]));

  let targetGroup: Set<string> | null = null;
  let targetMsgs: Array<{
    id: string;
    fp: string;
    source: 'device' | 'demo';
    device_id: string | null;
    device_thread_id: string | null;
    address: string;
    body: string;
    date: number;
    read: number;
    box: string;
    sub_id: number;
    thread_key: string;
  }> = [];

  if (scope === 'account' && opts.accountKey) {
    const acc = await getAccount(opts.accountKey);
    const keys = acc ? [...new Set([acc.key, ...acc.mergedKeys, ...acc.linkedCards])] : [opts.accountKey];
    targetGroup = new Set(keys);
    const ph = keys.map(() => '?').join(',');
    const msgIds = new Set<string>();
    const txnMids = await db().getAllAsync<{ message_id: string | null }>(
      `SELECT DISTINCT message_id FROM txns
       WHERE source <> 'manual' AND message_id IS NOT NULL
         AND (account_key IN (${ph}) OR raw_account_key IN (${ph}))`,
      ...keys,
      ...keys,
    );
    for (const r of txnMids) if (r.message_id) msgIds.add(r.message_id);
    const stMids = await db().getAllAsync<{ message_id: string | null }>(
      `SELECT DISTINCT message_id FROM stated_balances
       WHERE message_id IS NOT NULL AND (account_key IN (${ph}) OR raw_account_key IN (${ph}))`,
      ...keys,
      ...keys,
    );
    for (const r of stMids) if (r.message_id) msgIds.add(r.message_id);

    const idList = [...msgIds];
    for (const part of chunk(idList, 400)) {
      const mph = part.map(() => '?').join(',');
      const rows = await db().getAllAsync<(typeof targetMsgs)[number]>(
        `SELECT id, fp, source, device_id, device_thread_id, address, body, date, read, box, sub_id, thread_key
         FROM messages WHERE id IN (${mph}) AND box = 'inbox' ORDER BY date DESC, id DESC`,
        ...part,
      );
      targetMsgs.push(...rows);
    }
  } else {
    targetMsgs = await db().getAllAsync<(typeof targetMsgs)[number]>(
      `SELECT id, fp, source, device_id, device_thread_id, address, body, date, read, box, sub_id, thread_key
       FROM messages WHERE box = 'inbox' ORDER BY date DESC, id DESC`,
    );
  }

  const total = targetMsgs.length;
  opts.onProgress?.(0, total);

  // Analyse completely outside SQLite write transaction so interruption never corrupts stored rows.
  const analysed: Array<{ r: (typeof targetMsgs)[number]; m: Incoming; a: Analysis }> = [];
  for (let i = 0; i < targetMsgs.length; i++) {
    const r = targetMsgs[i];
    const m: Incoming = {
      source: r.source,
      rawId: r.source === 'demo' ? r.id.slice(DEMO_PREFIX.length) : r.device_id ?? r.id,
      deviceThreadId: r.device_thread_id,
      address: r.address,
      body: r.body,
      date: r.date,
      read: r.read === 1,
      box: r.box,
      subId: r.sub_id,
      deliveryStatus: null,
    };
    analysed.push({ r, m, a: analyseSafe(m, overrides) });
    if (i % 50 === 49 || i === total - 1) {
      opts.onProgress?.(i + 1, total);
      await yieldToUi();
    }
  }

  let removedAdjustments = 0;

  await write(async (d) => {
    if (removeAdj) {
      if (targetGroup) {
        const keys = [...targetGroup];
        const ph = keys.map(() => '?').join(',');
        const r1 = await d.runAsync(
          `UPDATE audit_log SET kind = 'balance_removed', label = 'Balance adjustment removed', before_paise = after_paise, after_paise = NULL
           WHERE account_key IN (${ph}) AND kind IN ('balance_set', 'balance_update') AND after_paise IS NOT NULL`,
          ...keys,
        );
        const r2 = await d.runAsync(
          `UPDATE audit_log SET kind = 'outstanding_removed', label = 'Outstanding adjustment removed', before_paise = after_paise, after_paise = NULL
           WHERE account_key IN (${ph}) AND kind IN ('outstanding_set', 'outstanding_update') AND after_paise IS NOT NULL`,
          ...keys,
        );
        removedAdjustments = r1.changes + r2.changes;
        await d.runAsync(
          `UPDATE account_state SET user_balance_paise = NULL, user_balance_at = NULL, user_outstanding_paise = NULL, user_outstanding_at = NULL
           WHERE key IN (${ph})`,
          ...keys,
        );
      } else {
        const r1 = await d.runAsync(
          `UPDATE audit_log SET kind = 'balance_removed', label = 'Balance adjustment removed', before_paise = after_paise, after_paise = NULL
           WHERE kind IN ('balance_set', 'balance_update') AND after_paise IS NOT NULL`,
        );
        const r2 = await d.runAsync(
          `UPDATE audit_log SET kind = 'outstanding_removed', label = 'Outstanding adjustment removed', before_paise = after_paise, after_paise = NULL
           WHERE kind IN ('outstanding_set', 'outstanding_update') AND after_paise IS NOT NULL`,
        );
        removedAdjustments = r1.changes + r2.changes;
        await d.runAsync(
          `UPDATE account_state SET user_balance_paise = NULL, user_balance_at = NULL, user_outstanding_paise = NULL, user_outstanding_at = NULL`,
        );
      }
    }

    const newReminders: NewReminder[] = [];
    if (targetGroup) {
      const keys = [...targetGroup];
      const ph = keys.map(() => '?').join(',');
      // Clear only derived rows for this account group (never touch other accounts or manual cash!).
      await d.runAsync(
        `DELETE FROM txns WHERE source <> 'manual' AND (account_key IN (${ph}) OR raw_account_key IN (${ph}))`,
        ...keys,
        ...keys,
      );
      await d.runAsync(
        `DELETE FROM stated_balances WHERE account_key IN (${ph}) OR raw_account_key IN (${ph})`,
        ...keys,
        ...keys,
      );
      await d.runAsync(
        `UPDATE accounts SET balance_paise = NULL, balance_at = NULL, avail_limit_paise = NULL, limit_at = NULL, total_limit_paise = NULL
         WHERE key IN (${ph})`,
        ...keys,
      );
      for (const { r, m, a } of analysed) {
        const prefix = prefixFor(m.source);
        const txnKey = a.txn?.account ? prefix + a.txn.account.key : null;
        const balKey = a.balance?.account ? prefix + a.balance.account.key : null;
        // Guard: single-account recalculate must never create or alter unrelated accounts.
        const filtered: Analysis = {
          ...a,
          txn: a.txn && (!txnKey || targetGroup.has(txnKey)) ? a.txn : a.txn ? { ...a.txn, account: null } : null,
          balance: a.balance && balKey && targetGroup.has(balKey) ? a.balance : null,
          reminder: null,
        };
        if (filtered.txn || filtered.balance) {
          await deriveTx(d, m, r.id, r.fp, filtered, newReminders);
        }
      }
      // Keep clubbed/resolved account keys consistent for this group only.
      const primaryKey = opts.accountKey!;
      await d.runAsync(
        `UPDATE txns SET account_key = ? WHERE source <> 'manual' AND raw_account_key IN (${ph})`,
        primaryKey,
        ...keys,
      );
      await d.runAsync(
        `UPDATE stated_balances SET account_key = ? WHERE raw_account_key IN (${ph})`,
        primaryKey,
        ...keys,
      );
    } else {
      await d.runAsync(`DELETE FROM txns WHERE source <> 'manual'`);
      await d.runAsync('DELETE FROM stated_balances');
      await d.runAsync('DELETE FROM reminders');
      await d.runAsync(
        'UPDATE accounts SET balance_paise = NULL, balance_at = NULL, avail_limit_paise = NULL, limit_at = NULL, total_limit_paise = NULL',
      );
      for (const { r, m, a } of analysed) {
        await deriveTx(d, m, r.id, r.fp, a, newReminders);
      }
      await resolveAccountsTx(d);
    }
  });

  if (scope === 'all') await checkBudgetAlerts();

  const afterAccts = await listAccounts();
  const afterBals = new Map((await accountBalances()).map((b) => [b.accountKey, b]));
  const inspectKeys = targetGroup
    ? [opts.accountKey!]
    : [...new Set([...beforeAccts.map((a) => a.key), ...afterAccts.map((a) => a.key)])];

  const diffs: RecalcAccountDiff[] = inspectKeys.map((k) => {
    const a = afterAccts.find((x) => x.key === k) ?? beforeAccts.find((x) => x.key === k);
    const oldPaise = accountHeadlinePaise(beforeBals.get(k));
    const newPaise = accountHeadlinePaise(afterBals.get(k));
    const base = a ? a.displayName || a.issuer_name : k;
    const label = a?.last && a.last !== '0000' ? `${base} ••${a.last}` : base;
    return {
      accountKey: k,
      label,
      kind: a?.kind ?? 'bank',
      oldPaise,
      newPaise,
      changed: oldPaise !== newPaise,
    };
  });

  emit('money', 'budgets', 'reminders', 'activity');
  return { scope, processed: total, total, diffs, removedAdjustments };
}

/**
 * Re-runs the classifier over the messages already stored (after a restore or a classifier update).
 * Derived rows are regenerated; user edits are untouched.
 */
export function reanalyzeAll(): Promise<void> {
  return exclusive('reanalyze', reanalyzeJob);
}

async function reanalyzeJob(): Promise<void> {
  {
    const overrides = await listOverrides();
    const total = (await db().getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM messages'))?.n ?? 0;
    setState({ total });
    await write(async (d) => {
      await d.runAsync(`DELETE FROM txns WHERE source <> 'manual'`);
      await d.runAsync('DELETE FROM accounts');
      await d.runAsync('DELETE FROM reminders');
      await d.runAsync('DELETE FROM stated_balances');
    });
    let processed = 0;
    let cursor: { date: number; id: string } | null = null;
    for (;;) {
      const rows: {
        id: string;
        fp: string;
        source: 'device' | 'demo';
        device_id: string | null;
        device_thread_id: string | null;
        address: string;
        body: string;
        date: number;
        read: number;
        box: string;
        sub_id: number;
        thread_key: string;
      }[] = cursor
        ? await db().getAllAsync(
            `SELECT * FROM messages WHERE (date < ? OR (date = ? AND id < ?)) ORDER BY date DESC, id DESC LIMIT ?`,
            cursor.date,
            cursor.date,
            cursor.id,
            BATCH,
          )
        : await db().getAllAsync(`SELECT * FROM messages ORDER BY date DESC, id DESC LIMIT ?`, BATCH);
      if (rows.length === 0) break;
      const newReminders: NewReminder[] = [];
      const analysed: { r: (typeof rows)[number]; m: Incoming; a: Analysis }[] = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const m: Incoming = {
          source: r.source,
          rawId: r.source === 'demo' ? r.id.slice(DEMO_PREFIX.length) : r.device_id ?? r.id,
          deviceThreadId: r.device_thread_id,
          address: r.address,
          body: r.body,
          date: r.date,
          read: r.read === 1,
          box: r.box,
          subId: r.sub_id,
          deliveryStatus: null,
        };
        analysed.push({ r, m, a: analyseSafe(m, overrides) });
        if (i % 100 === 99) await yieldToUi();
      }
      await write(async (d) => {
        for (const { r, m, a } of analysed) {
          await d.runAsync(
            'UPDATE messages SET bucket = ?, type = ?, sender_name = ?, otp = ?, parsed_by = ?, confidence = ? WHERE id = ?',
            a.bucket,
            a.type,
            a.senderName || r.address,
            a.otp,
            a.parsedBy ?? null,
            a.confidence ?? null,
            r.id,
          );
          if (m.box === 'inbox') await deriveTx(d, m, r.id, r.fp, a, newReminders);
        }
        await refreshThreadsTx(rows.map((r) => r.thread_key));
        await resolveAccountsTx(d);
      });
      const lastRow = rows[rows.length - 1];
      cursor = { date: lastRow.date, id: lastRow.id };
      processed += rows.length;
      setState({ processed });
      await yieldToUi();
    }
    await setSetting(K_PARSER, String(PARSER_VERSION));
    await checkBudgetAlerts();
  }
}

const K_PARSER = 'parser.version';

/**
 * After an app update with a new parser (v1 -> v2 upgrade included), stored messages are analysed again
 * once so their accounts, balances and tabs follow the new rules. Fresh installs just record the version.
 */
async function upgradeParserIfNeeded(): Promise<void> {
  if ((await getSetting(K_PARSER)) === String(PARSER_VERSION)) return;
  const n = (await db().getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM messages'))?.n ?? 0;
  if (n === 0) {
    await setSetting(K_PARSER, String(PARSER_VERSION));
    return;
  }
  setState({ phase: 'reanalyze', processed: 0, total: n, error: null });
  await reanalyzeJob();
  emit('messages', 'money', 'reminders', 'budgets');
}

/**
 * Imports messages that did not come from the device reader (tests; future importers). Each message is
 * ingested like a device or demo row, then the account resolution pass runs.
 */
export async function importMessages(
  list: Array<RawSms & { box?: 'inbox' | 'sent' | 'outbox' | 'failed'; read?: boolean; threadId?: string; deliveryStatus?: 'none' | 'pending' | 'delivered' | 'failed' | null }>,
  source: 'device' | 'demo' = 'device',
): Promise<number> {
  const overrides = await listOverrides();
  return ingest(
    list.map((s) => ({
      source,
      rawId: s.id,
      deviceThreadId: s.threadId ?? null,
      address: s.address,
      body: s.body,
      date: s.date,
      read: s.read ?? true,
      box: s.box ?? 'inbox',
      subId: -1,
      deliveryStatus: s.deliveryStatus ?? null,
    })),
    { overrides, autoNotify: false },
  );
}

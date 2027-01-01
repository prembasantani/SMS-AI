/**
 * Queries and user mutations. User edits live in their own tables (txn_edits, category_overrides,
 * reminder_state, budgets, blocked, settings) so a re-sync or rebuild never loses them.
 */
import { CATEGORIES, normalizeCounterparty } from '../core';
import type { AccountKind, Bucket, Direction, MessageType, ReminderKind } from '../core/types';
import { chunk, db, placeholders, write, type Db } from './database';
import { emit } from './events';
import { hash32, threadKeyFor } from './keys';
import {
  alertsToFire,
  budgetProgress,
  CASH_ACCOUNT_KEY,
  formatPaise,
  monthRange,
  OVERALL_BUDGET,
  reminderNotifyAt,
  summarize,
  type Budget,
  type LedgerTxn,
} from './ledger';
import { AndroidOnlyError, native, smsAvailable } from './native';

// ---------- settings ----------

export async function getSetting(key: string): Promise<string | null> {
  const row = await db().getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string | null): Promise<void> {
  await write(async (d) => {
    if (value == null) await d.runAsync('DELETE FROM settings WHERE key = ?', key);
    else await d.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, value);
  }, { transaction: false });
  emit('settings');
}

// ---------- threads and messages ----------

export type ThreadFilter = 'all' | 'personal' | 'unknown' | 'otp' | 'delivery' | 'transaction' | 'spam' | 'unread';

export interface ThreadRow {
  key: string;
  source: string;
  address: string;
  name: string;
  contact_name: string | null;
  is_phone: number;
  bucket: Bucket;
  last_type: MessageType;
  last_date: number;
  last_body: string;
  last_otp: string | null;
  last_sub_id: number;
  unread: number;
  total: number;
  blocked: number;
}

const THREAD_SELECT = `
  SELECT t.*, COALESCE(c.name, t.sender_name) AS name, c.name AS contact_name,
    CASE WHEN b.key IS NULL THEN 0 ELSE 1 END AS blocked
  FROM threads t
  LEFT JOIN contacts c ON c.key = t.key
  LEFT JOIN blocked b ON b.key = t.key`;

const FILTER_SQL: Record<ThreadFilter, string> = {
  all: '1 = 1',
  personal: `t.is_phone = 1 AND (c.name IS NOT NULL OR t.last_type = 'personal')`,
  unknown: `(t.is_phone = 1 AND c.name IS NULL AND t.last_type <> 'personal') OR t.last_type = 'unknown'`,
  otp: 't.has_otp = 1',
  delivery: 't.has_delivery = 1',
  transaction: 't.has_txn = 1',
  spam: 't.has_spam = 1 OR b.key IS NOT NULL',
  unread: 't.unread > 0',
};

/** Tab list (filter 'all') or a filter across both tabs, as in the filter sheet. */
export async function listThreads(bucket: Bucket, filter: ThreadFilter): Promise<ThreadRow[]> {
  if (filter === 'all') {
    return db().getAllAsync<ThreadRow>(
      `${THREAD_SELECT} WHERE t.bucket = ? AND b.key IS NULL ORDER BY t.last_date DESC`,
      bucket,
    );
  }
  const blockedClause = filter === 'spam' ? '' : 'AND b.key IS NULL';
  return db().getAllAsync<ThreadRow>(
    `${THREAD_SELECT} WHERE (${FILTER_SQL[filter]}) ${blockedClause} ORDER BY t.last_date DESC`,
  );
}

export async function getThread(key: string): Promise<ThreadRow | null> {
  return db().getFirstAsync<ThreadRow>(`${THREAD_SELECT} WHERE t.key = ?`, key);
}

export async function unreadCounts(): Promise<{ important: number; promotional: number }> {
  const rows = await db().getAllAsync<{ bucket: Bucket; n: number }>(
    `SELECT t.bucket, COUNT(*) AS n FROM threads t LEFT JOIN blocked b ON b.key = t.key
     WHERE t.unread > 0 AND b.key IS NULL GROUP BY t.bucket`,
  );
  const out = { important: 0, promotional: 0 };
  for (const r of rows) out[r.bucket] = r.n;
  return out;
}

export interface MessageRow {
  id: string;
  fp: string;
  source: string;
  device_id: string | null;
  device_thread_id: string | null;
  thread_key: string;
  address: string;
  body: string;
  date: number;
  read: number;
  box: string;
  sub_id: number;
  bucket: Bucket;
  type: MessageType;
  sender_name: string;
  otp: string | null;
  txn_id: string | null;
  txn_direction: Direction | null;
  txn_amount: number | null;
  txn_cat: string | null;
  txn_acct: string | null;
  txn_excluded: number | null;
  txn_dup: string | null;
}

export async function listMessages(threadKey: string, limit: number): Promise<MessageRow[]> {
  return db().getAllAsync<MessageRow>(
    `SELECT m.*, v.id AS txn_id, v.direction AS txn_direction, v.amount_paise AS txn_amount, v.cat AS txn_cat,
        v.acct AS txn_acct, v.excluded AS txn_excluded, v.duplicate_of AS txn_dup
     FROM messages m LEFT JOIN v_txns v ON v.message_id = m.id
     WHERE m.thread_key = ? ORDER BY m.date DESC LIMIT ?`,
    threadKey,
    limit,
  );
}

export async function markThreadRead(key: string): Promise<void> {
  const threadIds = await db().getAllAsync<{ device_thread_id: string }>(
    `SELECT DISTINCT device_thread_id FROM messages
     WHERE thread_key = ? AND read = 0 AND device_thread_id IS NOT NULL`,
    key,
  );
  const changed = await write(async (d) => {
    const r = await d.runAsync('UPDATE messages SET read = 1 WHERE thread_key = ? AND read = 0', key);
    await d.runAsync('UPDATE threads SET unread = 0 WHERE key = ?', key);
    return r.changes;
  });
  for (const t of threadIds) void native.markThreadRead(t.device_thread_id);
  if (changed > 0) emit('messages');
}

export async function markAllRead(): Promise<void> {
  const threadIds = await db().getAllAsync<{ device_thread_id: string }>(
    `SELECT DISTINCT device_thread_id FROM messages WHERE read = 0 AND device_thread_id IS NOT NULL`,
  );
  await write(async (d) => {
    await d.runAsync('UPDATE messages SET read = 1 WHERE read = 0');
    await d.runAsync('UPDATE threads SET unread = 0 WHERE unread > 0');
  });
  for (const t of threadIds) void native.markThreadRead(t.device_thread_id);
  emit('messages');
}

/** Recomputes thread summaries for the given keys (and drops threads that have no messages left). */
export async function refreshThreadsTx(keys: string[]): Promise<void> {
  const d = db();
  for (const part of chunk([...new Set(keys)], 400)) {
    const ph = placeholders(part.length);
    await d.runAsync(
      `INSERT OR REPLACE INTO threads (key, source, address, sender_name, is_phone, bucket, last_type, last_date,
         last_body, last_otp, last_sub_id, unread, total, has_otp, has_txn, has_delivery, has_spam, has_unknown, has_personal)
       SELECT a.thread_key, a.source, l.address, COALESCE(li.sender_name, l.address),
         CASE WHEN length(REPLACE(a.thread_key, 'demo:', '')) >= 7
               AND REPLACE(a.thread_key, 'demo:', '') NOT GLOB '*[^0-9]*' THEN 1 ELSE 0 END,
         CASE WHEN a.imp > 0 THEN 'important' ELSE 'promotional' END,
         COALESCE(li.type, 'personal'), l.date, l.body, l.otp, l.sub_id, a.unread, a.total,
         a.has_otp, a.has_txn, a.has_delivery, a.has_spam, a.has_unknown, a.has_personal
       FROM (
         SELECT thread_key, MIN(source) AS source,
           SUM(CASE WHEN read = 0 AND box = 'inbox' THEN 1 ELSE 0 END) AS unread, COUNT(*) AS total,
           MAX(bucket = 'important') AS imp, MAX(type = 'otp') AS has_otp, MAX(type = 'transaction') AS has_txn,
           MAX(type = 'delivery') AS has_delivery, MAX(type = 'spam') AS has_spam,
           MAX(type = 'unknown') AS has_unknown, MAX(type = 'personal') AS has_personal
         FROM messages WHERE thread_key IN (${ph}) GROUP BY thread_key
       ) a
       JOIN messages l ON l.id = (SELECT x.id FROM messages x WHERE x.thread_key = a.thread_key ORDER BY x.date DESC LIMIT 1)
       LEFT JOIN messages li ON li.id = (
         SELECT y.id FROM messages y WHERE y.thread_key = a.thread_key AND y.box = 'inbox' ORDER BY y.date DESC LIMIT 1)`,
      ...part,
    );
    await d.runAsync(
      `DELETE FROM threads WHERE key IN (${ph}) AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.thread_key = threads.key)`,
      ...part,
    );
  }
}

export class NotDefaultAppError extends Error {
  constructor() {
    super('Set Khata as the default SMS app to delete messages');
    this.name = 'NotDefaultAppError';
  }
}

/**
 * Deletes messages from the system store (device rows) and the local index, together with the transactions
 * and reminders read from them. Demo rows are removed locally only.
 */
export async function deleteMessages(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const rows: { id: string; device_id: string | null; source: string; thread_key: string }[] = [];
  for (const part of chunk(ids, 400)) {
    rows.push(
      ...(await db().getAllAsync<{ id: string; device_id: string | null; source: string; thread_key: string }>(
        `SELECT id, device_id, source, thread_key FROM messages WHERE id IN (${placeholders(part.length)})`,
        ...part,
      )),
    );
  }
  const deviceIds = rows.filter((r) => r.source === 'device' && r.device_id).map((r) => r.device_id!);
  if (deviceIds.length > 0) {
    if (!smsAvailable()) throw new AndroidOnlyError('Deleting SMS');
    if (!(await native.isDefaultSmsApp())) throw new NotDefaultAppError();
    await native.deleteMessages(deviceIds);
  }
  await write((d) => deleteLocalTx(d, rows));
  emit('messages', 'money', 'reminders', 'budgets');
}

/** Removes messages from the index with the rows derived from them. Call inside write(). */
export async function deleteLocalTx(d: Db, rows: { id: string; thread_key: string }[]): Promise<void> {
  for (const part of chunk(rows.map((r) => r.id), 400)) {
    const ph = placeholders(part.length);
    await d.runAsync(`DELETE FROM txns WHERE message_id IN (${ph})`, ...part);
    await d.runAsync(`DELETE FROM reminders WHERE message_id IN (${ph})`, ...part);
    await d.runAsync(`DELETE FROM messages WHERE id IN (${ph})`, ...part);
  }
  await refreshThreadsTx(rows.map((r) => r.thread_key));
}

export async function deleteThread(key: string): Promise<void> {
  const ids = await db().getAllAsync<{ id: string }>('SELECT id FROM messages WHERE thread_key = ?', key);
  await deleteMessages(ids.map((r) => r.id));
}

// ---------- search ----------

export interface SearchHit {
  id: string;
  thread_key: string;
  name: string;
  body: string;
  date: number;
}

function likeArg(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export async function searchThreads(q: string): Promise<ThreadRow[]> {
  const like = likeArg(q.trim());
  return db().getAllAsync<ThreadRow>(
    `${THREAD_SELECT} WHERE COALESCE(c.name, t.sender_name) LIKE ? ESCAPE '\\' OR t.address LIKE ? ESCAPE '\\'
     ORDER BY t.last_date DESC LIMIT 20`,
    like,
    like,
  );
}

export async function searchMessages(q: string): Promise<SearchHit[]> {
  const like = likeArg(q.trim());
  return db().getAllAsync<SearchHit>(
    `SELECT m.id, m.thread_key, COALESCE(c.name, t.sender_name, m.address) AS name, m.body, m.date
     FROM messages m
     LEFT JOIN threads t ON t.key = m.thread_key
     LEFT JOIN contacts c ON c.key = m.thread_key
     WHERE m.body LIKE ? ESCAPE '\\'
     ORDER BY m.date DESC LIMIT 200`,
    like,
  );
}

// ---------- blocked ----------

export async function setBlocked(key: string, blocked: boolean): Promise<void> {
  await write(async (d) => {
    if (blocked) await d.runAsync('INSERT OR REPLACE INTO blocked (key, created_at) VALUES (?, ?)', key, Date.now());
    else await d.runAsync('DELETE FROM blocked WHERE key = ?', key);
  }, { transaction: false });
  await pushBlockedToNative();
  emit('blocked', 'messages');
}

export async function listBlocked(): Promise<ThreadRow[]> {
  return db().getAllAsync<ThreadRow>(
    `SELECT t.*, COALESCE(c.name, t.sender_name, b.key) AS name, c.name AS contact_name, 1 AS blocked
     FROM blocked b LEFT JOIN threads t ON t.key = b.key LEFT JOIN contacts c ON c.key = b.key
     ORDER BY b.created_at DESC`,
  );
}

/** Native side compares raw addresses, so send every address seen for each blocked sender, plus the key. */
export async function pushBlockedToNative(): Promise<void> {
  if (!smsAvailable()) return;
  const rows = await db().getAllAsync<{ a: string }>(
    `SELECT DISTINCT address AS a FROM messages WHERE thread_key IN (SELECT key FROM blocked) AND source = 'device'
     UNION SELECT key AS a FROM blocked WHERE key NOT LIKE 'demo:%'`,
  );
  await native.setBlockedSenders(rows.map((r) => r.a));
}

// ---------- money ----------

export interface AccountRow {
  key: string;
  source: string;
  issuer_id: string;
  issuer_name: string;
  kind: AccountKind;
  last: string;
  balance_paise: number | null;
  balance_at: number | null;
  avail_limit_paise: number | null;
  limit_at: number | null;
  first_seen: number;
  last_seen: number;
  txn_count: number;
}

export async function listAccounts(): Promise<AccountRow[]> {
  return db().getAllAsync<AccountRow>(
    `SELECT a.*, (SELECT COUNT(*) FROM v_txns v WHERE v.acct = a.key AND v.excluded = 0 AND v.duplicate_of IS NULL) AS txn_count
     FROM accounts a ORDER BY a.kind, a.last_seen DESC`,
  );
}

export async function getAccount(key: string): Promise<AccountRow | null> {
  return db().getFirstAsync<AccountRow>(`SELECT a.*, 0 AS txn_count FROM accounts a WHERE a.key = ?`, key);
}

export interface TxnRow {
  id: string;
  source: 'device' | 'demo' | 'manual';
  message_id: string | null;
  account_key: string | null;
  acct: string | null;
  direction: Direction;
  amount_paise: number;
  counterparty: string | null;
  counterparty_norm: string | null;
  category_id: string;
  cat: string;
  is_transfer: number;
  reference: string | null;
  balance_paise: number | null;
  avail_limit_paise: number | null;
  occurred_at: number;
  duplicate_of: string | null;
  excluded: number;
  note: string | null;
  body: string | null;
  sender_name: string | null;
  thread_key: string | null;
}

const TXN_SELECT = `
  SELECT v.*, m.body AS body, m.sender_name AS sender_name, m.thread_key AS thread_key
  FROM v_txns v LEFT JOIN messages m ON m.id = v.message_id`;

export function toLedger(r: {
  id: string;
  source: string;
  direction: Direction;
  amount_paise: number;
  cat: string;
  is_transfer: number;
  excluded: number;
  duplicate_of: string | null;
  acct: string | null;
  occurred_at: number;
  counterparty: string | null;
}): LedgerTxn {
  return {
    id: r.id,
    source: r.source as LedgerTxn['source'],
    direction: r.direction,
    amountPaise: r.amount_paise,
    categoryId: r.cat,
    isTransfer: r.is_transfer === 1,
    excluded: r.excluded === 1,
    duplicateOf: r.duplicate_of,
    accountKey: r.acct,
    occurredAt: r.occurred_at,
    counterparty: r.counterparty,
  };
}

export async function ledgerBetween(start: number, end: number): Promise<LedgerTxn[]> {
  const rows = await db().getAllAsync<TxnRow>(
    'SELECT * FROM v_txns WHERE occurred_at >= ? AND occurred_at < ?',
    start,
    end,
  );
  return rows.map(toLedger);
}

/** Time of the newest counted transaction, or null if there are none. */
export async function latestTxnAt(): Promise<number | null> {
  const r = await db().getFirstAsync<{ t: number | null }>(
    'SELECT MAX(occurred_at) AS t FROM v_txns WHERE excluded = 0 AND duplicate_of IS NULL',
  );
  return r?.t ?? null;
}

export async function statement(accountKey: string, limit: number): Promise<TxnRow[]> {
  return db().getAllAsync<TxnRow>(
    `${TXN_SELECT} WHERE v.acct = ? AND v.excluded = 0 AND v.duplicate_of IS NULL ORDER BY v.occurred_at DESC LIMIT ?`,
    accountKey,
    limit,
  );
}

export async function categoryTxns(categoryId: string, start: number, end: number): Promise<TxnRow[]> {
  return db().getAllAsync<TxnRow>(
    `${TXN_SELECT} WHERE v.cat = ? AND v.occurred_at >= ? AND v.occurred_at < ? AND v.excluded = 0
       AND v.duplicate_of IS NULL AND v.direction = 'debit' AND v.is_transfer = 0
     ORDER BY v.occurred_at DESC`,
    categoryId,
    start,
    end,
  );
}

export async function needsReview(): Promise<TxnRow[]> {
  return db().getAllAsync<TxnRow>(
    `${TXN_SELECT} WHERE v.acct IS NULL AND v.excluded = 0 AND v.duplicate_of IS NULL AND v.source <> 'manual'
     ORDER BY v.occurred_at DESC LIMIT 500`,
  );
}

export async function needsReviewCount(): Promise<number> {
  const r = await db().getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM v_txns v WHERE v.acct IS NULL AND v.excluded = 0 AND v.duplicate_of IS NULL AND v.source <> 'manual'`,
  );
  return r?.n ?? 0;
}

export async function getTxn(id: string): Promise<TxnRow | null> {
  return db().getFirstAsync<TxnRow>(`${TXN_SELECT} WHERE v.id = ?`, id);
}

async function upsertEdit(d: ReturnType<typeof db>, fp: string, field: 'category_id' | 'account_key' | 'excluded', value: string | number | null) {
  await d.runAsync(
    `INSERT INTO txn_edits (fp, ${field}, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(fp) DO UPDATE SET ${field} = excluded.${field}, updated_at = excluded.updated_at`,
    fp,
    value,
    Date.now(),
  );
}

/**
 * Changes a transaction's category. With `always`, the choice is remembered for the merchant or person:
 * it is passed to the classifier on future syncs and applied to their existing transactions now.
 */
export async function setTxnCategory(id: string, categoryId: string, always: boolean): Promise<void> {
  const t = await getTxn(id);
  if (!t) return;
  await write(async (d) => {
    if (t.source === 'manual') await d.runAsync('UPDATE txns SET category_id = ? WHERE id = ?', categoryId, id);
    else await upsertEdit(d, id, 'category_id', categoryId);
    const norm = t.counterparty_norm ?? (t.counterparty ? normalizeCounterparty(t.counterparty) : null);
    if (always && norm) {
      await d.runAsync(
        'INSERT OR REPLACE INTO category_overrides (counterparty, category_id) VALUES (?, ?)',
        norm,
        categoryId,
      );
      await d.runAsync(`UPDATE txns SET category_id = ? WHERE counterparty_norm = ? AND source <> 'manual'`, categoryId, norm);
    }
  });
  emit('money', 'budgets', 'messages');
  void checkBudgetAlerts();
}

export async function setTxnAccount(id: string, accountKey: string | null): Promise<void> {
  await write(async (d) => {
    await upsertEdit(d, id, 'account_key', accountKey);
  }, { transaction: false });
  emit('money', 'messages');
}

export async function setTxnExcluded(id: string, excluded: boolean): Promise<void> {
  await write(async (d) => {
    await upsertEdit(d, id, 'excluded', excluded ? 1 : 0);
  }, { transaction: false });
  emit('money', 'budgets', 'messages');
  void checkBudgetAlerts();
}

export async function listOverrides(): Promise<Record<string, string>> {
  const rows = await db().getAllAsync<{ counterparty: string; category_id: string }>('SELECT * FROM category_overrides');
  const out: Record<string, string> = {};
  for (const r of rows) out[r.counterparty] = r.category_id;
  return out;
}

export async function removeOverride(counterparty: string): Promise<void> {
  await write((d) => d.runAsync('DELETE FROM category_overrides WHERE counterparty = ?', counterparty), { transaction: false });
  emit('money');
}

// ---------- cash (manual only, rule 1) ----------

export interface CashInput {
  direction: Direction;
  amountPaise: number;
  categoryId: string;
  note: string;
  occurredAt: number;
}

function newId(): string {
  return `m:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export async function saveCash(input: CashInput, id?: string): Promise<string> {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) throw new Error('Amount must be more than zero');
  const txnId = id ?? newId();
  const note = input.note.trim() || null;
  await write((d) =>
    d.runAsync(
      `INSERT INTO txns (id, source, message_id, account_key, direction, amount_paise, counterparty, counterparty_norm,
         category_id, is_transfer, reference, balance_paise, avail_limit_paise, occurred_at, duplicate_of, note)
       VALUES (?, 'manual', NULL, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL, ?, NULL, ?)
       ON CONFLICT(id) DO UPDATE SET direction = excluded.direction, amount_paise = excluded.amount_paise,
         counterparty = excluded.counterparty, counterparty_norm = excluded.counterparty_norm,
         category_id = excluded.category_id, occurred_at = excluded.occurred_at, note = excluded.note`,
      txnId,
      CASH_ACCOUNT_KEY,
      input.direction,
      input.amountPaise,
      note,
      note ? normalizeCounterparty(note) : null,
      input.categoryId,
      input.occurredAt,
      note,
    ),
    { transaction: false },
  );
  emit('money', 'budgets');
  void checkBudgetAlerts();
  return txnId;
}

export async function deleteCash(id: string): Promise<void> {
  await write((d) => d.runAsync(`DELETE FROM txns WHERE id = ? AND source = 'manual'`, id), { transaction: false });
  emit('money', 'budgets');
}

// ---------- reminders ----------

export type ReminderStatus = 'done' | 'dismissed';

export interface ReminderRow {
  key: string;
  source: string;
  message_id: string | null;
  kind: ReminderKind;
  title: string;
  due_at: number | null;
  amount_paise: number | null;
  account_key: string | null;
  created_at: number;
  status: ReminderStatus | null;
  notify_at: number | null;
  issuer_name: string | null;
  last: string | null;
  thread_key: string | null;
}

export async function listReminders(): Promise<ReminderRow[]> {
  return db().getAllAsync<ReminderRow>(
    `SELECT r.*, s.status, s.notify_at, a.issuer_name, a.last, m.thread_key
     FROM reminders r
     LEFT JOIN reminder_state s ON s.key = r.key
     LEFT JOIN accounts a ON a.key = r.account_key
     LEFT JOIN messages m ON m.id = r.message_id
     ORDER BY CASE WHEN r.due_at IS NULL THEN 1 ELSE 0 END, r.due_at ASC, r.created_at DESC
     LIMIT 1000`,
  );
}

export function reminderNotificationId(key: string): string {
  return `rem-${hash32(key)}`;
}

export async function setReminderStatus(key: string, status: ReminderStatus | null): Promise<void> {
  await write((d) =>
    d.runAsync(
      `INSERT INTO reminder_state (key, status, notify_at) VALUES (?, ?, NULL)
       ON CONFLICT(key) DO UPDATE SET status = excluded.status, notify_at = CASE WHEN excluded.status IS NULL THEN notify_at ELSE NULL END`,
      key,
      status,
    ),
    { transaction: false },
  );
  if (status) await native.cancelNotification(reminderNotificationId(key));
  emit('reminders');
}

/** Schedules (or with `on=false` cancels) the native notification for a reminder. */
export async function setReminderNotify(r: ReminderRow, on: boolean, now = Date.now()): Promise<number | null> {
  const id = reminderNotificationId(r.key);
  let at: number | null = null;
  if (on) {
    at = reminderNotifyAt(r.kind, r.due_at, now);
    if (at == null) return null;
    const amount = r.amount_paise != null ? ` · ${formatPaise(r.amount_paise)}` : '';
    await native.scheduleNotification(id, at, r.title, `Due ${new Date(r.due_at!).toDateString()}${amount}`);
  } else {
    await native.cancelNotification(id);
  }
  await write((d) =>
    d.runAsync(
      `INSERT INTO reminder_state (key, status, notify_at) VALUES (?, NULL, ?)
       ON CONFLICT(key) DO UPDATE SET notify_at = excluded.notify_at`,
      r.key,
      at,
    ),
    { transaction: false },
  );
  emit('reminders');
  return at;
}

export async function upcomingReminderCount(now = Date.now()): Promise<number> {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const r = await db().getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM reminders r LEFT JOIN reminder_state s ON s.key = r.key
     WHERE s.status IS NULL AND r.due_at >= ?`,
    start.getTime(),
  );
  return r?.n ?? 0;
}

// ---------- budgets ----------

export async function listBudgets(): Promise<Budget[]> {
  const rows = await db().getAllAsync<{ id: string; limit_paise: number }>('SELECT * FROM budgets');
  return rows
    .map((r) => ({ id: r.id, limitPaise: r.limit_paise }))
    .sort((a, b) => (a.id === OVERALL_BUDGET ? -1 : b.id === OVERALL_BUDGET ? 1 : a.id.localeCompare(b.id)));
}

export async function setBudget(id: string, limitPaise: number | null): Promise<void> {
  await write(async (d) => {
    if (limitPaise == null || limitPaise <= 0) {
      await d.runAsync('DELETE FROM budgets WHERE id = ?', id);
    } else {
      await d.runAsync('INSERT OR REPLACE INTO budgets (id, limit_paise) VALUES (?, ?)', id, limitPaise);
    }
    // a changed limit re-arms this month's alerts
    await d.runAsync('DELETE FROM budget_alerts WHERE budget_id = ? AND month = ?', id, monthRange(Date.now()).key);
  });
  emit('budgets');
  void checkBudgetAlerts();
}

function categoryName(id: string): string {
  if (id === OVERALL_BUDGET) return 'Monthly budget';
  return CATEGORIES.find((c) => c.id === id)?.name ?? id;
}

let checkingBudgets: Promise<void> | null = null;

/** Sends each budget's 80% and 100% alert at most once per month (via the native notification API). */
export function checkBudgetAlerts(now = Date.now()): Promise<void> {
  if (checkingBudgets) return checkingBudgets;
  checkingBudgets = (async () => {
    try {
      const budgets = await listBudgets();
      if (budgets.length === 0) return;
      const range = monthRange(now);
      const summary = summarize(await ledgerBetween(range.start, range.end));
      const sentRows = await db().getAllAsync<{ budget_id: string; level: number }>(
        'SELECT budget_id, level FROM budget_alerts WHERE month = ?',
        range.key,
      );
      const sent = new Set(sentRows.map((r) => `${r.budget_id}:${r.level}`));
      const fire = alertsToFire(budgetProgress(budgets, summary), sent);
      for (const a of fire) {
        const name = categoryName(a.budgetId);
        const title = a.level === 100 ? `${name}: limit reached` : `${name}: 80% used`;
        const body = `${formatPaise(a.spentPaise, { decimals: false })} of ${formatPaise(a.limitPaise, { decimals: false })} spent this month`;
        await native.scheduleNotification(`budget-${a.budgetId}-${range.key}-${a.level}`, now, title, body);
        await write(async (d) => {
          for (const level of a.record) {
            await d.runAsync(
              'INSERT OR IGNORE INTO budget_alerts (budget_id, month, level) VALUES (?, ?, ?)',
              a.budgetId,
              range.key,
              level,
            );
          }
        });
      }
    } catch (e) {
      console.warn('[khata] budget check failed', e);
    } finally {
      checkingBudgets = null;
    }
  })();
  return checkingBudgets;
}

// ---------- compose helpers ----------

export async function phoneThreads(q: string): Promise<ThreadRow[]> {
  const like = likeArg(q.trim());
  return db().getAllAsync<ThreadRow>(
    `${THREAD_SELECT} WHERE t.is_phone = 1 AND (COALESCE(c.name, t.sender_name) LIKE ? ESCAPE '\\' OR t.address LIKE ? ESCAPE '\\')
     ORDER BY t.last_date DESC LIMIT 20`,
    like,
    like,
  );
}

/** Thread for a launch target: by the provider thread id, else by address. */
export async function findThreadKey(deviceThreadId: string | null, address: string | null): Promise<string | null> {
  if (deviceThreadId) {
    const r = await db().getFirstAsync<{ thread_key: string }>(
      'SELECT thread_key FROM messages WHERE device_thread_id = ? ORDER BY date DESC LIMIT 1',
      deviceThreadId,
    );
    if (r) return r.thread_key;
  }
  if (address) {
    const { key } = threadKeyFor(address);
    const r = await db().getFirstAsync<{ key: string }>('SELECT key FROM threads WHERE key = ?', key);
    if (r) return r.key;
  }
  return null;
}

export async function hasDemoData(): Promise<boolean> {
  const r = await db().getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM messages WHERE source = 'demo'`);
  return (r?.n ?? 0) > 0;
}

export async function messageCount(): Promise<number> {
  const r = await db().getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM messages');
  return r?.n ?? 0;
}

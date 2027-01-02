/**
 * Queries and user mutations. User edits live in their own tables (txn_edits, category_overrides,
 * reminder_state, budgets, blocked, settings) so a re-sync or rebuild never loses them.
 */
import { CATEGORIES, ISSUER_BY_ID, normalizeCounterparty, parseKey, type AccountMatch } from '../core';
import type { AccountKind, Bucket, Direction, MessageType, ReminderKind } from '../core/types';
import { resolveAccountsTx } from './identity';
import { chunk, db, placeholders, write, type Db } from './database';
import { emit } from './events';
import { DEMO_PREFIX, hash32, threadKeyFor } from './keys';
import {
  alertsToFire,
  budgetProgress,
  CASH_ACCOUNT_KEY,
  balanceAt,
  computeBalance,
  type Anchor,
  type RunningTxn,
  isSpend,
  formatPaise,
  monthRange,
  OVERALL_BUDGET,
  parseBudgetId,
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
  muted?: number;
  folder?: ThreadFolder | null;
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
  /** primary tab (v2); blocked threads are 'spam' */
  tab: InboxTab;
}

// ---------- tabs and groups (v2) ----------

export type InboxTab = 'personal' | 'transactions' | 'updates' | 'promotions' | 'spam' | `group:${string}`;
export type BaseTab = 'personal' | 'transactions' | 'updates' | 'promotions' | 'spam';
/** any rule matches */
export interface GroupRules {
  senders?: string[];
  keywords?: string[];
  types?: MessageType[];
}
export interface MessageGroup {
  id: string;
  name: string;
  icon: string;
  color: string;
  rules: GroupRules;
  order: number;
}

/**
 * Primary tab of a thread: phone numbers are Personal (saved or not) unless they only ever sent spam; a
 * sender with a transaction is Transactions; otherwise the latest received message decides (promotional ->
 * Promotions, spam -> Spam, OTP / delivery / service / reminder / unknown -> Updates). Blocked -> Spam.
 */
const TAB_SQL = `CASE
    WHEN b.key IS NOT NULL THEN 'spam'
    WHEN t.is_phone = 1 THEN CASE WHEN t.has_spam = 1 AND t.has_personal = 0 AND c.name IS NULL THEN 'spam' ELSE 'personal' END
    WHEN t.has_txn = 1 THEN 'transactions'
    WHEN t.last_type = 'spam' THEN 'spam'
    WHEN t.last_type = 'promotional' THEN 'promotions'
    ELSE 'updates'
  END`;

const THREAD_SELECT = `
  SELECT t.*, COALESCE(c.name, t.sender_name) AS name, c.name AS contact_name,
    CASE WHEN b.key IS NULL THEN 0 ELSE 1 END AS blocked, ${TAB_SQL} AS tab,
    COALESCE(ts.muted, 0) AS muted,
    CASE WHEN ts.deleted_at >= t.last_date THEN 'deleted' WHEN ts.archived_at >= t.last_date THEN 'archived' END AS folder
  FROM threads t
  LEFT JOIN thread_state ts ON ts.key = t.key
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
      `SELECT * FROM (${THREAD_SELECT} WHERE t.bucket = ? AND b.key IS NULL) WHERE folder IS NULL ORDER BY last_date DESC`,
      bucket,
    );
  }
  const blockedClause = filter === 'spam' ? '' : 'AND b.key IS NULL';
  return db().getAllAsync<ThreadRow>(
    `SELECT * FROM (${THREAD_SELECT} WHERE (${FILTER_SQL[filter]}) ${blockedClause}) WHERE folder IS NULL ORDER BY last_date DESC`,
  );
}

export async function getThread(key: string): Promise<ThreadRow | null> {
  return db().getFirstAsync<ThreadRow>(`${THREAD_SELECT} WHERE t.key = ?`, key);
}

export async function unreadCounts(): Promise<{ important: number; promotional: number }> {
  const rows = await db().getAllAsync<{ bucket: Bucket; n: number }>(
    `SELECT t.bucket, COUNT(*) AS n FROM threads t LEFT JOIN blocked b ON b.key = t.key
     LEFT JOIN thread_state ts ON ts.key = t.key
     WHERE t.unread > 0 AND b.key IS NULL
       AND COALESCE(ts.deleted_at, 0) < t.last_date AND COALESCE(ts.archived_at, 0) < t.last_date
     GROUP BY t.bucket`,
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
  /** v2: how the transaction's account was chosen, null if unassigned */
  txn_match: AccountMatch | null;
  /** 1 when the user picked the account themselves (then the 'auto' mark is hidden) */
  txn_acct_edited: number | null;
  parsed_by: string | null;
  confidence: string | null;
  /** v2: sent by the user (device store type sent / outbox / failed, or sent from the app) */
  isMine: boolean;
  /** v5: carrier delivery report state ('delivered' | 'pending' | 'failed' | 'none' | null). Never invented. */
  delivery_status: string | null;
  /** Epoch millis when a verified carrier status report confirmed delivery to phone. Null for older rows. */
  delivery_time: number | null;
  /** Per-attempt send/delivery callback diagnostic (JSON string). Null for older rows. */
  delivery_diag: string | null;
}

/** Device store types the user wrote. Drafts are never imported. */
const MINE_SQL = `CASE WHEN m.box IN ('sent', 'outbox', 'failed', 'queued') OR m.source = 'app' THEN 1 ELSE 0 END`;

export async function listMessages(threadKey: string, limit: number): Promise<MessageRow[]> {
  const rows = await db().getAllAsync<Omit<MessageRow, 'isMine'> & { is_mine: number }>(
    `SELECT m.*, v.id AS txn_id, v.direction AS txn_direction, v.amount_paise AS txn_amount, v.cat AS txn_cat,
        v.acct AS txn_acct, v.excluded AS txn_excluded, v.duplicate_of AS txn_dup, v.account_match AS txn_match, v.acct_edited AS txn_acct_edited,
        ${MINE_SQL} AS is_mine
     FROM messages m LEFT JOIN v_txns v ON v.message_id = m.id
     WHERE m.thread_key = ? ORDER BY m.date DESC LIMIT ?`,
    threadKey,
    limit,
  );
  return rows.map(({ is_mine, ...r }) => ({ ...r, isMine: is_mine === 1 }));
}

/**
 * Safely retries a FAILED or pending (outbox/queued) outgoing device SMS row without inserting
 * duplicates or touching Money/ledger data. Optional `subId` lets the user choose either SIM.
 */
export async function retryMessage(id: string, subId = -1): Promise<boolean> {
  const row = await db().getFirstAsync<{ id: string; source: string; device_id: string | null; thread_key: string; box: string; sub_id: number }>(
    'SELECT id, source, device_id, thread_key, box, sub_id FROM messages WHERE id = ?',
    id,
  );
  if (!row || row.source !== 'device' || !row.device_id) return false;
  if (row.box !== 'failed' && row.box !== 'outbox' && row.box !== 'queued') return false;
  if (!smsAvailable()) throw new AndroidOnlyError('Retrying SMS');
  const nextSub = subId >= 0 ? subId : row.sub_id;
  const ok = await native.retrySms(row.device_id, subId);
  if (!ok) return false;
  await write(async (d) => {
    await d.runAsync(
      `UPDATE messages
       SET box = 'outbox', delivery_status = 'pending', delivery_time = NULL, date = ?, sub_id = ?
       WHERE id = ? AND box IN ('failed', 'outbox', 'queued')`,
      Date.now(),
      nextSub,
      row.id,
    );
    await refreshThreadsTx([row.thread_key]);
  });
  emit('messages');
  return true;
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
    super('Set Pawket as the default SMS app to delete messages');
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
  const deviceIds = rows.filter((r) => r.source === 'device' && r.device_id && !r.device_id.startsWith('local-')).map((r) => r.device_id!);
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
    await d.runAsync(`DELETE FROM stated_balances WHERE message_id IN (${ph})`, ...part);
    await d.runAsync(`DELETE FROM messages WHERE id IN (${ph})`, ...part);
  }
  await refreshThreadsTx(rows.map((r) => r.thread_key));
  await resolveAccountsTx(d);
}

export async function deleteThread(key: string): Promise<void> {
  const ids = await db().getAllAsync<{ id: string }>('SELECT id FROM messages WHERE thread_key = ?', key);
  await deleteMessages(ids.map((r) => r.id));
}

export type ThreadFolder = 'archived' | 'deleted';

/** Marks the newest received message unread, here and in the phone's SMS store. */
export async function markThreadUnread(key: string): Promise<void> {
  const m = await db().getFirstAsync<{ id: string; device_id: string | null }>(
    `SELECT id, device_id FROM messages WHERE thread_key = ? AND box = 'inbox' ORDER BY date DESC LIMIT 1`,
    key,
  );
  if (!m) return;
  await write(async (d) => {
    await d.runAsync('UPDATE messages SET read = 0 WHERE id = ?', m.id);
    await refreshThreadsTx([key]);
  });
  if (m.device_id) await native.markMessageUnread(m.device_id);
  emit('messages');
}

/**
 * Archive or "delete" (move to Deleted): the chat is hidden, its messages and transactions stay. A newer
 * message brings the chat back. `null` restores it.
 */
export async function setThreadFolder(key: string, folder: ThreadFolder | null): Promise<void> {
  const t = await db().getFirstAsync<{ last_date: number }>('SELECT last_date FROM threads WHERE key = ?', key);
  const at = Math.max(Date.now(), t?.last_date ?? 0);
  await write((d) =>
    d.runAsync(
      `INSERT INTO thread_state (key, archived_at, deleted_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET archived_at = excluded.archived_at, deleted_at = excluded.deleted_at`,
      key,
      folder === 'archived' ? at : null,
      folder === 'deleted' ? at : null,
    ),
  );
  emit('messages');
}

export async function listFolder(folder: ThreadFolder): Promise<ThreadRow[]> {
  return db().getAllAsync<ThreadRow>(`SELECT * FROM (${THREAD_SELECT}) x WHERE x.folder = ? ORDER BY x.last_date DESC`, folder);
}

/** Muted senders stay in the inbox but never notify. */
export async function setMuted(key: string, muted: boolean): Promise<void> {
  await write((d) =>
    d.runAsync('INSERT INTO thread_state (key, muted) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET muted = excluded.muted', key, muted ? 1 : 0),
  );
  await pushBlockedToNative();
  emit('messages');
}

// ---------- search ----------

export interface SearchHit {
  id: string;
  thread_key: string;
  name: string;
  body: string;
  date: number;
  read?: number;
}

export interface SearchOptions {
  unreadOnly?: boolean;
  threadKey?: string | null;
  fromDate?: number | null;
  toDate?: number | null;
  limit?: number;
  offset?: number;
}

export interface SearchPage {
  items: SearchHit[];
  total: number;
  hasMore: boolean;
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
  const page = await searchMessagesPaged(q, { limit: 200, offset: 0 });
  return page.items;
}

/**
 * Filtered, paginated message search with no 200-message cap.
 * Supports empty query when scoped to a filter (unread, threadKey, date range).
 */
export async function searchMessagesPaged(q: string, opts: SearchOptions = {}): Promise<SearchPage> {
  const clauses: string[] = [];
  const args: (string | number)[] = [];
  const trimmed = q.trim();
  if (trimmed.length > 0) {
    clauses.push(`m.body LIKE ? ESCAPE '\\'`);
    args.push(likeArg(trimmed));
  }
  if (opts.unreadOnly) clauses.push('m.read = 0');
  if (opts.threadKey) {
    clauses.push('m.thread_key = ?');
    args.push(opts.threadKey);
  }
  if (opts.fromDate != null) {
    clauses.push('m.date >= ?');
    args.push(opts.fromDate);
  }
  if (opts.toDate != null) {
    clauses.push('m.date < ?');
    args.push(opts.toDate);
  }
  if (clauses.length === 0) return { items: [], total: 0, hasMore: false };
  const where = clauses.join(' AND ');
  const limit = Math.max(1, Math.min(200, Math.floor(opts.limit ?? 50)));
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));

  const [countRow, items] = await Promise.all([
    db().getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM messages m WHERE ${where}`, ...args),
    db().getAllAsync<SearchHit>(
      `SELECT m.id, m.thread_key, COALESCE(c.name, t.sender_name, m.address) AS name, m.body, m.date, m.read
       FROM messages m
       LEFT JOIN threads t ON t.key = m.thread_key
       LEFT JOIN contacts c ON c.key = m.thread_key
       WHERE ${where}
       ORDER BY m.date DESC LIMIT ? OFFSET ?`,
      ...args,
      limit,
      offset,
    ),
  ]);
  const total = countRow?.n ?? items.length;
  return { items, total, hasMore: offset + items.length < total };
}

/** Returns matching message IDs within a single conversation (newest first, matching FlatList order). */
export async function searchThreadMatches(threadKey: string, q: string): Promise<string[]> {
  const trimmed = q.trim();
  if (!trimmed) return [];
  const rows = await db().getAllAsync<{ id: string }>(
    `SELECT id FROM messages WHERE thread_key = ? AND body LIKE ? ESCAPE '\\' ORDER BY date DESC`,
    threadKey,
    likeArg(trimmed),
  );
  return rows.map((r) => r.id);
}

/** Computes how many newest messages in `threadKey` must be loaded to include `messageId`. */
export async function messageWindowForTarget(threadKey: string, messageId: string, minLimit = 100): Promise<number> {
  const target = await db().getFirstAsync<{ date: number }>(
    'SELECT date FROM messages WHERE thread_key = ? AND id = ?',
    threadKey,
    messageId,
  );
  if (!target) return minLimit;
  const row = await db().getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM messages WHERE thread_key = ? AND date >= ?',
    threadKey,
    target.date,
  );
  return Math.max(minLimit, (row?.n ?? 0) + 20);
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
    `SELECT t.*, COALESCE(c.name, t.sender_name, b.key) AS name, c.name AS contact_name, 1 AS blocked, 'spam' AS tab
     FROM blocked b LEFT JOIN threads t ON t.key = b.key LEFT JOIN contacts c ON c.key = b.key
     ORDER BY b.created_at DESC`,
  );
}

/** Native side compares raw addresses, so send every address seen for each blocked sender, plus the key. */
export async function pushBlockedToNative(): Promise<void> {
  if (!smsAvailable()) return;
  const muted = await db().getAllAsync<{ a: string }>(
    `SELECT DISTINCT address AS a FROM messages WHERE source = 'device' AND thread_key IN (SELECT key FROM thread_state WHERE muted = 1)`,
  );
  await native.setMutedSenders(muted.map((r) => r.a));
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
  /** v2: canonical key (equals key for every listed account) */
  resolved_key: string | null;
  total_limit_paise: number | null;
  /** v2: a debit card's bank account (auto-linked when the issuer has exactly one bank account) */
  linkedTo: string | null;
  /** v2: true when linkedTo was chosen automatically ("Linked automatically · Change") */
  linkAuto: boolean;
  /** v2: debit cards linked to this bank account (their transactions count for its balance and statement) */
  linkedCards: string[];
  /** v2: true for `issuer:debit_card:last` accounts */
  isDebitCard: boolean;
  /** v4: user-chosen display name for the account (e.g. after clubbing two accounts) */
  displayName: string | null;
  /** v4: accounts clubbed into this one (non-destructive; their txns & balances roll up here) */
  mergedSources: Array<{ key: string; issuerName: string; last: string }>;
  /** v4: keys of accounts clubbed into this one */
  mergedKeys: string[];
}

type AccountDbRow = Omit<AccountRow, 'linkedTo' | 'linkAuto' | 'linkedCards' | 'isDebitCard' | 'displayName' | 'mergedSources' | 'mergedKeys'> & {
  link_set: number | null;
  user_linked_to: string | null;
  display_name: string | null;
};

const unprefixed = (key: string) => (key.startsWith(DEMO_PREFIX) ? key.slice(DEMO_PREFIX.length) : key);
const keyKind = (key: string) => parseKey(unprefixed(key))?.kind ?? null;

function followMerge(key: string, merges: Map<string, string>): string {
  let cur = key;
  const seen = new Set<string>();
  while (merges.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    cur = merges.get(cur)!;
  }
  return cur;
}

/**
 * The user's clubbing plus the automatic rule: bank accounts whose numbers end in the same 3 digits are one
 * account, named after the one with the most transactions. Two different full numbers from the same bank
 * are never clubbed. A row pointing at itself means "keep separate" (written when the user unclubs).
 */
async function loadMergeMap(): Promise<Map<string, string>> {
  const rows = await db().getAllAsync<{ source_key: string; target_key: string }>('SELECT source_key, target_key FROM account_merges');
  const merges = new Map(rows.map((r) => [r.source_key, r.target_key]));
  // Self-merge rows mean "user separated this account": never auto-club it as source OR target later.
  const separated = new Set<string>();
  for (const r of rows) if (r.source_key === r.target_key) separated.add(r.source_key);

  const accounts = await db().getAllAsync<AccountDbRow>(`${ACCOUNT_SELECT} WHERE a.resolved_key = a.key`);
  const count = new Map(accounts.map((a) => [a.key, a.txn_count]));
  for (const [from] of merges) {
    const to = followMerge(from, merges);
    if (to !== from) count.set(to, (count.get(to) ?? 0) + (count.get(from) ?? 0));
  }
  const groups = new Map<string, AccountDbRow[]>();
  for (const a of accounts) {
    if (keyKind(a.key) !== 'bank' || a.last.length < 3 || merges.has(a.key) || separated.has(a.key)) continue;
    const id = `${a.source}|${a.last.slice(-3)}`;
    groups.set(id, [...(groups.get(id) ?? []), a]);
  }
  for (const group of groups.values()) {
    const [main, ...rest] = group.sort(
      (x, y) => count.get(y.key)! - count.get(x.key)! || y.last.length - x.last.length || y.last_seen - x.last_seen || x.key.localeCompare(y.key),
    );
    const members = [main];
    const conflicts = (a: AccountDbRow) => members.some((m) => m.issuer_id === a.issuer_id && m.last.length >= 4 && a.last.length >= 4 && m.last !== a.last);
    for (const a of rest) {
      if (conflicts(a)) continue;
      members.push(a);
      merges.set(a.key, main.key);
    }
  }
  return merges;
}

/** Adds debit-card links and resolves user-clubbed account merges (non-destructively). */
function withLinksAndMerges(rows: AccountDbRow[], merges: Map<string, string>): AccountRow[] {
  const byDbKey = new Map(rows.map((r) => [r.key, r]));
  const hidden = new Set<string>();
  const mergedInto = new Map<string, Array<{ key: string; issuerName: string; last: string; txnCount: number; lastSeen: number; firstSeen: number }>>();

  for (const r of rows) {
    if (!merges.has(r.key)) continue;
    const target = followMerge(r.key, merges);
    if (target === r.key || !byDbKey.has(target)) continue;
    hidden.add(r.key);
    const list = mergedInto.get(target) ?? [];
    list.push({ key: r.key, issuerName: r.issuer_name, last: r.last, txnCount: r.txn_count, lastSeen: r.last_seen, firstSeen: r.first_seen });
    mergedInto.set(target, list);
  }

  const visible = rows.filter((r) => !hidden.has(r.key));
  const banks = visible.filter((r) => keyKind(r.key) === 'bank');
  const out: AccountRow[] = visible.map(({ link_set, user_linked_to, display_name, ...r }) => {
    const isDebitCard = keyKind(r.key) === 'debit_card';
    const merged = mergedInto.get(r.key) ?? [];
    const effectiveUserLink = user_linked_to ? followMerge(user_linked_to, merges) : null;
    let linkedTo: string | null = null;
    let linkAuto = false;
    if (isDebitCard) {
      // a clubbed account also answers to the issuers folded into it
      const same = banks.filter(
        (b) =>
          b.source === r.source &&
          (b.issuer_id === r.issuer_id || (mergedInto.get(b.key) ?? []).some((m) => parseKey(unprefixed(m.key))?.issuerId === r.issuer_id)),
      );
      if (link_set === 1) linkedTo = effectiveUserLink && banks.some((b) => b.key === effectiveUserLink) ? effectiveUserLink : null;
      else if (same.length === 1) {
        linkedTo = same[0].key;
        linkAuto = true;
      }
    }
    const extraTxns = merged.reduce((s, m) => s + m.txnCount, 0);
    const lastSeen = Math.max(r.last_seen, ...merged.map((m) => m.lastSeen));
    const firstSeen = Math.min(r.first_seen, ...merged.map((m) => m.firstSeen));
    return {
      ...r,
      txn_count: r.txn_count + extraTxns,
      last_seen: lastSeen,
      first_seen: firstSeen,
      linkedTo,
      linkAuto,
      linkedCards: [],
      isDebitCard,
      displayName: display_name?.trim() || null,
      mergedSources: merged.map((m) => ({ key: m.key, issuerName: m.issuerName, last: m.last })),
      mergedKeys: merged.map((m) => m.key),
    };
  });
  const byKey = new Map(out.map((a) => [a.key, a]));
  for (const a of out) if (a.linkedTo) byKey.get(a.linkedTo)?.linkedCards.push(a.key);
  return out;
}

const ACCOUNT_SELECT = `
  SELECT a.*, s.link_set, s.linked_to AS user_linked_to, s.display_name,
    (SELECT COUNT(*) FROM v_txns v WHERE v.acct = a.key AND v.excluded = 0 AND v.duplicate_of IS NULL) AS txn_count
  FROM accounts a LEFT JOIN account_state s ON s.key = a.key`;

/** Accounts the user sees: short masks merged into their longer account, clubbed sources folded into their target. */
export async function listAccounts(): Promise<AccountRow[]> {
  const [rows, merges] = await Promise.all([
    db().getAllAsync<AccountDbRow>(`${ACCOUNT_SELECT} WHERE a.resolved_key = a.key ORDER BY a.kind, a.last_seen DESC`),
    loadMergeMap(),
  ]);
  return withLinksAndMerges(rows, merges);
}

export async function getAccount(key: string): Promise<AccountRow | null> {
  const [all, merges] = await Promise.all([listAccounts(), loadMergeMap()]);
  const effective = followMerge(key, merges);
  const listed = all.find((a) => a.key === effective || a.key === key || a.mergedKeys.includes(key));
  if (listed) return listed;
  const r = await db().getFirstAsync<AccountDbRow>(`${ACCOUNT_SELECT} WHERE a.key = ?`, effective);
  return r ? withLinksAndMerges([r], merges)[0] : null;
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
  /** v2 */
  raw_account_key: string | null;
  hint_issuer: string | null;
  hint_kind: string | null;
  hint_last: string | null;
  /** null when unassigned. Ignore it when acct_edited = 1 (the user picked the account). */
  account_match: AccountMatch | null;
  /** 1 when the user picked the account for this transaction */
  acct_edited: number;
  unassigned_reason: string | null;
  parsed_by: string | null;
  confidence: string | null;
  total_limit_paise: number | null;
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

/** An account's statement; includes clubbed accounts and linked debit cards. */
export async function statement(accountKey: string, limit: number): Promise<TxnRow[]> {
  const acc = await getAccount(accountKey);
  const keys = acc ? [...new Set([acc.key, ...acc.mergedKeys, ...acc.linkedCards])] : [accountKey];
  return db().getAllAsync<TxnRow>(
    `${TXN_SELECT} WHERE v.acct IN (${placeholders(keys.length)}) AND v.excluded = 0 AND v.duplicate_of IS NULL
     ORDER BY v.occurred_at DESC LIMIT ?`,
    ...keys,
    limit,
  );
}

/** An account's transactions for a specific time window (month), newest first. Includes clubbed accounts and linked debit cards. */
export async function statementBetween(accountKey: string, start: number, end: number, limit = 500): Promise<TxnRow[]> {
  const acc = await getAccount(accountKey);
  const keys = acc ? [...new Set([acc.key, ...acc.mergedKeys, ...acc.linkedCards])] : [accountKey];
  return db().getAllAsync<TxnRow>(
    `${TXN_SELECT} WHERE v.acct IN (${placeholders(keys.length)}) AND v.occurred_at >= ? AND v.occurred_at < ?
       AND v.excluded = 0 AND v.duplicate_of IS NULL
     ORDER BY v.occurred_at DESC LIMIT ?`,
    ...keys,
    start,
    end,
    limit,
  );
}

/** All counted transactions for an account (including clubbed accounts and linked debit cards) for opening/closing balance calculation. */
export async function accountAllTxns(accountKey: string): Promise<TxnRow[]> {
  const acc = await getAccount(accountKey);
  const keys = acc ? [...new Set([acc.key, ...acc.mergedKeys, ...acc.linkedCards])] : [accountKey];
  return db().getAllAsync<TxnRow>(
    `${TXN_SELECT} WHERE v.acct IN (${placeholders(keys.length)}) AND v.excluded = 0 AND v.duplicate_of IS NULL
     ORDER BY v.occurred_at ASC`,
    ...keys,
  );
}

export type AuditKind =
  | 'balance_set'
  | 'balance_update'
  | 'balance_clear'
  | 'balance_removed'
  | 'outstanding_set'
  | 'outstanding_update'
  | 'outstanding_clear'
  | 'outstanding_removed'
  | 'txn_category'
  | 'txn_account'
  | 'txn_excluded'
  | 'cash_create'
  | 'cash_edit'
  | 'cash_delete';

/** True only for user-entered balance/limit/outstanding adjustments that can be deleted. */
export function isDeletableAdjustment(row: { kind: string; after_paise: number | null }): boolean {
  return (
    row.after_paise != null &&
    (row.kind === 'balance_set' ||
      row.kind === 'balance_update' ||
      row.kind === 'outstanding_set' ||
      row.kind === 'outstanding_update')
  );
}

export interface AuditRow {
  id: string;
  source: string;
  kind: AuditKind;
  account_key: string | null;
  txn_id: string | null;
  label: string;
  before_text: string | null;
  after_text: string | null;
  before_paise: number | null;
  after_paise: number | null;
  created_at: number;
}

function newAuditId(): string {
  return `a:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

async function appendAuditTx(
  d: Db,
  entry: {
    source?: string;
    kind: AuditKind;
    accountKey: string | null;
    txnId?: string | null;
    label: string;
    beforeText?: string | null;
    afterText?: string | null;
    beforePaise?: number | null;
    afterPaise?: number | null;
    createdAt?: number;
  },
): Promise<void> {
  await d.runAsync(
    `INSERT INTO audit_log (id, source, kind, account_key, txn_id, label, before_text, after_text, before_paise, after_paise, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newAuditId(),
    entry.source ?? 'user',
    entry.kind,
    entry.accountKey,
    entry.txnId ?? null,
    entry.label,
    entry.beforeText ?? null,
    entry.afterText ?? null,
    entry.beforePaise ?? null,
    entry.afterPaise ?? null,
    entry.createdAt ?? Date.now(),
  );
}

/**
 * Append-only local activity & edit history for an account (including clubbed/merged keys).
 * Audit rows are never inferred from SMS imports and never affect balances, budgets, or totals.
 */
export async function listAuditForAccount(accountKey: string, limit = 100): Promise<AuditRow[]> {
  if (accountKey === CASH_ACCOUNT_KEY) {
    return db().getAllAsync<AuditRow>(
      `SELECT * FROM audit_log WHERE account_key = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
      CASH_ACCOUNT_KEY,
      limit,
    );
  }
  const acc = await getAccount(accountKey);
  const keys = acc ? [...new Set([acc.key, ...acc.mergedKeys, ...acc.linkedCards])] : [accountKey];
  return db().getAllAsync<AuditRow>(
    `SELECT * FROM audit_log WHERE account_key IN (${placeholders(keys.length)}) ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    ...keys,
    limit,
  );
}

/** Batch-save multiple edits from TxnSheet in one transaction and emit once. */
export async function saveTxnEdits(
  id: string,
  changes: {
    categoryId?: string;
    always?: boolean;
    accountKey?: string | null;
    accountChanged?: boolean;
    excluded?: boolean;
  },
): Promise<void> {
  const t = await getTxn(id);
  if (!t) return;
  let touchedBudgets = false;
  let wroteAudit = false;
  const effectiveAcct = changes.accountChanged ? (changes.accountKey ?? null) : (t.acct ?? null);
  const who = t.counterparty ?? t.note ?? (t.direction === 'debit' ? 'Payment' : 'Received');
  await write(async (d) => {
    if (changes.categoryId !== undefined) {
      touchedBudgets = true;
      if (t.source === 'manual') await d.runAsync('UPDATE txns SET category_id = ? WHERE id = ?', changes.categoryId, id);
      else await upsertEdit(d, id, 'category_id', changes.categoryId);
      if (changes.categoryId !== t.cat) {
        wroteAudit = true;
        await appendAuditTx(d, {
          kind: 'txn_category',
          accountKey: effectiveAcct,
          txnId: id,
          label: `Category changed: ${who}`,
          beforeText: t.cat,
          afterText: changes.categoryId,
        });
      }
      const norm = t.counterparty_norm ?? (t.counterparty ? normalizeCounterparty(t.counterparty) : null);
      if (changes.always && norm) {
        await d.runAsync(
          'INSERT OR REPLACE INTO category_overrides (counterparty, category_id) VALUES (?, ?)',
          norm,
          changes.categoryId,
        );
        await d.runAsync(`UPDATE txns SET category_id = ? WHERE counterparty_norm = ? AND source <> 'manual'`, changes.categoryId, norm);
      }
    }
    if (changes.accountChanged) {
      const accountKey = changes.accountKey ?? null;
      await upsertEdit(d, id, 'account_key', accountKey);
      if (accountKey !== (t.acct ?? null)) {
        wroteAudit = true;
        await appendAuditTx(d, {
          kind: 'txn_account',
          accountKey: accountKey ?? t.acct ?? null,
          txnId: id,
          label: `Account changed: ${who}`,
          beforeText: t.acct ?? 'Unassigned',
          afterText: accountKey ?? 'Unassigned',
        });
      }
      if (accountKey && t.acct == null && t.source !== 'manual' && t.hint_issuer && t.hint_kind) {
        await d.runAsync(
          `INSERT OR REPLACE INTO account_rules (id, source, issuer_id, kind, last, account_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          `${t.source}|${t.hint_issuer}|${t.hint_kind}|${t.hint_last ?? ''}`,
          t.source,
          t.hint_issuer,
          t.hint_kind,
          t.hint_last ?? '',
          accountKey,
          Date.now(),
        );
        await resolveAccountsTx(d);
      }
    }
    if (changes.excluded !== undefined) {
      touchedBudgets = true;
      await upsertEdit(d, id, 'excluded', changes.excluded ? 1 : 0);
      if (changes.excluded !== (t.excluded === 1)) {
        wroteAudit = true;
        await appendAuditTx(d, {
          kind: 'txn_excluded',
          accountKey: effectiveAcct,
          txnId: id,
          label: changes.excluded ? `Excluded from totals: ${who}` : `Included in totals: ${who}`,
          beforeText: t.excluded === 1 ? 'Excluded' : 'Included',
          afterText: changes.excluded ? 'Excluded' : 'Included',
        });
      }
    }
  });
  if (touchedBudgets) {
    if (wroteAudit) emit('money', 'budgets', 'messages', 'activity');
    else emit('money', 'budgets', 'messages');
    void checkBudgetAlerts();
  } else {
    if (wroteAudit) emit('money', 'messages', 'activity');
    else emit('money', 'messages');
  }
}

export async function categoryTxns(categoryId: string, start: number, end: number): Promise<TxnRow[]> {
  return db().getAllAsync<TxnRow>(
    `${TXN_SELECT} WHERE v.cat = ? AND v.occurred_at >= ? AND v.occurred_at < ? AND v.excluded = 0
       AND v.duplicate_of IS NULL AND v.direction = 'debit' AND v.is_transfer = 0
       AND v.cat NOT IN ('transfer', 'cash_withdrawal')
     ORDER BY v.occurred_at DESC`,
    categoryId,
    start,
    end,
  );
}

/**
 * Every payment that contributes to Spend in [start, end), matching `isSpend()` identically so
 * any period's displayed total strictly equals the sum of the payments listed under it.
 */
export async function spendTxns(
  start: number,
  end: number,
  opts: { accountKeys?: string[] | null; categoryId?: string | null; merchantKey?: string | null; limit?: number } = {},
): Promise<TxnRow[]> {
  const where = [
    'v.occurred_at >= ?',
    'v.occurred_at < ?',
    'v.excluded = 0',
    'v.duplicate_of IS NULL',
    "v.direction = 'debit'",
    'v.is_transfer = 0',
    "v.cat NOT IN ('transfer', 'cash_withdrawal')",
  ];
  const args: (string | number)[] = [start, end];
  if (opts.accountKeys && opts.accountKeys.length > 0) {
    where.push(`v.acct IN (${placeholders(opts.accountKeys.length)})`);
    args.push(...opts.accountKeys);
  }
  if (opts.categoryId) {
    where.push('v.cat = ?');
    args.push(opts.categoryId);
  }
  const rows = await db().getAllAsync<TxnRow>(
    `${TXN_SELECT} WHERE ${where.join(' AND ')} ORDER BY v.occurred_at DESC LIMIT ?`,
    ...args,
    opts.limit ?? 1000,
  );
  if (!opts.merchantKey) return rows;
  return rows.filter((r) => {
    const raw = (r.counterparty ?? '').trim();
    const key = raw ? normalizeCounterparty(raw) : 'unknown';
    return (key || 'unknown') === opts.merchantKey;
  });
}

/**
 * v2 "Unassigned": transactions that the final resolution pass could not attach to an account
 * (unassigned_reason says why). Shown as a quiet row at the end of Money; the owner fixes them by hand.
 */
export async function unassigned(): Promise<TxnRow[]> {
  return db().getAllAsync<TxnRow>(
    `${TXN_SELECT} WHERE v.acct IS NULL AND v.excluded = 0 AND v.duplicate_of IS NULL AND v.source <> 'manual'
     ORDER BY v.occurred_at DESC LIMIT 500`,
  );
}

export async function unassignedCount(): Promise<number> {
  const r = await db().getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM v_txns v WHERE v.acct IS NULL AND v.excluded = 0 AND v.duplicate_of IS NULL AND v.source <> 'manual'`,
  );
  return r?.n ?? 0;
}

/** @deprecated v1 name; same as unassigned(). */
export const needsReview = unassigned;
/** @deprecated v1 name; same as unassignedCount(). */
export const needsReviewCount = unassignedCount;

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
  const who = t.counterparty ?? t.note ?? (t.direction === 'debit' ? 'Payment' : 'Received');
  await write(async (d) => {
    if (t.source === 'manual') await d.runAsync('UPDATE txns SET category_id = ? WHERE id = ?', categoryId, id);
    else await upsertEdit(d, id, 'category_id', categoryId);
    if (categoryId !== t.cat) {
      await appendAuditTx(d, {
        kind: 'txn_category',
        accountKey: t.acct ?? null,
        txnId: id,
        label: `Category changed: ${who}`,
        beforeText: t.cat,
        afterText: categoryId,
      });
    }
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
  emit('money', 'budgets', 'messages', 'activity');
  void checkBudgetAlerts();
}

/**
 * Sets a transaction's account. When the transaction was unassigned and the text named an issuer / kind /
 * digits, the choice is also remembered as a learned mapping and applied to every other message with the
 * same hint, now and in future imports (listAccountRules / removeAccountRule).
 */
export async function setTxnAccount(id: string, accountKey: string | null): Promise<void> {
  const t = await getTxn(id);
  const who = t ? (t.counterparty ?? t.note ?? (t.direction === 'debit' ? 'Payment' : 'Received')) : id;
  await write(async (d) => {
    await upsertEdit(d, id, 'account_key', accountKey);
    if (t && accountKey !== (t.acct ?? null)) {
      await appendAuditTx(d, {
        kind: 'txn_account',
        accountKey: accountKey ?? t.acct ?? null,
        txnId: id,
        label: `Account changed: ${who}`,
        beforeText: t.acct ?? 'Unassigned',
        afterText: accountKey ?? 'Unassigned',
      });
    }
    if (accountKey && t && t.acct == null && t.source !== 'manual' && t.hint_issuer && t.hint_kind) {
      await d.runAsync(
        `INSERT OR REPLACE INTO account_rules (id, source, issuer_id, kind, last, account_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        `${t.source}|${t.hint_issuer}|${t.hint_kind}|${t.hint_last ?? ''}`,
        t.source,
        t.hint_issuer,
        t.hint_kind,
        t.hint_last ?? '',
        accountKey,
        Date.now(),
      );
      await resolveAccountsTx(d);
    }
  });
  emit('money', 'messages', 'activity');
}

export async function setTxnExcluded(id: string, excluded: boolean): Promise<void> {
  const t = await getTxn(id);
  const who = t ? (t.counterparty ?? t.note ?? (t.direction === 'debit' ? 'Payment' : 'Received')) : id;
  await write(async (d) => {
    await upsertEdit(d, id, 'excluded', excluded ? 1 : 0);
    if (t && excluded !== (t.excluded === 1)) {
      await appendAuditTx(d, {
        kind: 'txn_excluded',
        accountKey: t.acct ?? null,
        txnId: id,
        label: excluded ? `Excluded from totals: ${who}` : `Included in totals: ${who}`,
        beforeText: t.excluded === 1 ? 'Excluded' : 'Included',
        afterText: excluded ? 'Excluded' : 'Included',
      });
    }
  });
  emit('money', 'budgets', 'messages', 'activity');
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

// ---------- manual entries (Cash, bank, credit card, wallet) ----------

export interface CashInput {
  direction: Direction;
  amountPaise: number;
  categoryId: string;
  note: string;
  occurredAt: number;
  /** Account key (defaults to 'cash' so existing cash entry callers keep working). */
  accountKey?: string;
}

export interface ManualMatchPrompt {
  smsTxnId: string;
  manualTxnId: string;
  accountKey: string;
  amountPaise: number;
  direction: Direction;
  occurredAt: number;
}

export const K_MANUAL_MATCHES = 'manual.match_prompts';

export async function listPendingManualMatches(): Promise<ManualMatchPrompt[]> {
  const raw = await getSetting(K_MANUAL_MATCHES);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as ManualMatchPrompt[]) : [];
  } catch {
    return [];
  }
}

export async function resolveManualMatch(
  smsTxnId: string,
  manualTxnId: string,
  action: 'keep_both' | 'remove_manual',
): Promise<void> {
  const list = await listPendingManualMatches();
  const next = list.filter((p) => !(p.smsTxnId === smsTxnId && p.manualTxnId === manualTxnId));
  if (action === 'remove_manual') {
    await deleteCash(manualTxnId);
  }
  await setSetting(K_MANUAL_MATCHES, next.length ? JSON.stringify(next) : null);
  emit('money', 'budgets', 'activity');
}

function newId(): string {
  return `m:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Adds or updates a manual entry on Cash, a bank account, a credit card or a wallet.
 * Rejects future dates/times. Changing the account updates both accounts and records History on both.
 */
export async function saveCash(input: CashInput, id?: string): Promise<string> {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) throw new Error('Amount must be more than zero');
  if (input.occurredAt > Date.now() + 60_000) throw new Error('Future date or time is not allowed');
  const existing = id ? await getTxn(id) : null;
  const txnId = id ?? newId();
  const note = input.note.trim() || null;
  const rawTargetKey = input.accountKey?.trim() || existing?.account_key || CASH_ACCOUNT_KEY;
  const targetKey = rawTargetKey === CASH_ACCOUNT_KEY ? CASH_ACCOUNT_KEY : followMerge(rawTargetKey, await loadMergeMap());
  const oldKey = existing?.account_key ?? null;
  const accountChanged = !!existing && oldKey !== null && oldKey !== targetKey;
  const isCash = targetKey === CASH_ACCOUNT_KEY;

  await write(async (d) => {
    await d.runAsync(
      `INSERT INTO txns (id, source, message_id, account_key, direction, amount_paise, counterparty, counterparty_norm,
         category_id, is_transfer, reference, balance_paise, avail_limit_paise, occurred_at, duplicate_of, note)
       VALUES (?, 'manual', NULL, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL, ?, NULL, ?)
       ON CONFLICT(id) DO UPDATE SET account_key = excluded.account_key, direction = excluded.direction,
         amount_paise = excluded.amount_paise, counterparty = excluded.counterparty,
         counterparty_norm = excluded.counterparty_norm, category_id = excluded.category_id,
         occurred_at = excluded.occurred_at, note = excluded.note`,
      txnId,
      targetKey,
      input.direction,
      input.amountPaise,
      note,
      note ? normalizeCounterparty(note) : null,
      input.categoryId,
      input.occurredAt,
      note,
    );
    const kindPrefix = isCash ? 'Cash entry' : 'Manual entry';
    await appendAuditTx(d, {
      kind: existing ? 'cash_edit' : 'cash_create',
      accountKey: targetKey,
      txnId,
      label: existing
        ? `${kindPrefix} edited${note ? `: ${note}` : ''}`
        : `${kindPrefix} added${note ? `: ${note}` : ''}`,
      beforeText: existing ? `${existing.direction} · ${existing.cat}${accountChanged ? ` · from ${oldKey}` : ''}` : null,
      afterText: `${input.direction} · ${input.categoryId}`,
      beforePaise: existing ? existing.amount_paise : null,
      afterPaise: input.amountPaise,
    });
    if (accountChanged && oldKey) {
      await appendAuditTx(d, {
        kind: 'cash_edit',
        accountKey: oldKey,
        txnId,
        label: `${oldKey === CASH_ACCOUNT_KEY ? 'Cash entry' : 'Manual entry'} moved out${note ? `: ${note}` : ''}`,
        beforeText: oldKey,
        afterText: targetKey,
        beforePaise: existing!.amount_paise,
        afterPaise: null,
      });
    }
  });
  emit('money', 'budgets', 'activity');
  void checkBudgetAlerts();
  return txnId;
}

export const saveManualEntry = saveCash;

export async function deleteCash(id: string): Promise<void> {
  const existing = await getTxn(id);
  const acctKey = existing?.account_key ?? CASH_ACCOUNT_KEY;
  const isCash = acctKey === CASH_ACCOUNT_KEY;
  await write(async (d) => {
    await d.runAsync(`DELETE FROM txns WHERE id = ? AND source = 'manual'`, id);
    if (existing && existing.source === 'manual') {
      await appendAuditTx(d, {
        kind: 'cash_delete',
        accountKey: acctKey,
        txnId: id,
        label: `${isCash ? 'Cash entry' : 'Manual entry'} deleted${existing.note ? `: ${existing.note}` : ''}`,
        beforeText: `${existing.direction} · ${existing.cat}`,
        afterText: null,
        beforePaise: existing.amount_paise,
        afterPaise: null,
      });
    }
  });
  emit('money', 'budgets', 'activity');
}

export const deleteManualEntry = deleteCash;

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

function budgetLabel(id: string, accounts: AccountRow[]): string {
  const p = parseBudgetId(id);
  if (p.isOverall) return 'Monthly budget';
  const cat = p.categoryId ? CATEGORIES.find((c) => c.id === p.categoryId)?.name ?? p.categoryId : null;
  if (p.accountKeys.length === 0) return cat ?? id;
  const names = p.accountKeys.map((k) => {
    if (k === CASH_ACCOUNT_KEY) return 'Cash';
    const a = accounts.find((x) => x.key === k);
    if (!a) return k;
    const base = a.displayName || a.issuer_name;
    return a.last && a.last !== '0000' ? `${base} ••${a.last}` : base;
  });
  return cat ? `${names.join(', ')} · ${cat}` : names.join(', ');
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
      const [ledger, accounts] = await Promise.all([ledgerBetween(range.start, range.end), listAccounts()]);
      const summary = summarize(ledger);
      const expand = (k: string) => {
        if (k === CASH_ACCOUNT_KEY) return [CASH_ACCOUNT_KEY];
        const a = accounts.find((x) => x.key === k);
        if (!a) return [k];
        return [...new Set([a.key, ...a.mergedKeys, ...a.linkedCards])];
      };
      const sentRows = await db().getAllAsync<{ budget_id: string; level: number }>(
        'SELECT budget_id, level FROM budget_alerts WHERE month = ?',
        range.key,
      );
      const sent = new Set(sentRows.map((r) => `${r.budget_id}:${r.level}`));
      const fire = alertsToFire(budgetProgress(budgets, summary, ledger, expand), sent);
      for (const a of fire) {
        const name = budgetLabel(a.budgetId, accounts);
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
      console.warn('[pawket] budget check failed', e);
    } finally {
      checkingBudgets = null;
    }
  })();
  return checkingBudgets;
}

// ---------- compose helpers ----------

export async function phoneThreads(q: string, limit = 20): Promise<ThreadRow[]> {
  const like = likeArg(q.trim());
  return db().getAllAsync<ThreadRow>(
    `${THREAD_SELECT} WHERE t.is_phone = 1 AND (COALESCE(c.name, t.sender_name) LIKE ? ESCAPE '\\' OR t.address LIKE ? ESCAPE '\\')
     ORDER BY t.last_date DESC LIMIT ?`,
    like,
    like,
    limit,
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

// ---------- tabs and groups (v2) ----------

const BASE_TABS: Array<{ tab: BaseTab; label: string }> = [
  { tab: 'personal', label: 'Personal' },
  { tab: 'transactions', label: 'Transactions' },
  { tab: 'updates', label: 'Updates' },
  { tab: 'promotions', label: 'Promotions' },
];
const MESSAGE_TYPES: ReadonlySet<string> = new Set([
  'personal', 'unknown', 'otp', 'transaction', 'reminder', 'delivery', 'promotional', 'spam', 'service',
]);

function cleanList(xs: unknown, max: number): string[] {
  if (!Array.isArray(xs)) return [];
  const out = xs.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter((x) => x.length > 0 && x.length <= 80);
  return [...new Set(out)].slice(0, max);
}

function cleanRules(r: GroupRules | undefined): GroupRules {
  return {
    senders: cleanList(r?.senders, 50),
    keywords: cleanList(r?.keywords, 50),
    types: cleanList(r?.types, 9).filter((t) => MESSAGE_TYPES.has(t)) as MessageType[],
  };
}

/** WHERE clause (over the THREAD_SELECT columns, alias x) for "any rule matches"; null when there are no rules. */
function groupWhere(rules: GroupRules): { sql: string; args: string[] } | null {
  const parts: string[] = [];
  const args: string[] = [];
  for (const s of rules.senders ?? []) {
    const { key, isPhone } = threadKeyFor(s);
    if (isPhone) {
      parts.push('x.key IN (?, ?)');
      args.push(key, DEMO_PREFIX + key);
    } else {
      parts.push(`(x.key LIKE ? ESCAPE '\\' OR LOWER(x.name) LIKE LOWER(?) ESCAPE '\\')`);
      args.push(likeArg(key), likeArg(s));
    }
  }
  for (const k of rules.keywords ?? []) {
    parts.push(`EXISTS (SELECT 1 FROM messages m WHERE m.thread_key = x.key AND m.body LIKE ? ESCAPE '\\')`);
    args.push(likeArg(k));
  }
  const types = rules.types ?? [];
  if (types.length) {
    parts.push(`EXISTS (SELECT 1 FROM messages m WHERE m.thread_key = x.key AND m.type IN (${placeholders(types.length)}))`);
    args.push(...types);
  }
  return parts.length ? { sql: parts.join(' OR '), args } : null;
}

export async function listGroups(): Promise<MessageGroup[]> {
  const rows = await db().getAllAsync<{ id: string; name: string; icon: string; color: string; rules: string; ord: number }>(
    'SELECT * FROM message_groups ORDER BY ord, name',
  );
  return rows.map((r) => {
    let rules: GroupRules = {};
    try {
      rules = cleanRules(JSON.parse(r.rules) as GroupRules);
    } catch {
      rules = cleanRules(undefined);
    }
    return { id: r.id, name: r.name, icon: r.icon, color: r.color, rules, order: r.ord };
  });
}

export async function saveGroup(g: Omit<MessageGroup, 'id'> & { id?: string }): Promise<string> {
  const name = (g.name ?? '').trim();
  if (!name) throw new Error('Group name is required');
  if (name.length > 40) throw new Error('Group name is too long');
  const id = g.id && /^[a-z0-9]{4,40}$/i.test(g.id) ? g.id : `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await write(
    (d) =>
      d.runAsync(
        `INSERT INTO message_groups (id, name, icon, color, rules, ord) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, icon = excluded.icon, color = excluded.color,
           rules = excluded.rules, ord = excluded.ord`,
        id,
        name,
        (g.icon ?? '').trim() || 'folder-outline',
        (g.color ?? '').trim() || '#64748B',
        JSON.stringify(cleanRules(g.rules)),
        Number.isFinite(g.order) ? Math.round(g.order) : 0,
      ),
    { transaction: false },
  );
  emit('settings', 'messages');
  return id;
}

export async function deleteGroup(id: string): Promise<void> {
  await write((d) => d.runAsync('DELETE FROM message_groups WHERE id = ?', id), { transaction: false });
  emit('settings', 'messages');
}

/**
 * Loads all built-in tabs (personal, transactions, updates, promotions, spam) in a single SQL pass,
 * plus any custom groups, so the inbox can switch tabs instantly from memory.
 */
export async function listAllThreadsByTab(): Promise<{ byTab: Record<string, ThreadRow[]>; groups: MessageGroup[]; tabs: Array<{ tab: InboxTab; label: string; unread: number }>; spamUnread: number }> {
  const [rows, groups] = await Promise.all([
    db().getAllAsync<ThreadRow>(`SELECT * FROM (${THREAD_SELECT}) x WHERE x.folder IS NULL ORDER BY x.last_date DESC`),
    listGroups(),
  ]);
  const byTab: Record<string, ThreadRow[]> = {
    personal: [],
    transactions: [],
    updates: [],
    promotions: [],
    spam: [],
  };
  let spamUnread = 0;
  for (const r of rows) {
    if (byTab[r.tab]) byTab[r.tab].push(r);
    else byTab[r.tab] = [r];
    if (r.tab === 'spam' && r.unread > 0) spamUnread += 1;
  }
  const tabs: Array<{ tab: InboxTab; label: string; unread: number }> = BASE_TABS.map((t) => ({
    ...t,
    unread: (byTab[t.tab] ?? []).reduce((n, r) => n + (r.unread > 0 ? 1 : 0), 0),
  }));
  for (const g of groups) {
    const w = groupWhere(g.rules);
    if (!w) {
      byTab[`group:${g.id}`] = [];
      tabs.push({ tab: `group:${g.id}`, label: g.name, unread: 0 });
      continue;
    }
    const gRows = await db().getAllAsync<ThreadRow>(
      `SELECT * FROM (${THREAD_SELECT}) x WHERE x.folder IS NULL AND x.blocked = 0 AND (${w.sql}) ORDER BY x.last_date DESC`,
      ...w.args,
    );
    byTab[`group:${g.id}`] = gRows;
    tabs.push({ tab: `group:${g.id}`, label: g.name, unread: gRows.reduce((n, r) => n + (r.unread > 0 ? 1 : 0), 0) });
  }
  return { byTab, groups, tabs, spamUnread };
}

/** Threads of a tab, newest first. Groups show matching threads from every tab except blocked ones. */
export async function listThreadsForTab(tab: InboxTab, opts: { unreadOnly?: boolean } = {}): Promise<ThreadRow[]> {
  const unread = opts.unreadOnly ? 'AND x.unread > 0' : '';
  if (tab.startsWith('group:')) {
    const g = (await listGroups()).find((x) => x.id === tab.slice('group:'.length));
    const w = g ? groupWhere(g.rules) : null;
    if (!w) return [];
    return db().getAllAsync<ThreadRow>(
      `SELECT * FROM (${THREAD_SELECT}) x WHERE x.folder IS NULL AND x.blocked = 0 AND (${w.sql}) ${unread} ORDER BY x.last_date DESC`,
      ...w.args,
    );
  }
  return db().getAllAsync<ThreadRow>(`SELECT * FROM (${THREAD_SELECT}) x WHERE x.folder IS NULL AND x.tab = ? ${unread} ORDER BY x.last_date DESC`, tab);
}

/**
 * Tab bar: Personal, Transactions, Updates, Promotions, then the user's groups. `unread` counts threads with
 * unread messages. Spam is not a tab (it is reached from the menu): use listThreadsForTab('spam') and
 * spamUnreadCount().
 */
export async function listTabs(): Promise<Array<{ tab: InboxTab; label: string; unread: number }>> {
  const counts = await db().getAllAsync<{ tab: string; n: number }>(
    `SELECT x.tab, SUM(CASE WHEN x.unread > 0 THEN 1 ELSE 0 END) AS n FROM (${THREAD_SELECT}) x WHERE x.folder IS NULL GROUP BY x.tab`,
  );
  const by = new Map(counts.map((c) => [c.tab, c.n ?? 0]));
  const out: Array<{ tab: InboxTab; label: string; unread: number }> = BASE_TABS.map((t) => ({ ...t, unread: by.get(t.tab) ?? 0 }));
  for (const g of await listGroups()) {
    const w = groupWhere(g.rules);
    let n = 0;
    if (w) {
      const r = await db().getFirstAsync<{ n: number }>(
        `SELECT COUNT(*) AS n FROM (${THREAD_SELECT}) x WHERE x.blocked = 0 AND x.unread > 0 AND (${w.sql})`,
        ...w.args,
      );
      n = r?.n ?? 0;
    }
    out.push({ tab: `group:${g.id}`, label: g.name, unread: n });
  }
  return out;
}

export async function spamUnreadCount(): Promise<number> {
  const r = await db().getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM (${THREAD_SELECT}) x WHERE x.tab = 'spam' AND x.unread > 0`);
  return r?.n ?? 0;
}

// ---------- balances and card links (v2) ----------

export interface AccountBalance {
  accountKey: string;
  /** bank / wallet / loan: balance; credit card: available limit. null = nothing to go on */
  balancePaise: number | null;
  source: 'bank' | 'user' | 'txns' | null;
  anchorAt: number | null;
  availableLimitPaise?: number | null;
  /** credit cards: amount owed */
  outstandingPaise?: number | null;
  liabilityKind?: 'user' | 'txns' | null;
  userOutstandingAt?: number | null;
  spentThisMonthPaise: number;
  /** extra (v2): account kind, the bank a linked debit card belongs to, latest card statement due */
  kind: AccountKind;
  linkedTo: string | null;
  statementDuePaise?: number | null;
  statementDueAt?: number | null;
  /** inputs for `balanceAt`, used for month opening / closing */
  ledger: RunningTxn[];
  anchors: Anchor[];
}

/**
 * One balance per listed account (docs/V2.md "Balance logic"). A debit card linked to a bank account has
 * no balance of its own (balancePaise null, linkedTo set): its transactions count for the bank account.
 */
export async function accountBalances(now = Date.now()): Promise<AccountBalance[]> {
  const accounts = await listAccounts();
  const txRows = await db().getAllAsync<TxnRow>(
    `SELECT v.* FROM v_txns v WHERE v.acct IS NOT NULL`,
  );
  const stated = await db().getAllAsync<{ account_key: string; kind: 'balance' | 'limit'; paise: number; at: number }>(
    'SELECT account_key, kind, paise, at FROM stated_balances WHERE account_key IS NOT NULL',
  );
  const users = await db().getAllAsync<{
    key: string;
    user_balance_paise: number | null;
    user_balance_at: number | null;
    user_outstanding_paise: number | null;
    user_outstanding_at: number | null;
  }>(
    'SELECT key, user_balance_paise, user_balance_at, user_outstanding_paise, user_outstanding_at FROM account_state WHERE user_balance_paise IS NOT NULL OR user_outstanding_paise IS NOT NULL',
  );
  const resolved = new Map(
    (await db().getAllAsync<{ key: string; resolved_key: string | null }>('SELECT key, resolved_key FROM accounts')).map((r) => [r.key, r.resolved_key]),
  );
  const dues = await db().getAllAsync<{ account_key: string; amount_paise: number; due_at: number | null }>(
    `SELECT account_key, amount_paise, due_at FROM reminders
     WHERE kind = 'card_bill' AND account_key IS NOT NULL AND amount_paise IS NOT NULL ORDER BY created_at DESC`,
  );
  const month = monthRange(now);
  const txByAcct = new Map<string, TxnRow[]>();
  for (const t of txRows) {
    const list = txByAcct.get(t.acct!) ?? [];
    list.push(t);
    txByAcct.set(t.acct!, list);
  }
  const statedBy = new Map<string, typeof stated>();
  for (const s of stated) statedBy.set(s.account_key, [...(statedBy.get(s.account_key) ?? []), s]);
  const userBy = new Map(
    users
      .filter((u) => u.user_balance_paise != null)
      .map((u) => [u.key, { paise: u.user_balance_paise!, at: u.user_balance_at ?? 0 }]),
  );
  const userOutBy = new Map(
    users
      .filter((u) => u.user_outstanding_paise != null)
      .map((u) => [u.key, { paise: u.user_outstanding_paise!, at: u.user_outstanding_at ?? 0 }]),
  );
  const dueBy = new Map<string, { paise: number; at: number | null }>();
  for (const r of dues) {
    const k = resolved.get(r.account_key) ?? r.account_key;
    if (!dueBy.has(k)) dueBy.set(k, { paise: r.amount_paise, at: r.due_at });
  }

  // every active correction since the last "clear", in the order they were entered
  // (removed adjustments are intentionally skipped so other adjustments remain intact).
  const history = new Map<string, Array<{ paise: number; at: number }>>();
  const corrections = await db().getAllAsync<{ account_key: string; kind: string; after_paise: number | null; created_at: number }>(
    `SELECT account_key, kind, after_paise, created_at FROM audit_log
     WHERE account_key IS NOT NULL
       AND kind IN ('balance_set', 'balance_update', 'balance_clear', 'outstanding_set', 'outstanding_update', 'outstanding_clear')
     ORDER BY rowid`,
  );
  for (const c of corrections) {
    const id = `${c.kind.startsWith('balance') ? 'b' : 'o'}|${c.account_key}`;
    if (c.after_paise == null) history.delete(id);
    else history.set(id, [...(history.get(id) ?? []), { paise: c.after_paise, at: c.created_at }]);
  }

  const merges = await loadMergeMap();
  return accounts.map((a) => {
    const linkedCard = a.isDebitCard && a.linkedTo != null;
    const group = linkedCard ? [a.key] : [...new Set([a.key, ...a.mergedKeys, ...a.linkedCards])];
    const txns = group.flatMap((k) => txByAcct.get(k) ?? []).map((t) => {
      const l = toLedger(t);
      return {
        id: t.id,
        direction: t.direction,
        amountPaise: t.amount_paise,
        occurredAt: t.occurred_at,
        counts: t.excluded !== 1 && t.duplicate_of == null,
        spend: isSpend(l),
        balancePaise: t.balance_paise,
        availableLimitPaise: t.avail_limit_paise,
      };
    });
    const isCard = a.kind === 'credit_card';
    // When multiple accounts are clubbed, pick the newest user balance entry across the group.
    const userCandidates = linkedCard ? [] : group.map((k) => userBy.get(k)).filter((u): u is { paise: number; at: number } => u != null);
    const bestUser = userCandidates.length ? userCandidates.reduce((best, u) => (u.at > best.at ? u : best)) : null;
    const due = isCard
      ? group.map((k) => dueBy.get(followMerge(k, merges)) ?? dueBy.get(k)).find((d) => d != null)
      : undefined;
    const outCandidates = isCard && !linkedCard ? group.map((k) => userOutBy.get(k)).filter((u): u is { paise: number; at: number } => u != null) : [];
    const bestOut = outCandidates.length ? outCandidates.reduce((best, u) => (u.at > best.at ? u : best)) : null;
    const r = computeBalance({
      isCard,
      txns,
      stated: linkedCard ? [] : group.flatMap((k) => statedBy.get(k) ?? []),
      user: bestUser,
      userHistory: linkedCard ? [] : group.flatMap((k) => history.get(`b|${k}`) ?? []),
      userOutstanding: bestOut,
      userOutstandingHistory: linkedCard ? [] : group.flatMap((k) => history.get(`o|${k}`) ?? []),
      month,
    });
    const out: AccountBalance = {
      accountKey: a.key,
      balancePaise: linkedCard ? null : r.balancePaise,
      source: linkedCard ? null : r.source,
      anchorAt: linkedCard ? null : r.anchorAt,
      spentThisMonthPaise: r.spentThisMonthPaise,
      ledger: txns,
      anchors: r.anchors,
      kind: a.kind,
      linkedTo: a.linkedTo,
    };
    if (isCard) {
      out.availableLimitPaise = r.availableLimitPaise;
      out.outstandingPaise = r.outstandingPaise;
      out.liabilityKind = r.liabilityKind;
      out.userOutstandingAt = bestOut?.at ?? null;
      out.statementDuePaise = due?.paise ?? null;
      out.statementDueAt = due?.at ?? null;
    }
    return out;
  });
}

async function requireAccount(key: string): Promise<AccountRow> {
  const a = (await listAccounts()).find((x) => x.key === key);
  if (!a) throw new Error('Unknown account');
  return a;
}

/** "Set current balance" as of `at` (may be the start of a past month). Appends an audit_log entry on that date. */
export async function setUserBalance(accountKey: string, balancePaise: number, at = Date.now()): Promise<void> {
  if (!Number.isInteger(balancePaise)) throw new Error('Balance must be a whole number of paise');
  const acc = await requireAccount(accountKey);
  const cur = (await accountBalances(at)).find((b) => b.accountKey === accountKey);
  const card = acc.kind === 'credit_card';
  const beforePaise = !cur ? null : card ? cur.availableLimitPaise ?? null : balanceAt(cur.ledger, cur.anchors, at);
  // nothing to record when the amount already matches
  if (beforePaise === balancePaise) return;
  const hadAnchor = !!cur?.anchors.length;
  await write(async (d) => {
    await d.runAsync(
      `INSERT INTO account_state (key, user_balance_paise, user_balance_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET user_balance_paise = excluded.user_balance_paise, user_balance_at = excluded.user_balance_at`,
      accountKey,
      balancePaise,
      at,
    );
    await appendAuditTx(d, {
      kind: hadAnchor ? 'balance_update' : 'balance_set',
      accountKey,
      label: acc.kind === 'credit_card' ? 'Available limit set by you' : hadAnchor ? 'Balance updated by you' : 'Balance set by you',
      beforePaise,
      afterPaise: balancePaise,
      createdAt: at,
    });
  });
  emit('money', 'activity');
}

export async function clearUserBalance(accountKey: string): Promise<void> {
  const prevRow = await db().getFirstAsync<{ user_balance_paise: number | null }>(
    'SELECT user_balance_paise FROM account_state WHERE key = ?',
    accountKey,
  );
  await write(async (d) => {
    await d.runAsync('UPDATE account_state SET user_balance_paise = NULL, user_balance_at = NULL WHERE key = ?', accountKey);
    if (prevRow?.user_balance_paise != null) {
      await appendAuditTx(d, {
        kind: 'balance_clear',
        accountKey,
        label: 'Balance cleared by you',
        beforePaise: prevRow.user_balance_paise,
        afterPaise: null,
      });
    }
  });
  emit('money', 'activity');
}

/** Direct "Set outstanding owed" override for credit cards (independent of total limit). Appends an audit_log entry. */
export async function setUserOutstanding(accountKey: string, outstandingPaise: number, at = Date.now()): Promise<void> {
  if (!Number.isInteger(outstandingPaise) || outstandingPaise < 0) {
    throw new Error('Outstanding owed must be zero or a positive whole number of paise');
  }
  const acc = await requireAccount(accountKey);
  if (acc.kind !== 'credit_card') throw new Error('Only credit cards have a direct outstanding override');
  const cur = (await accountBalances(at)).find((b) => b.accountKey === accountKey);
  const beforePaise = cur ? balanceAt(cur.ledger, cur.anchors, at, true) ?? 0 : null;
  if (beforePaise === outstandingPaise) return;
  const hadPrev = !!cur?.anchors.length;
  await write(async (d) => {
    await d.runAsync(
      `INSERT INTO account_state (key, user_outstanding_paise, user_outstanding_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET user_outstanding_paise = excluded.user_outstanding_paise, user_outstanding_at = excluded.user_outstanding_at`,
      accountKey,
      outstandingPaise,
      at,
    );
    await appendAuditTx(d, {
      kind: hadPrev ? 'outstanding_update' : 'outstanding_set',
      accountKey,
      label: hadPrev ? 'Outstanding updated by you' : 'Outstanding set by you',
      beforePaise,
      afterPaise: outstandingPaise,
      createdAt: at,
    });
  });
  emit('money', 'activity');
}

export async function clearUserOutstanding(accountKey: string): Promise<void> {
  const prevRow = await db().getFirstAsync<{ user_outstanding_paise: number | null }>(
    'SELECT user_outstanding_paise FROM account_state WHERE key = ?',
    accountKey,
  );
  await write(async (d) => {
    await d.runAsync('UPDATE account_state SET user_outstanding_paise = NULL, user_outstanding_at = NULL WHERE key = ?', accountKey);
    if (prevRow?.user_outstanding_paise != null) {
      await appendAuditTx(d, {
        kind: 'outstanding_clear',
        accountKey,
        label: 'Outstanding cleared by you',
        beforePaise: prevRow.user_outstanding_paise,
        afterPaise: null,
      });
    }
  });
  emit('money', 'activity');
}

/**
 * Replays active adjustments for one `(accountKey, family)` excluding `excludeAuditId` and returns
 * the resulting `user_*` anchor (or null if no adjustments remain).
 */
async function remainingUserAnchor(
  d: Db,
  accountKey: string,
  family: 'balance' | 'outstanding',
  excludeAuditId?: string,
): Promise<{ paise: number; at: number } | null> {
  const kinds =
    family === 'balance'
      ? `('balance_set', 'balance_update', 'balance_clear')`
      : `('outstanding_set', 'outstanding_update', 'outstanding_clear')`;
  const rows = await d.getAllAsync<{ id: string; after_paise: number | null; created_at: number }>(
    `SELECT id, after_paise, created_at FROM audit_log
     WHERE account_key = ? AND kind IN ${kinds}
     ORDER BY rowid`,
    accountKey,
  );
  let active: Array<{ paise: number; at: number }> = [];
  for (const r of rows) {
    if (excludeAuditId && r.id === excludeAuditId) continue;
    if (r.after_paise == null) active = [];
    else active.push({ paise: r.after_paise, at: r.created_at });
  }
  if (active.length === 0) return null;
  return active.reduce((best, x) => (x.at >= best.at ? x : best));
}

export interface DeleteAdjustmentPreview {
  audit: AuditRow;
  isCard: boolean;
  family: 'balance' | 'outstanding';
  accountKey: string;
  currentPaise: number | null;
  resultingPaise: number | null;
  resultingSource: 'bank' | 'user' | 'txns' | 'estimated' | null;
}

/** Computes what balance/outstanding an account will revert to if one user adjustment is deleted. */
export async function previewDeleteAdjustment(auditId: string, now = Date.now()): Promise<DeleteAdjustmentPreview | null> {
  const row = await db().getFirstAsync<AuditRow>('SELECT * FROM audit_log WHERE id = ?', auditId);
  if (!row || !row.account_key || !isDeletableAdjustment(row)) return null;
  const family: 'balance' | 'outstanding' = row.kind.startsWith('balance') ? 'balance' : 'outstanding';
  const merges = await loadMergeMap();
  const parentKey = followMerge(row.account_key, merges);
  const acc = (await listAccounts()).find((x) => x.key === parentKey || x.mergedKeys.includes(row.account_key!));
  if (!acc) return null;
  const isCard = acc.kind === 'credit_card';
  const curBal = (await accountBalances(now)).find((b) => b.accountKey === acc.key);
  const currentPaise = !curBal
    ? null
    : family === 'outstanding'
      ? curBal.outstandingPaise ?? null
      : isCard
        ? curBal.availableLimitPaise ?? null
        : curBal.balancePaise ?? null;

  const group = [...new Set([acc.key, ...acc.mergedKeys, ...acc.linkedCards])];
  const stated = await db().getAllAsync<{ account_key: string; kind: 'balance' | 'limit'; paise: number; at: number }>(
    `SELECT account_key, kind, paise, at FROM stated_balances WHERE account_key IN (${placeholders(group.length)})`,
    ...group,
  );
  const kinds =
    family === 'balance'
      ? `('balance_set', 'balance_update', 'balance_clear')`
      : `('outstanding_set', 'outstanding_update', 'outstanding_clear')`;
  const allAdj = await db().getAllAsync<{ id: string; account_key: string; after_paise: number | null; created_at: number }>(
    `SELECT id, account_key, after_paise, created_at FROM audit_log
     WHERE account_key IN (${placeholders(group.length)}) AND kind IN ${kinds}
     ORDER BY rowid`,
    ...group,
  );
  const histByKey = new Map<string, Array<{ paise: number; at: number }>>();
  for (const r of allAdj) {
    if (r.id === auditId) continue;
    if (r.after_paise == null) histByKey.delete(r.account_key);
    else histByKey.set(r.account_key, [...(histByKey.get(r.account_key) ?? []), { paise: r.after_paise, at: r.created_at }]);
  }
  const remainingHist = [...histByKey.values()].flat();
  const bestRem = remainingHist.length ? remainingHist.reduce((best, x) => (x.at >= best.at ? x : best)) : null;

  const simTxns = (curBal?.ledger ?? []).map((t, i) => ({
    id: `sim:${i}`,
    direction: t.direction,
    amountPaise: t.amountPaise,
    occurredAt: t.occurredAt,
    counts: t.counts,
    spend: t.direction === 'debit' && t.counts,
    balancePaise: t.balancePaise ?? null,
    availableLimitPaise: null,
  }));
  const sim = computeBalance({
    isCard,
    txns: simTxns,
    stated,
    user: family === 'balance' ? bestRem : null,
    userHistory: family === 'balance' ? remainingHist : [],
    userOutstanding: family === 'outstanding' ? bestRem : null,
    userOutstandingHistory: family === 'outstanding' ? remainingHist : [],
    month: monthRange(now),
  });
  const resultingPaise =
    family === 'outstanding'
      ? sim.outstandingPaise ?? null
      : isCard
        ? sim.availableLimitPaise ?? null
        : sim.balancePaise ?? null;
  const resultingSource =
    family === 'outstanding'
      ? sim.liabilityKind === 'user'
        ? 'user'
        : 'estimated'
      : sim.source;
  return { audit: row, isCard, family, accountKey: acc.key, currentPaise, resultingPaise, resultingSource };
}

/**
 * Deletes one user-entered balance/limit/outstanding adjustment:
 * - Rejects SMS transactions and non-adjustment audit entries.
 * - Marks that single audit entry removed so History keeps one line and Statement hides it.
 * - Leaves every other adjustment intact.
 * - Updates/clears account_state.user_balance / user_outstanding so it never returns after sync, rebuild or restart.
 */
export async function deleteAdjustment(auditId: string): Promise<boolean> {
  const row = await db().getFirstAsync<AuditRow>('SELECT * FROM audit_log WHERE id = ?', auditId);
  if (!row || !row.account_key || !isDeletableAdjustment(row)) return false;
  const family: 'balance' | 'outstanding' = row.kind.startsWith('balance') ? 'balance' : 'outstanding';
  const removedKind: AuditKind = family === 'balance' ? 'balance_removed' : 'outstanding_removed';
  const removedLabel = family === 'balance' ? 'Balance adjustment removed' : 'Outstanding adjustment removed';

  await write(async (d) => {
    await d.runAsync(
      `UPDATE audit_log SET kind = ?, label = ?, before_paise = ?, after_paise = NULL WHERE id = ?`,
      removedKind,
      removedLabel,
      row.after_paise,
      auditId,
    );
    const nextAnchor = await remainingUserAnchor(d, row.account_key!, family);
    if (family === 'balance') {
      await d.runAsync(
        'UPDATE account_state SET user_balance_paise = ?, user_balance_at = ? WHERE key = ?',
        nextAnchor?.paise ?? null,
        nextAnchor?.at ?? null,
        row.account_key,
      );
    } else {
      await d.runAsync(
        'UPDATE account_state SET user_outstanding_paise = ?, user_outstanding_at = ? WHERE key = ?',
        nextAnchor?.paise ?? null,
        nextAnchor?.at ?? null,
        row.account_key,
      );
    }
  });
  emit('money', 'activity', 'budgets');
  return true;
}

/** Links a debit card to a bank account of the same issuer, or unlinks it (null). Overrides the auto-link. */
export async function linkCard(cardKey: string, bankAccountKey: string | null): Promise<void> {
  const accounts = await listAccounts();
  const card = accounts.find((a) => a.key === cardKey);
  if (!card || !card.isDebitCard) throw new Error('Only a debit card can be linked');
  if (bankAccountKey !== null) {
    const bank = accounts.find((a) => a.key === bankAccountKey);
    if (!bank || keyKind(bank.key) !== 'bank') throw new Error('Link a debit card to a bank account');
    if (bank.issuer_id !== card.issuer_id || bank.source !== card.source) throw new Error('The card and the account must be from the same bank');
  }
  await write(
    (d) =>
      d.runAsync(
        `INSERT INTO account_state (key, link_set, linked_to) VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET link_set = 1, linked_to = excluded.linked_to`,
        cardKey,
        bankAccountKey,
      ),
    { transaction: false },
  );
  emit('money');
}

/**
 * Clubs (merges) `sourceKey` into `targetKey` non-destructively. All existing and future transactions
 * and stated balances from both accounts roll up into `targetKey`. Prevent cycles and cross-source merges.
 */
export async function mergeAccounts(sourceKey: string, targetKey: string, displayName?: string | null): Promise<void> {
  if (!sourceKey || !targetKey || sourceKey === targetKey) throw new Error('Pick two different accounts to club');
  if (sourceKey === CASH_ACCOUNT_KEY || targetKey === CASH_ACCOUNT_KEY) throw new Error('Cash cannot be clubbed with a bank account');
  const [accounts, merges] = await Promise.all([listAccounts(), loadMergeMap()]);
  const src = accounts.find((a) => a.key === sourceKey);
  const tgt = accounts.find((a) => a.key === targetKey);
  if (!src || !tgt) throw new Error('Unknown account');
  if (src.source !== tgt.source) throw new Error('Cannot club a device account with a sample account');
  if (followMerge(targetKey, merges) === sourceKey) throw new Error('These accounts are already clubbed');

  const trimmedName = displayName?.trim() || null;
  await write(async (d) => {
    // Flatten any accounts previously merged into sourceKey so they point directly to targetKey.
    await d.runAsync('UPDATE account_merges SET target_key = ? WHERE target_key = ?', targetKey, sourceKey);
    await d.runAsync(
      'INSERT OR REPLACE INTO account_merges (source_key, target_key, created_at) VALUES (?, ?, ?)',
      sourceKey,
      targetKey,
      Date.now(),
    );
    if (trimmedName) {
      await d.runAsync(
        `INSERT INTO account_state (key, display_name) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET display_name = excluded.display_name`,
        targetKey,
        trimmedName,
      );
    }
  });
  emit('money', 'messages');
}

/** Reverses a clubbing: `sourceKey` becomes its own account again with all of its transactions intact. */
export async function unmergeAccount(sourceKey: string): Promise<void> {
  // pointing at itself keeps the automatic rule from clubbing it again
  await write(
    (d) => d.runAsync('INSERT OR REPLACE INTO account_merges (source_key, target_key, created_at) VALUES (?, ?, ?)', sourceKey, sourceKey, Date.now()),
    { transaction: false },
  );
  emit('money', 'messages');
}

/** Sets or clears a custom display name on an account. */
export async function renameAccount(accountKey: string, displayName: string | null): Promise<void> {
  await requireAccount(accountKey);
  const name = displayName?.trim() || null;
  await write(
    (d) =>
      d.runAsync(
        `INSERT INTO account_state (key, display_name) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET display_name = excluded.display_name`,
        accountKey,
        name,
      ),
    { transaction: false },
  );
  emit('money');
}

// ---------- learned account mappings (v2) ----------

const HINT_KIND_LABEL: Record<string, string> = {
  bank: 'account', account: 'account', credit_card: 'credit card', debit_card: 'debit card', card: 'card', wallet: 'wallet',
};

export async function listAccountRules(): Promise<Array<{ id: string; description: string; accountKey: string }>> {
  const rows = await db().getAllAsync<{ id: string; source: string; issuer_id: string; kind: string; last: string; account_key: string }>(
    'SELECT * FROM account_rules ORDER BY created_at DESC',
  );
  return rows.map((r) => {
    const who = r.issuer_id.startsWith('hdr:') ? `Sender ${r.issuer_id.slice(4)}` : ISSUER_BY_ID[r.issuer_id]?.name ?? r.issuer_id;
    const what = HINT_KIND_LABEL[r.kind] ?? r.kind;
    const digits = r.last ? ` ending ${r.last}` : ' (no number)';
    return { id: r.id, description: `${who} ${what}${digits}${r.source === 'demo' ? ' · demo' : ''}`, accountKey: r.account_key };
  });
}

/** Forgets a mapping; the transactions it placed go back to Unassigned unless another rule applies. */
export async function removeAccountRule(id: string): Promise<void> {
  await write(async (d) => {
    await d.runAsync('DELETE FROM account_rules WHERE id = ?', id);
    await resolveAccountsTx(d);
  });
  emit('money', 'messages');
}

export { buildParserReport } from './report';

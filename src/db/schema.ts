/**
 * Schema migrations. Each entry moves PRAGMA user_version from i to i + 1.
 * Never edit a shipped entry; append a new one.
 *
 * Sources: 'device' rows come from the Android SMS store, 'demo' rows from data/sample-sms.json,
 * 'manual' rows are cash entries typed by the user. Demo rows use 'demo:' prefixed keys so they never
 * collide with device rows and can be removed in one go.
 *
 * Tables ending in _edits / _state / overrides / budgets / blocked / settings hold user data and are
 * never touched by a re-sync. Everything else is a rebuildable index of the SMS store.
 */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE messages (
    id TEXT PRIMARY KEY NOT NULL,
    fp TEXT NOT NULL,
    source TEXT NOT NULL,
    device_id TEXT,
    device_thread_id TEXT,
    thread_key TEXT NOT NULL,
    address TEXT NOT NULL,
    body TEXT NOT NULL,
    date INTEGER NOT NULL,
    read INTEGER NOT NULL DEFAULT 1,
    box TEXT NOT NULL,
    sub_id INTEGER NOT NULL DEFAULT -1,
    bucket TEXT NOT NULL,
    type TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    otp TEXT
  );
  CREATE UNIQUE INDEX idx_messages_fp ON messages(fp);
  CREATE INDEX idx_messages_thread_date ON messages(thread_key, date DESC);
  CREATE INDEX idx_messages_source_date ON messages(source, date DESC);

  CREATE TABLE threads (
    key TEXT PRIMARY KEY NOT NULL,
    source TEXT NOT NULL,
    address TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    is_phone INTEGER NOT NULL,
    bucket TEXT NOT NULL,
    last_type TEXT NOT NULL,
    last_date INTEGER NOT NULL,
    last_body TEXT NOT NULL,
    last_otp TEXT,
    last_sub_id INTEGER NOT NULL DEFAULT -1,
    unread INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    has_otp INTEGER NOT NULL DEFAULT 0,
    has_txn INTEGER NOT NULL DEFAULT 0,
    has_delivery INTEGER NOT NULL DEFAULT 0,
    has_spam INTEGER NOT NULL DEFAULT 0,
    has_unknown INTEGER NOT NULL DEFAULT 0,
    has_personal INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_threads_bucket_date ON threads(bucket, last_date DESC);
  CREATE INDEX idx_threads_date ON threads(last_date DESC);

  CREATE TABLE accounts (
    key TEXT PRIMARY KEY NOT NULL,
    source TEXT NOT NULL,
    issuer_id TEXT NOT NULL,
    issuer_name TEXT NOT NULL,
    kind TEXT NOT NULL,
    last TEXT NOT NULL,
    balance_paise INTEGER,
    balance_at INTEGER,
    avail_limit_paise INTEGER,
    limit_at INTEGER,
    first_seen INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  );

  CREATE TABLE txns (
    id TEXT PRIMARY KEY NOT NULL,
    source TEXT NOT NULL,
    message_id TEXT,
    account_key TEXT,
    direction TEXT NOT NULL,
    amount_paise INTEGER NOT NULL,
    counterparty TEXT,
    counterparty_norm TEXT,
    category_id TEXT NOT NULL,
    is_transfer INTEGER NOT NULL DEFAULT 0,
    reference TEXT,
    balance_paise INTEGER,
    avail_limit_paise INTEGER,
    occurred_at INTEGER NOT NULL,
    duplicate_of TEXT,
    note TEXT
  );
  CREATE INDEX idx_txns_account_date ON txns(account_key, occurred_at DESC);
  CREATE INDEX idx_txns_date ON txns(occurred_at);
  CREATE INDEX idx_txns_amount_date ON txns(amount_paise, occurred_at);
  CREATE INDEX idx_txns_reference ON txns(reference);
  CREATE INDEX idx_txns_counterparty ON txns(counterparty_norm);
  CREATE INDEX idx_txns_message ON txns(message_id);

  CREATE TABLE txn_edits (
    fp TEXT PRIMARY KEY NOT NULL,
    category_id TEXT,
    account_key TEXT,
    excluded INTEGER,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE category_overrides (
    counterparty TEXT PRIMARY KEY NOT NULL,
    category_id TEXT NOT NULL
  );

  CREATE TABLE reminders (
    key TEXT PRIMARY KEY NOT NULL,
    source TEXT NOT NULL,
    message_id TEXT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    due_at INTEGER,
    amount_paise INTEGER,
    account_key TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_reminders_due ON reminders(due_at);
  CREATE INDEX idx_reminders_message ON reminders(message_id);

  CREATE TABLE reminder_state (
    key TEXT PRIMARY KEY NOT NULL,
    status TEXT,
    notify_at INTEGER
  );

  CREATE TABLE budgets (
    id TEXT PRIMARY KEY NOT NULL,
    limit_paise INTEGER NOT NULL
  );

  CREATE TABLE budget_alerts (
    budget_id TEXT NOT NULL,
    month TEXT NOT NULL,
    level INTEGER NOT NULL,
    PRIMARY KEY (budget_id, month, level)
  );

  CREATE TABLE blocked (
    key TEXT PRIMARY KEY NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE contacts (
    key TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );

  CREATE VIEW v_txns AS
    SELECT t.*,
      COALESCE(e.category_id, t.category_id) AS cat,
      COALESCE(e.account_key, t.account_key) AS acct,
      COALESCE(e.excluded, 0) AS excluded
    FROM txns t LEFT JOIN txn_edits e ON e.fp = t.id;
  `,
];

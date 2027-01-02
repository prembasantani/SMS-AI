/**
 * Schema migrations. Each entry moves PRAGMA user_version from i to i + 1.
 * Never edit a shipped entry; append a new one.
 *
 * Sources: 'device' rows come from the Android SMS store, 'demo' rows from data/sample-sms.json,
 * 'manual' rows are cash entries typed by the user. Demo rows use 'demo:' prefixed keys so they never
 * collide with device rows and can be removed in one go.
 *
 * Tables ending in _edits / _state / _rules / overrides / budgets / blocked / settings / message_groups hold
 * user data and are never touched by a re-sync. Everything else is a rebuildable index of the SMS store.
 *
 * v2 (Pawket): parse provenance, account identity (raw key as parsed, resolved key after the final pass,
 * hints for digit-less or unresolved alerts), stated balances as rows, card links, user balances, learned
 * account mappings and message groups. It upgrades a v1 database in place; after it, the app re-runs the
 * analysis once (settings 'parser.version', see sync.ts) so old rows get the new fields.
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
  `
  ALTER TABLE messages ADD COLUMN parsed_by TEXT;
  ALTER TABLE messages ADD COLUMN confidence TEXT;

  ALTER TABLE txns ADD COLUMN raw_account_key TEXT;
  ALTER TABLE txns ADD COLUMN hint_issuer TEXT;
  ALTER TABLE txns ADD COLUMN hint_kind TEXT;
  ALTER TABLE txns ADD COLUMN hint_last TEXT;
  ALTER TABLE txns ADD COLUMN account_match TEXT;
  ALTER TABLE txns ADD COLUMN unassigned_reason TEXT;
  ALTER TABLE txns ADD COLUMN parsed_by TEXT;
  ALTER TABLE txns ADD COLUMN confidence TEXT;
  ALTER TABLE txns ADD COLUMN total_limit_paise INTEGER;
  UPDATE txns SET raw_account_key = account_key,
    account_match = CASE WHEN account_key IS NULL THEN NULL ELSE 'exact' END
    WHERE source <> 'manual';
  CREATE INDEX idx_txns_raw_account ON txns(raw_account_key);

  ALTER TABLE accounts ADD COLUMN resolved_key TEXT;
  ALTER TABLE accounts ADD COLUMN total_limit_paise INTEGER;
  UPDATE accounts SET resolved_key = key;

  CREATE TABLE stated_balances (
    id TEXT PRIMARY KEY NOT NULL,
    source TEXT NOT NULL,
    message_id TEXT,
    raw_account_key TEXT NOT NULL,
    account_key TEXT,
    kind TEXT NOT NULL,
    paise INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX idx_stated_account ON stated_balances(account_key, at DESC);
  CREATE INDEX idx_stated_raw ON stated_balances(raw_account_key);
  CREATE INDEX idx_stated_message ON stated_balances(message_id);
  INSERT INTO stated_balances (id, source, message_id, raw_account_key, account_key, kind, paise, at)
    SELECT 'v1:balance:' || key, source, NULL, key, key, 'balance', balance_paise, balance_at
    FROM accounts WHERE balance_paise IS NOT NULL AND balance_at IS NOT NULL AND kind <> 'credit_card';
  INSERT INTO stated_balances (id, source, message_id, raw_account_key, account_key, kind, paise, at)
    SELECT 'v1:limit:' || key, source, NULL, key, key, 'limit', avail_limit_paise, limit_at
    FROM accounts WHERE avail_limit_paise IS NOT NULL AND limit_at IS NOT NULL;

  CREATE TABLE account_state (
    key TEXT PRIMARY KEY NOT NULL,
    link_set INTEGER NOT NULL DEFAULT 0,
    linked_to TEXT,
    user_balance_paise INTEGER,
    user_balance_at INTEGER
  );

  CREATE TABLE account_rules (
    id TEXT PRIMARY KEY NOT NULL,
    source TEXT NOT NULL,
    issuer_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    last TEXT NOT NULL,
    account_key TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX idx_account_rules_hint ON account_rules(source, issuer_id, kind, last);

  CREATE TABLE message_groups (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    rules TEXT NOT NULL,
    ord INTEGER NOT NULL DEFAULT 0
  );

  DROP VIEW v_txns;
  CREATE VIEW v_txns AS
    SELECT t.*,
      COALESCE(e.category_id, t.category_id) AS cat,
      COALESCE(e.account_key, t.account_key) AS acct,
      COALESCE(e.excluded, 0) AS excluded,
      CASE WHEN e.account_key IS NULL THEN 0 ELSE 1 END AS acct_edited
    FROM txns t LEFT JOIN txn_edits e ON e.fp = t.id;
  `,
  `
  CREATE TABLE account_merges (
    source_key TEXT PRIMARY KEY NOT NULL,
    target_key TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  ALTER TABLE account_state ADD COLUMN display_name TEXT;
  `,
  `
  ALTER TABLE messages ADD COLUMN delivery_status TEXT;
  `,
  `
  CREATE TABLE audit_log (
    id TEXT PRIMARY KEY NOT NULL,
    source TEXT NOT NULL,
    kind TEXT NOT NULL,
    account_key TEXT,
    txn_id TEXT,
    label TEXT NOT NULL,
    before_text TEXT,
    after_text TEXT,
    before_paise INTEGER,
    after_paise INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_audit_account_time ON audit_log(account_key, created_at DESC);
  CREATE INDEX idx_audit_time ON audit_log(created_at DESC);
  `,
  `
  ALTER TABLE account_state ADD COLUMN user_outstanding_paise INTEGER;
  ALTER TABLE account_state ADD COLUMN user_outstanding_at INTEGER;
  `,
  `
  CREATE TABLE thread_state (
    key TEXT PRIMARY KEY NOT NULL,
    archived_at INTEGER,
    deleted_at INTEGER,
    muted INTEGER NOT NULL DEFAULT 0
  );
  `,
  `
  ALTER TABLE messages ADD COLUMN delivery_time INTEGER;
  ALTER TABLE messages ADD COLUMN delivery_diag TEXT;
  `,
];

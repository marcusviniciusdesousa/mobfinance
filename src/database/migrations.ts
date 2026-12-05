import type { SQLiteDatabase } from 'expo-sqlite';

const CURRENT_SCHEMA_VERSION = 5;

const DEFAULT_HOME_CARDS_JSON = JSON.stringify([
  { id: 'balance_summary', visible: true, order: 0 },
  { id: 'accounts_list', visible: true, order: 1 },
  { id: 'monthly_flow', visible: true, order: 2 },
  { id: 'recent_transactions', visible: true, order: 3 },
]);

/**
 * Script DDL inicial do banco local SQLite.
 * Espelha exatamente as 10 tabelas do PostgreSQL (Supabase) adicionando
 * `sync_status` em cada uma, além da 11ª tabela exclusivamente local `sync_queue`.
 */
const INITIAL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  full_name TEXT,
  default_account_id TEXT,
  planning_cc_mode TEXT NOT NULL DEFAULT 'due_date' CHECK (planning_cc_mode IN ('purchase_date', 'due_date')),
  biometric_enabled INTEGER NOT NULL DEFAULT 0,
  theme_mode TEXT NOT NULL DEFAULT 'system' CHECK (theme_mode IN ('system', 'light', 'dark')),
  home_cards_config TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'checking' CHECK (type IN ('checking', 'wallet', 'savings', 'investment', 'other')),
  bank_preset TEXT,
  icon TEXT NOT NULL DEFAULT 'landmark',
  color TEXT NOT NULL DEFAULT '#5E35B1',
  initial_balance REAL NOT NULL DEFAULT 0,
  current_balance REAL NOT NULL DEFAULT 0,
  include_in_total INTEGER NOT NULL DEFAULT 1,
  is_archived INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'expense' CHECK (type IN ('income', 'expense', 'both')),
  icon TEXT NOT NULL DEFAULT 'tag',
  color TEXT NOT NULL DEFAULT '#7E57C2',
  is_archived INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#5E35B1',
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credit_cards (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  brand_preset TEXT,
  icon TEXT NOT NULL DEFAULT 'credit-card',
  color TEXT NOT NULL DEFAULT '#5E35B1',
  credit_limit REAL NOT NULL DEFAULT 0,
  closing_day INTEGER NOT NULL,
  due_day INTEGER NOT NULL,
  default_payment_account_id TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credit_card_invoices (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  credit_card_id TEXT NOT NULL,
  reference_month TEXT NOT NULL,
  closing_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  total_amount REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'paid', 'partial')),
  paid_at TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  destination_account_id TEXT,
  category_id TEXT,
  invoice_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer', 'adjustment')),
  description TEXT NOT NULL,
  amount REAL NOT NULL,
  date TEXT NOT NULL,
  is_paid INTEGER NOT NULL DEFAULT 1,
  is_recurring INTEGER NOT NULL DEFAULT 0,
  recurrence_rule TEXT,
  recurrence_group_id TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  is_ignored INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credit_card_transactions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  credit_card_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  category_id TEXT,
  description TEXT NOT NULL,
  amount REAL NOT NULL,
  purchase_date TEXT NOT NULL,
  installment_current INTEGER NOT NULL DEFAULT 1,
  installment_total INTEGER NOT NULL DEFAULT 1,
  installment_group_id TEXT,
  type TEXT NOT NULL DEFAULT 'purchase' CHECK (type IN ('purchase', 'refund', 'adjustment', 'fixed')),
  is_ignored INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS monthly_budgets (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  reference_month TEXT NOT NULL,
  category_id TEXT,
  planned_amount REAL NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  target_amount REAL NOT NULL,
  current_amount REAL NOT NULL DEFAULT 0,
  deadline TEXT,
  icon TEXT NOT NULL DEFAULT 'target',
  color TEXT NOT NULL DEFAULT '#26A69A',
  is_completed INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'deleted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_accounts_user_id ON accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_categories_user_id ON categories(user_id);
CREATE INDEX IF NOT EXISTS idx_tags_user_id ON tags(user_id);
CREATE INDEX IF NOT EXISTS idx_credit_cards_user_id ON credit_cards(user_id);
CREATE INDEX IF NOT EXISTS idx_cc_invoices_card_month ON credit_card_invoices(credit_card_id, reference_month);
CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, date);
CREATE INDEX IF NOT EXISTS idx_transactions_account_id ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_cc_transactions_invoice_id ON credit_card_transactions(invoice_id);
CREATE INDEX IF NOT EXISTS idx_monthly_budgets_user_month ON monthly_budgets(user_id, reference_month);
CREATE INDEX IF NOT EXISTS idx_goals_user_id ON goals(user_id);
CREATE INDEX IF NOT EXISTS idx_sync_queue_created_at ON sync_queue(id, created_at);
`;

/**
 * Executa as migrations incrementais do SQLite local usando `PRAGMA user_version`.
 */
export function runMigrations(db: SQLiteDatabase): void {
  db.execSync('PRAGMA journal_mode = WAL;');

  const versionRow = db.getFirstSync<{ user_version: number }>('PRAGMA user_version;');
  const currentVersion = versionRow?.user_version ?? 0;

  if (currentVersion >= CURRENT_SCHEMA_VERSION) {
    return;
  }

  db.withTransactionSync(() => {
    if (currentVersion < 1) {
      db.execSync(INITIAL_SCHEMA_SQL);
    }

    if (currentVersion < 2) {
      db.runSync(
        `UPDATE profiles SET home_cards_config = ? WHERE home_cards_config IS NULL OR TRIM(home_cards_config) = '' OR home_cards_config = 'null'`,
        [DEFAULT_HOME_CARDS_JSON]
      );
    }

    if (currentVersion < 3) {
      db.execSync('ALTER TABLE credit_card_invoices ADD COLUMN paid_account_id TEXT;');
    }

    if (currentVersion < 4) {
      db.execSync(`
        CREATE TABLE IF NOT EXISTS transaction_metadata (
          transaction_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          tags_json TEXT NOT NULL DEFAULT '[]',
          reminder_at TEXT,
          attachment_uri TEXT,
          attachment_name TEXT,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (transaction_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_transaction_metadata_user
          ON transaction_metadata(user_id, transaction_id);
      `);
    }

    if (currentVersion < 5) {
      db.execSync(`
        CREATE TABLE IF NOT EXISTS planning_spending_goal_settings (
          user_id TEXT PRIMARY KEY NOT NULL,
          frequency TEXT NOT NULL DEFAULT 'weekly'
            CHECK (frequency IN ('weekly', 'daily')),
          target_category_id TEXT,
          updated_at TEXT NOT NULL
        );
      `);
    }

    db.execSync(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`);
  });
}

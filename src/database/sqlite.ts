import * as SQLite from 'expo-sqlite';
import { v4 as uuidv4 } from 'uuid';
import { runMigrations } from '@/database/migrations';
import {
  DEFAULT_HOME_CARDS_CONFIG,
  type Account,
  type AccountType,
  type HomeCardConfig,
  type Profile,
  type SyncOperation,
  type SyncQueueItem,
  type SyncStatus,
  type SyncableTableName,
  type ThemeMode,
  type Transaction,
  type TransactionType,
} from '@/types/database';

const DATABASE_NAME = 'mobfinance.db';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let isInitialized = false;

type QueueListener = () => void;
const queueListeners = new Set<QueueListener>();

function notifyQueueListeners(): void {
  queueListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Evita que erro em um listener interrompa os demais inscritos
    }
  });
}

export function subscribeSyncQueueChange(listener: QueueListener): () => void {
  queueListeners.add(listener);
  return () => {
    queueListeners.delete(listener);
  };
}

/**
 * Retorna a instância singleton do banco SQLite local.
 */
export function getDatabase(): SQLite.SQLiteDatabase {
  if (!dbInstance) {
    dbInstance = SQLite.openDatabaseSync(DATABASE_NAME);
  }
  return dbInstance;
}

/**
 * Inicializa o banco SQLite local e garante que todas as tabelas estejam criadas.
 */
export function initializeDatabase(): SQLite.SQLiteDatabase {
  const db = getDatabase();
  if (!isInitialized) {
    runMigrations(db);
    isInitialized = true;
  }
  return db;
}

/**
 * Gera um UUID v4 compatível com React Native (Hermes), Web e Node.
 */
export function generateUUID(): string {
  const globalCrypto = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: unknown } }).crypto;

  if (typeof globalCrypto?.randomUUID === 'function') {
    return globalCrypto.randomUUID();
  }

  if (typeof globalCrypto?.getRandomValues === 'function') {
    return uuidv4();
  }

  // Fallback RFC 4122 v4 caso o runtime JS não exponha WebCrypto
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

/**
 * Adiciona uma operação à fila local `sync_queue` para envio posterior ao Supabase.
 */
export function enqueueSync(
  tableName: SyncableTableName,
  recordId: string,
  operation: SyncOperation,
  payload: unknown
): void {
  const db = initializeDatabase();
  const createdAt = new Date().toISOString();
  const serializedPayload = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});

  db.runSync(
    `INSERT INTO sync_queue (table_name, record_id, operation, payload, created_at, retry_count)
     VALUES (?, ?, ?, ?, ?, 0)`,
    [tableName, recordId, operation, serializedPayload, createdAt]
  );

  notifyQueueListeners();
}

export function getPendingSyncCount(): number {
  const db = initializeDatabase();
  const row = db.getFirstSync<{ count: number }>('SELECT COUNT(*) as count FROM sync_queue');
  return row?.count ?? 0;
}

export function getPendingSyncItems(): SyncQueueItem[] {
  const db = initializeDatabase();
  return db.getAllSync<SyncQueueItem>('SELECT * FROM sync_queue ORDER BY id ASC');
}

export function removeSyncQueueItem(queueId: number): void {
  const db = initializeDatabase();
  db.runSync('DELETE FROM sync_queue WHERE id = ?', [queueId]);
  notifyQueueListeners();
}

export function incrementSyncRetry(queueId: number): void {
  const db = initializeDatabase();
  db.runSync('UPDATE sync_queue SET retry_count = retry_count + 1 WHERE id = ?', [queueId]);
  notifyQueueListeners();
}

const VALID_TABLES: ReadonlySet<SyncableTableName> = new Set([
  'profiles',
  'accounts',
  'categories',
  'tags',
  'credit_cards',
  'credit_card_invoices',
  'transactions',
  'credit_card_transactions',
  'monthly_budgets',
  'goals',
]);

export function markLocalRecordSynced(tableName: SyncableTableName, recordId: string): void {
  if (!VALID_TABLES.has(tableName)) {
    throw new Error(`Tabela inválida para sincronização: ${tableName}`);
  }
  const db = initializeDatabase();
  db.runSync(`UPDATE ${tableName} SET sync_status = 'synced' WHERE id = ?`, [recordId]);
  notifyQueueListeners();
}

// ---------------------------------------------------------------------------
// Helpers de conversão SQLite <-> Domínio TypeScript
// ---------------------------------------------------------------------------

interface RawProfileRow {
  id: string;
  email: string;
  full_name: string | null;
  default_account_id: string | null;
  planning_cc_mode: 'purchase_date' | 'due_date';
  biometric_enabled: number;
  theme_mode: ThemeMode;
  home_cards_config: string | null;
  sync_status: SyncStatus;
  updated_at: string;
}

interface RawAccountRow {
  id: string;
  user_id: string;
  name: string;
  type: AccountType;
  bank_preset: string | null;
  icon: string;
  color: string;
  initial_balance: number;
  current_balance: number;
  include_in_total: number;
  is_archived: number;
  sync_status: SyncStatus;
  updated_at: string;
}

interface RawTransactionRow {
  id: string;
  user_id: string;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  invoice_id: string | null;
  type: TransactionType;
  description: string;
  amount: number;
  date: string;
  is_paid: number;
  is_recurring: number;
  recurrence_rule: string | null;
  recurrence_group_id: string | null;
  is_favorite: number;
  is_ignored: number;
  notes: string | null;
  sync_status: SyncStatus;
  updated_at: string;
}

export function normalizeHomeCardsConfig(raw: unknown): HomeCardConfig[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return DEFAULT_HOME_CARDS_CONFIG;
  }

  const normalized = parsed
    .map((item, index): HomeCardConfig | null => {
      if (typeof item === 'string' && item.trim()) {
        return { id: item.trim(), visible: true, order: index };
      }
      if (item && typeof item === 'object' && 'id' in item) {
        const record = item as { id?: unknown; visible?: unknown; order?: unknown };
        if (typeof record.id === 'string' && record.id.trim()) {
          return {
            id: record.id.trim(),
            visible: typeof record.visible === 'boolean' ? record.visible : true,
            order: typeof record.order === 'number' ? record.order : index,
          };
        }
      }
      return null;
    })
    .filter((item): item is HomeCardConfig => item !== null);

  return normalized.length > 0 ? normalized : DEFAULT_HOME_CARDS_CONFIG;
}

export function getLocalProfile(userId: string): Profile | null {
  const db = initializeDatabase();
  const row = db.getFirstSync<RawProfileRow>('SELECT * FROM profiles WHERE id = ?', [userId]);
  if (!row) return null;

  return {
    ...row,
    biometric_enabled: Boolean(row.biometric_enabled),
    home_cards_config: normalizeHomeCardsConfig(row.home_cards_config),
  };
}

export function upsertLocalProfile(
  profile: Omit<Profile, 'sync_status' | 'updated_at' | 'home_cards_config'> & {
    home_cards_config?: HomeCardConfig[] | null;
    sync_status?: SyncStatus;
    updated_at?: string;
  },
  queueSync = true
): Profile {
  const db = initializeDatabase();
  const updatedAt = profile.updated_at ?? new Date().toISOString();
  const syncStatus: SyncStatus = profile.sync_status ?? (queueSync ? 'pending' : 'synced');
  const safeHomeCardsConfig = normalizeHomeCardsConfig(profile.home_cards_config);

  const record: Profile = {
    id: profile.id,
    email: profile.email,
    full_name: profile.full_name ?? null,
    default_account_id: profile.default_account_id ?? null,
    planning_cc_mode: profile.planning_cc_mode ?? 'due_date',
    biometric_enabled: Boolean(profile.biometric_enabled),
    theme_mode: profile.theme_mode ?? 'system',
    home_cards_config: safeHomeCardsConfig,
    sync_status: syncStatus,
    updated_at: updatedAt,
  };

  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO profiles (
         id, email, full_name, default_account_id, planning_cc_mode,
         biometric_enabled, theme_mode, home_cards_config, sync_status, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         email = excluded.email,
         full_name = excluded.full_name,
         default_account_id = excluded.default_account_id,
         planning_cc_mode = excluded.planning_cc_mode,
         biometric_enabled = excluded.biometric_enabled,
         theme_mode = excluded.theme_mode,
         home_cards_config = excluded.home_cards_config,
         sync_status = excluded.sync_status,
         updated_at = excluded.updated_at`,
      [
        record.id,
        record.email,
        record.full_name,
        record.default_account_id,
        record.planning_cc_mode,
        record.biometric_enabled ? 1 : 0,
        record.theme_mode,
        JSON.stringify(safeHomeCardsConfig),
        record.sync_status,
        record.updated_at,
      ]
    );

    if (queueSync) {
      enqueueSync('profiles', record.id, 'UPDATE', record);
    }
  });

  return record;
}

export interface CreateAccountInput {
  userId: string;
  name: string;
  type?: AccountType;
  bankPreset?: string | null;
  icon?: string;
  color?: string;
  initialBalance?: number;
  includeInTotal?: boolean;
}

/**
 * Cria uma conta bancária localmente (Offline-First) com `sync_status = 'pending'`
 * e enfileira a inserção na `sync_queue`.
 */
export function createAccountOffline(input: CreateAccountInput): Account {
  const db = initializeDatabase();
  const id = generateUUID();
  const updatedAt = new Date().toISOString();
  const initialBalance = Number.isFinite(input.initialBalance) ? Number(input.initialBalance) : 0;

  const account: Account = {
    id,
    user_id: input.userId,
    name: input.name.trim(),
    type: input.type ?? 'checking',
    bank_preset: input.bankPreset ?? null,
    icon: input.icon ?? 'landmark',
    color: input.color ?? '#5E35B1',
    initial_balance: initialBalance,
    current_balance: initialBalance,
    include_in_total: input.includeInTotal ?? true,
    is_archived: false,
    sync_status: 'pending',
    updated_at: updatedAt,
  };

  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO accounts (
         id, user_id, name, type, bank_preset, icon, color,
         initial_balance, current_balance, include_in_total, is_archived,
         sync_status, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        account.id,
        account.user_id,
        account.name,
        account.type,
        account.bank_preset,
        account.icon,
        account.color,
        account.initial_balance,
        account.current_balance,
        account.include_in_total ? 1 : 0,
        account.is_archived ? 1 : 0,
        account.sync_status,
        account.updated_at,
      ]
    );

    enqueueSync('accounts', account.id, 'INSERT', account);
  });

  return account;
}

export function getAccountsByUser(userId: string): Account[] {
  const db = initializeDatabase();
  const rows = db.getAllSync<RawAccountRow>(
    `SELECT * FROM accounts
     WHERE user_id = ? AND is_archived = 0 AND sync_status != 'deleted'
     ORDER BY updated_at DESC`,
    [userId]
  );

  return rows.map((row) => ({
    ...row,
    include_in_total: Boolean(row.include_in_total),
    is_archived: Boolean(row.is_archived),
  }));
}

/**
 * Retorna movimentações do usuário no mês de referência (`YYYY-MM`).
 */
export function getTransactionsByMonth(
  userId: string,
  yearMonth: string,
  limit = 10
): Transaction[] {
  const db = initializeDatabase();
  const monthPrefix = `${yearMonth}%`;
  const rows = db.getAllSync<RawTransactionRow>(
    `SELECT * FROM transactions
     WHERE user_id = ? AND date LIKE ? AND sync_status != 'deleted'
     ORDER BY date DESC, updated_at DESC
     LIMIT ?`,
    [userId, monthPrefix, limit]
  );

  return rows.map((row) => ({
    ...row,
    is_paid: Boolean(row.is_paid),
    is_recurring: Boolean(row.is_recurring),
    is_favorite: Boolean(row.is_favorite),
    is_ignored: Boolean(row.is_ignored),
  }));
}

/**
 * Calcula totais de receitas e despesas do mês (`YYYY-MM`),
 * desconsiderando transferências (RN-06) e lançamentos ignorados (RN-09).
 */
export function getMonthlyTotals(
  userId: string,
  yearMonth: string
): { income: number; expense: number } {
  const db = initializeDatabase();
  const monthPrefix = `${yearMonth}%`;
  const row = db.getFirstSync<{ income: number | null; expense: number | null }>(
    `SELECT
       SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END) as income,
       SUM(CASE WHEN type = 'expense' THEN ABS(amount) ELSE 0 END) as expense
     FROM transactions
     WHERE user_id = ? AND date LIKE ? AND is_ignored = 0 AND sync_status != 'deleted'`,
    [userId, monthPrefix]
  );

  return {
    income: row?.income ?? 0,
    expense: row?.expense ?? 0,
  };
}

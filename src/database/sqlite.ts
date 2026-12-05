import * as SQLite from 'expo-sqlite';
import { v4 as uuidv4 } from 'uuid';
import { runMigrations } from '@/database/migrations';
import {
  DEFAULT_HOME_CARDS_CONFIG,
  HOME_CARD_VIEW_MODES,
  type Account,
  type AccountType,
  type Budget,
  type Category,
  type CategoryType,
  type CreditCard,
  type CreditCardInvoice,
  type CreditCardTransaction,
  type Goal,
  type HomeCardId,
  type InvoiceStatus,
  type HomeCardConfig,
  type HomeCardViewMode,
  type PlanningSpendingGoal,
  type SpendingGoalFrequency,
  type Profile,
  type SyncOperation,
  type SyncQueueItem,
  type SyncStatus,
  type SyncableTableName,
  type ThemeMode,
  type Tag,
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
  db.runSync(
    `UPDATE ${tableName} SET sync_status = 'synced' WHERE id = ? AND sync_status != 'deleted'`,
    [recordId]
  );
  notifyQueueListeners();
}

export function purgeLocalDeletedRecord(tableName: SyncableTableName, recordId: string): void {
  if (!VALID_TABLES.has(tableName)) {
    throw new Error(`Tabela inválida para limpeza local: ${tableName}`);
  }
  const db = initializeDatabase();
  db.runSync(
    `DELETE FROM ${tableName} WHERE id = ? AND sync_status = 'deleted'`,
    [recordId]
  );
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

interface RawCreditCardRow {
  id: string;
  user_id: string;
  name: string;
  brand_preset: string | null;
  icon: string;
  color: string;
  credit_limit: number;
  closing_day: number;
  due_day: number;
  default_payment_account_id: string | null;
  is_archived: number;
  sync_status: SyncStatus;
  updated_at: string;
}

interface RawCreditCardInvoiceRow {
  id: string;
  user_id: string;
  credit_card_id: string;
  reference_month: string;
  closing_date: string;
  due_date: string;
  total_amount: number;
  paid_amount: number;
  status: InvoiceStatus;
  paid_at: string | null;
  paid_account_id: string | null;
  sync_status: SyncStatus;
  updated_at: string;
}

interface RawCreditCardTransactionRow {
  id: string;
  user_id: string;
  credit_card_id: string;
  invoice_id: string;
  category_id: string | null;
  description: string;
  amount: number;
  purchase_date: string;
  installment_current: number;
  installment_total: number;
  installment_group_id: string | null;
  type: CreditCardTransaction['type'];
  is_ignored: number;
  sync_status: SyncStatus;
  updated_at: string;
}

interface RawCategoryRow {
  id: string;
  user_id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  is_archived: number;
  sync_status: SyncStatus;
  updated_at: string;
}

interface RawMonthlyBudgetRow {
  id: string;
  user_id: string;
  reference_month: string;
  category_id: string | null;
  planned_amount: number;
  sync_status: SyncStatus;
  updated_at: string;
}

interface RawGoalRow {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  deadline: string | null;
  icon: string;
  color: string;
  is_completed: number;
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

export interface TransactionInput {
  userId: string;
  type: Exclude<TransactionType, 'adjustment'>;
  description: string;
  amount: number;
  date: string;
  accountId: string;
  destinationAccountId?: string | null;
  categoryId?: string | null;
  isPaid: boolean;
  isIgnored?: boolean;
  notes?: string | null;
  localDetails?: TransactionLocalDetails;
}

export interface CreateTransactionInput extends TransactionInput {
  repeatMonths?: number;
  repeatMode?: 'monthly' | 'weekly' | 'installments';
}

export interface TransactionLocalDetails {
  tagIds: string[];
  reminderAt: string | null;
  attachmentUri: string | null;
  attachmentName: string | null;
}

export function normalizeHomeCardsConfig(raw: unknown): HomeCardConfig[] {
  const defaultConfig = DEFAULT_HOME_CARDS_CONFIG.map((item) => ({ ...item }));
  const isHomeCardId = (id: string): id is HomeCardId =>
    DEFAULT_HOME_CARDS_CONFIG.some((item) => item.id === id);
  const legacyIds: Record<string, HomeCardId> = {
    accounts_list: 'accounts',
    balance_summary: 'monthly_balance',
    monthly_flow: 'monthly_balance',
  };
  const normalizeViewMode = (id: HomeCardId, value: unknown): HomeCardViewMode => {
    const supportedModes = HOME_CARD_VIEW_MODES[id];
    if (typeof value === 'string') {
      const requestedMode = supportedModes.find((mode) => mode === value);
      if (requestedMode) return requestedMode;
      if (value === 'compact') {
        return supportedModes.includes('compact') ? 'compact' : supportedModes[1] ?? supportedModes[0];
      }
    }
    return supportedModes[0] ?? 'detailed';
  };
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }

  if (!Array.isArray(parsed)) return defaultConfig;

  const normalized = parsed
    .map((item, index): HomeCardConfig | null => {
      if (typeof item === 'string' && item.trim()) {
        const candidateId = item.trim();
        const id = isHomeCardId(candidateId) ? candidateId : legacyIds[candidateId];
        return id
          ? { id, visible: true, order: index, viewMode: normalizeViewMode(id, 'detailed') }
          : null;
      }
      if (item && typeof item === 'object' && 'id' in item) {
        const record = item as {
          id?: unknown;
          visible?: unknown;
          order?: unknown;
          viewMode?: unknown;
        };
        const candidateId = typeof record.id === 'string' ? record.id.trim() : '';
        const id = isHomeCardId(candidateId) ? candidateId : legacyIds[candidateId];
        if (id) {
          return {
            id,
            visible: typeof record.visible === 'boolean' ? record.visible : true,
            order:
              typeof record.order === 'number' && Number.isSafeInteger(record.order)
                ? record.order
                : index,
            viewMode: normalizeViewMode(id, record.viewMode),
          };
        }
      }
      return null;
    })
    .filter((item): item is HomeCardConfig => item !== null);

  const unique: HomeCardConfig[] = [];
  const seenIds = new Set<HomeCardId>();
  for (const item of normalized.sort((a, b) => a.order - b.order)) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    unique.push(item);
  }
  if (unique.length === 0) return defaultConfig;

  for (const item of defaultConfig) {
    if (!seenIds.has(item.id)) {
      seenIds.add(item.id);
      unique.push({ ...item, order: unique.length });
    }
  }
  return unique.map((item, order) => ({ ...item, order }));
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

export function saveHomeCardsConfigOffline(userId: string, config: HomeCardConfig[]): void {
  if (!userId) throw new Error('Usuário inválido para atualizar a tela inicial.');
  const db = initializeDatabase();
  const profile = getLocalProfile(userId);
  if (!profile) throw new Error('O perfil local não foi encontrado.');

  const updatedAt = new Date().toISOString();
  const updatedProfile: Profile = {
    ...profile,
    home_cards_config: normalizeHomeCardsConfig(config),
    sync_status: 'pending',
    updated_at: updatedAt,
  };

  db.withTransactionSync(() => {
    db.runSync(
      `UPDATE profiles
       SET home_cards_config = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ?`,
      [JSON.stringify(updatedProfile.home_cards_config), updatedAt, userId]
    );
    enqueueSync('profiles', userId, 'UPDATE', updatedProfile);
  });
}

export function updateHomeCardsConfigOffline(userId: string, config: HomeCardConfig[]): void {
  saveHomeCardsConfigOffline(userId, config);
}

export function getPlanningSpendingGoal(userId: string): PlanningSpendingGoal | null {
  if (!userId) throw new Error('Usuário inválido para consultar a meta de gastos.');
  const db = initializeDatabase();
  return db.getFirstSync<PlanningSpendingGoal>(
    `SELECT user_id, frequency, target_category_id, updated_at
     FROM planning_spending_goal_settings
     WHERE user_id = ?`,
    [userId]
  );
}

export function updatePlanningSpendingGoalOffline(input: {
  userId: string;
  frequency: SpendingGoalFrequency;
  targetCategoryId: string | null;
}): PlanningSpendingGoal {
  const { userId, frequency, targetCategoryId } = input;
  if (!userId) throw new Error('Usuário inválido para salvar a meta de gastos.');
  if (frequency !== 'weekly' && frequency !== 'daily') {
    throw new Error('A frequência da meta de gastos é inválida.');
  }

  const db = initializeDatabase();
  if (targetCategoryId) {
    const category = db.getFirstSync<{ id: string }>(
      `SELECT id FROM categories
       WHERE id = ? AND user_id = ? AND type IN ('expense', 'both')
         AND is_archived = 0 AND sync_status != 'deleted'`,
      [targetCategoryId, userId]
    );
    if (!category) throw new Error('A categoria selecionada não está disponível.');
  }

  const goal: PlanningSpendingGoal = {
    user_id: userId,
    frequency,
    target_category_id: targetCategoryId,
    updated_at: new Date().toISOString(),
  };
  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO planning_spending_goal_settings (
         user_id, frequency, target_category_id, updated_at
       ) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         frequency = excluded.frequency,
         target_category_id = excluded.target_category_id,
         updated_at = excluded.updated_at`,
      [goal.user_id, goal.frequency, goal.target_category_id, goal.updated_at]
    );
  });
  return goal;
}

export type BudgetCreditCardMode = 'purchase_date' | 'invoice_date';

export function updatePlanningCreditCardModeOffline(
  userId: string,
  mode: BudgetCreditCardMode
): void {
  if (!userId) throw new Error('Usuário inválido para atualizar o planejamento.');
  const db = initializeDatabase();
  const profile = getLocalProfile(userId);
  if (!profile) throw new Error('O perfil local não foi encontrado.');

  // The existing profile schema stores invoice-based planning as "due_date".
  const storedMode = mode === 'purchase_date' ? 'purchase_date' : 'due_date';
  const updatedProfile: Profile = {
    ...profile,
    planning_cc_mode: storedMode,
    sync_status: 'pending',
    updated_at: new Date().toISOString(),
  };

  db.withTransactionSync(() => {
    db.runSync(
      `UPDATE profiles
       SET planning_cc_mode = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ?`,
      [storedMode, updatedProfile.updated_at, userId]
    );
    enqueueSync('profiles', userId, 'UPDATE', updatedProfile);
  });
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

export function getAllAccountsByUser(userId: string): Account[] {
  const db = initializeDatabase();
  const rows = db.getAllSync<RawAccountRow>(
    `SELECT * FROM accounts
     WHERE user_id = ? AND sync_status != 'deleted'
     ORDER BY is_archived ASC, name COLLATE NOCASE ASC`,
    [userId]
  );

  return rows.map((row) => ({
    ...row,
    include_in_total: Boolean(row.include_in_total),
    is_archived: Boolean(row.is_archived),
  }));
}

export function updateAccountOffline(
  id: string,
  userId: string,
  updates: {
    name: string;
    type: AccountType;
    bank_preset: string;
    icon: string;
    color: string;
    include_in_total: boolean;
  }
): Account {
  const db = initializeDatabase();
  let updatedAccount: Account | null = null;

  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawAccountRow>(
      `SELECT * FROM accounts WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [id, userId]
    );
    if (!row) {
      throw new Error('A conta não foi encontrada para este usuário.');
    }

    const name = updates.name.trim();
    if (!name) {
      throw new Error('O nome da conta não pode ficar vazio.');
    }

    const updatedAt = new Date().toISOString();
    updatedAccount = {
      ...row,
      name,
      type: updates.type,
      bank_preset: updates.bank_preset,
      icon: updates.icon,
      color: updates.color,
      include_in_total: updates.include_in_total,
      is_archived: Boolean(row.is_archived),
      sync_status: 'pending',
      updated_at: updatedAt,
    };

    db.runSync(
      `UPDATE accounts SET
        name = ?, type = ?, bank_preset = ?, icon = ?, color = ?,
        include_in_total = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        updatedAccount.name,
        updatedAccount.type,
        updatedAccount.bank_preset,
        updatedAccount.icon,
        updatedAccount.color,
        updatedAccount.include_in_total ? 1 : 0,
        updatedAt,
        id,
        userId,
      ]
    );
    enqueueSync('accounts', id, 'UPDATE', updatedAccount);
  });

  if (!updatedAccount) {
    throw new Error('Não foi possível atualizar a conta.');
  }
  return updatedAccount;
}

export function adjustAccountBalanceOffline(
  accountId: string,
  userId: string,
  newBalance: number
): void {
  if (!Number.isFinite(newBalance)) {
    throw new Error('Informe um saldo válido.');
  }

  const db = initializeDatabase();
  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawAccountRow>(
      `SELECT * FROM accounts WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [accountId, userId]
    );
    if (!row) {
      throw new Error('A conta não foi encontrada para este usuário.');
    }

    const delta = newBalance - row.current_balance;
    if (Math.abs(delta) === 0) return;

    const updatedAt = new Date().toISOString();
    const updatedAccount: Account = {
      ...row,
      current_balance: newBalance,
      include_in_total: Boolean(row.include_in_total),
      is_archived: Boolean(row.is_archived),
      sync_status: 'pending',
      updated_at: updatedAt,
    };
    const today = new Date();
    const adjustmentDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(today.getDate()).padStart(2, '0')}`;
    const adjustment: Transaction = {
      id: generateUUID(),
      user_id: userId,
      account_id: accountId,
      destination_account_id: null,
      category_id: null,
      invoice_id: null,
      type: 'adjustment',
      description: 'Reajuste de saldo',
      amount: delta,
      date: adjustmentDate,
      is_paid: true,
      is_recurring: false,
      recurrence_rule: null,
      recurrence_group_id: null,
      is_favorite: false,
      is_ignored: true,
      notes: null,
      sync_status: 'pending',
      updated_at: updatedAt,
    };

    db.runSync(
      `UPDATE accounts SET current_balance = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [newBalance, updatedAt, accountId, userId]
    );
    enqueueSync('accounts', accountId, 'UPDATE', updatedAccount);

    db.runSync(
      `INSERT INTO transactions (
        id, user_id, account_id, destination_account_id, category_id, invoice_id,
        type, description, amount, date, is_paid, is_recurring, recurrence_rule,
        recurrence_group_id, is_favorite, is_ignored, notes, sync_status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        adjustment.id,
        adjustment.user_id,
        adjustment.account_id,
        adjustment.destination_account_id,
        adjustment.category_id,
        adjustment.invoice_id,
        adjustment.type,
        adjustment.description,
        adjustment.amount,
        adjustment.date,
        1,
        0,
        null,
        null,
        0,
        1,
        null,
        adjustment.sync_status,
        adjustment.updated_at,
      ]
    );
    enqueueSync('transactions', adjustment.id, 'INSERT', adjustment);
  });
}

export function toggleArchiveAccountOffline(
  accountId: string,
  userId: string,
  archive: boolean
): Account {
  const db = initializeDatabase();
  let updatedAccount: Account | null = null;

  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawAccountRow>(
      `SELECT * FROM accounts WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [accountId, userId]
    );
    if (!row) {
      throw new Error('A conta não foi encontrada para este usuário.');
    }

    const updatedAt = new Date().toISOString();
    updatedAccount = {
      ...row,
      is_archived: archive,
      include_in_total: Boolean(row.include_in_total),
      sync_status: 'pending',
      updated_at: updatedAt,
    };
    db.runSync(
      `UPDATE accounts SET is_archived = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [archive ? 1 : 0, updatedAt, accountId, userId]
    );
    enqueueSync('accounts', accountId, 'UPDATE', updatedAccount);
  });

  if (!updatedAccount) {
    throw new Error('Não foi possível alterar o arquivamento da conta.');
  }
  return updatedAccount;
}

export function getCreditCardsByUser(userId: string): CreditCard[] {
  const db = initializeDatabase();
  const rows = db.getAllSync<RawCreditCardRow>(
    `SELECT * FROM credit_cards
     WHERE user_id = ? AND is_archived = 0 AND sync_status != 'deleted'
     ORDER BY updated_at DESC`,
    [userId]
  );

  return rows.map((row) => ({
    ...row,
    is_archived: Boolean(row.is_archived),
  }));
}

export function getCreditCardsLinkedToAccount(accountId: string, userId: string): CreditCard[] {
  if (!accountId || !userId) {
    throw new Error('Informe uma conta e um usuário para consultar os cartões vinculados.');
  }
  const db = initializeDatabase();
  const rows = db.getAllSync<RawCreditCardRow>(
    `SELECT * FROM credit_cards
     WHERE default_payment_account_id = ? AND user_id = ?
       AND is_archived = 0 AND sync_status != 'deleted'
     ORDER BY updated_at DESC`,
    [accountId, userId]
  );
  return rows.map(mapCreditCardRow);
}

function mapCreditCardRow(row: RawCreditCardRow): CreditCard {
  return {
    ...row,
    is_archived: Boolean(row.is_archived),
  };
}

function mapCreditCardInvoiceRow(row: RawCreditCardInvoiceRow): CreditCardInvoice {
  return { ...row };
}

function mapCreditCardTransactionRow(row: RawCreditCardTransactionRow): CreditCardTransaction {
  return {
    ...row,
    is_ignored: Boolean(row.is_ignored),
  };
}

export function getAllCreditCardsByUser(userId: string): CreditCard[] {
  const db = initializeDatabase();
  return db
    .getAllSync<RawCreditCardRow>(
      `SELECT * FROM credit_cards
       WHERE user_id = ? AND sync_status != 'deleted'
       ORDER BY is_archived ASC, name COLLATE NOCASE ASC`,
      [userId]
    )
    .map(mapCreditCardRow);
}

export type CreditCardTransactionWithCard = CreditCardTransaction & {
  cardName: string;
  cardColor: string;
};

export function getCreditCardTransactionsByMonth(
  userId: string,
  yearMonth: string
): CreditCardTransactionWithCard[] {
  const db = initializeDatabase();
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
    throw new Error('O mês deve estar no formato AAAA-MM.');
  }
  const rows = db.getAllSync<
    RawCreditCardTransactionRow & { card_name: string; card_color: string }
  >(
    `SELECT cct.*, cc.name AS card_name, cc.color AS card_color
     FROM credit_card_transactions cct
     JOIN credit_cards cc ON cc.id = cct.credit_card_id
     WHERE cct.user_id = ? AND cct.purchase_date LIKE ? AND cct.sync_status != 'deleted'
     ORDER BY cct.purchase_date DESC, cct.updated_at DESC`,
    [userId, `${yearMonth}%`]
  );
  return rows.map((row) => ({
    ...mapCreditCardTransactionRow(row),
    cardName: row.card_name,
    cardColor: row.card_color,
  }));
}

export function findCreditCardTransactionForTransaction(
  userId: string,
  transaction: Pick<Transaction, 'invoice_id' | 'description' | 'amount'>
): CreditCardTransaction | null {
  if (!transaction.invoice_id) return null;
  const db = initializeDatabase();
  const exactRow = db.getFirstSync<RawCreditCardTransactionRow>(
    `SELECT * FROM credit_card_transactions
     WHERE invoice_id = ? AND user_id = ? AND sync_status != 'deleted'
       AND description = ? AND ABS(amount - ?) < 0.001
     ORDER BY purchase_date DESC, updated_at DESC LIMIT 1`,
    [transaction.invoice_id, userId, transaction.description, transaction.amount]
  );
  if (exactRow) return mapCreditCardTransactionRow(exactRow);

  const amountRow = db.getFirstSync<RawCreditCardTransactionRow>(
    `SELECT * FROM credit_card_transactions
     WHERE invoice_id = ? AND user_id = ? AND sync_status != 'deleted'
       AND ABS(amount - ?) < 0.001
     ORDER BY purchase_date DESC, updated_at DESC LIMIT 1`,
    [transaction.invoice_id, userId, transaction.amount]
  );
  return amountRow ? mapCreditCardTransactionRow(amountRow) : null;
}

function recalculateCreditCardInvoiceTotal(
  db: SQLite.SQLiteDatabase,
  invoiceId: string,
  userId: string
): void {
  const row = db.getFirstSync<{ total_amount: number }>(
    `SELECT COALESCE(SUM(
       CASE
         WHEN type = 'refund' THEN -ABS(amount)
         WHEN type = 'adjustment' THEN amount
         ELSE ABS(amount)
       END
     ), 0) AS total_amount
     FROM credit_card_transactions
     WHERE invoice_id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [invoiceId, userId]
  );
  const existingInvoice = db.getFirstSync<RawCreditCardInvoiceRow>(
    `SELECT * FROM credit_card_invoices WHERE id = ? AND user_id = ?`,
    [invoiceId, userId]
  );
  if (!existingInvoice) return;

  const totalAmount = Math.max(0, Math.round((row?.total_amount ?? 0) * 100) / 100);
  const paidAmount = Math.round(existingInvoice.paid_amount * 100) / 100;
  const todayIso = new Date().toISOString().slice(0, 10);
  const defaultUnpaidStatus: InvoiceStatus =
    existingInvoice.closing_date <= todayIso ? 'closed' : 'open';

  let nextStatus: InvoiceStatus = existingInvoice.status;
  if (paidAmount > 0 && totalAmount <= paidAmount + 0.001) {
    nextStatus = 'paid';
  } else if (paidAmount > 0 && totalAmount > paidAmount + 0.001) {
    nextStatus = 'partial';
  } else if (existingInvoice.status === 'paid' || existingInvoice.status === 'partial') {
    nextStatus = defaultUnpaidStatus;
  }

  const updatedAt = new Date().toISOString();
  db.runSync(
    `UPDATE credit_card_invoices
     SET total_amount = ?, status = ?, sync_status = 'pending', updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [totalAmount, nextStatus, updatedAt, invoiceId, userId]
  );
  const invoice = db.getFirstSync<RawCreditCardInvoiceRow>(
    `SELECT * FROM credit_card_invoices WHERE id = ? AND user_id = ?`,
    [invoiceId, userId]
  );
  if (invoice) {
    enqueueSync('credit_card_invoices', invoiceId, 'UPDATE', mapCreditCardInvoiceRow(invoice));
  }
}

export function updateCardExpenseOffline(
  id: string,
  userId: string,
  input: {
    creditCardId: string;
    categoryId: string | null;
    description: string;
    amount: number;
    purchaseDate: string;
    isIgnored: boolean;
    localDetails?: TransactionLocalDetails;
  }
): CreditCardTransaction {
  const db = initializeDatabase();
  validateTransactionDate(input.purchaseDate);
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Informe um valor válido maior que zero.');
  }
  const existingRow = db.getFirstSync<RawCreditCardTransactionRow>(
    `SELECT * FROM credit_card_transactions
     WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [id, userId]
  );
  if (!existingRow) throw new Error('Compra no cartão não encontrada.');
  const cardRow = db.getFirstSync<RawCreditCardRow>(
    `SELECT * FROM credit_cards
     WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [input.creditCardId, userId]
  );
  if (!cardRow) throw new Error('Selecione um cartão válido.');
  const card = mapCreditCardRow(cardRow);

  let updatedCardTransaction: CreditCardTransaction | null = null;
  db.withTransactionSync(() => {
    const existing = mapCreditCardTransactionRow(existingRow);
    const oldInvoiceId = existing.invoice_id;
    const referenceMonth = resolveInvoiceMonthForPurchase(input.purchaseDate, card.closing_day);
    const invoice = getOrCreateCreditCardInvoice(db, userId, card, referenceMonth);
    if (invoice.status === 'paid') throw new Error('Não é possível editar uma compra em fatura paga.');

    const updatedAt = new Date().toISOString();
    updatedCardTransaction = {
      ...existing,
      credit_card_id: card.id,
      invoice_id: invoice.id,
      category_id: input.categoryId,
      description: input.description.trim() || 'Despesa',
      amount: input.amount,
      purchase_date: input.purchaseDate,
      is_ignored: input.isIgnored,
      sync_status: 'pending',
      updated_at: updatedAt,
    };
    db.runSync(
      `UPDATE credit_card_transactions
       SET credit_card_id = ?, invoice_id = ?, category_id = ?, description = ?, amount = ?,
           purchase_date = ?, is_ignored = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        card.id,
        invoice.id,
        input.categoryId,
        updatedCardTransaction.description,
        input.amount,
        input.purchaseDate,
        input.isIgnored ? 1 : 0,
        updatedAt,
        id,
        userId,
      ]
    );
    enqueueSync('credit_card_transactions', id, 'UPDATE', updatedCardTransaction);

    const matchingTransaction =
      db.getFirstSync<RawTransactionRow>(
        `SELECT * FROM transactions
         WHERE invoice_id = ? AND user_id = ? AND type = 'expense' AND sync_status != 'deleted'
           AND description = ? AND ABS(amount - ?) < 0.001
         ORDER BY date ASC LIMIT 1`,
        [oldInvoiceId, userId, existing.description, existing.amount]
      ) ??
      db.getFirstSync<RawTransactionRow>(
        `SELECT * FROM transactions
         WHERE invoice_id = ? AND user_id = ? AND type = 'expense' AND sync_status != 'deleted'
           AND ABS(amount - ?) < 0.001
         ORDER BY date ASC LIMIT 1`,
        [oldInvoiceId, userId, existing.amount]
      );
    if (matchingTransaction) {
      const regular = mapTransactionRow(matchingTransaction);
      const updatedRegular: Transaction = {
        ...regular,
        invoice_id: invoice.id,
        category_id: input.categoryId,
        description: updatedCardTransaction.description,
        amount: input.amount,
        date: input.purchaseDate,
        is_ignored: input.isIgnored,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE transactions
         SET invoice_id = ?, category_id = ?, description = ?, amount = ?, date = ?,
             is_ignored = ?, sync_status = 'pending', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [
          invoice.id,
          input.categoryId,
          updatedRegular.description,
          input.amount,
          input.purchaseDate,
          input.isIgnored ? 1 : 0,
          updatedAt,
          regular.id,
          userId,
        ]
      );
      saveTransactionLocalDetails(
        db,
        regular.id,
        userId,
        input.localDetails,
        updatedAt
      );
      enqueueSync('transactions', regular.id, 'UPDATE', updatedRegular);
    }

    recalculateCreditCardInvoiceTotal(db, oldInvoiceId, userId);
    if (invoice.id !== oldInvoiceId) {
      recalculateCreditCardInvoiceTotal(db, invoice.id, userId);
    }
  });

  if (!updatedCardTransaction) throw new Error('Não foi possível atualizar a compra.');
  return updatedCardTransaction;
}

export function deleteCardExpenseOffline(id: string, userId: string): void {
  const db = initializeDatabase();
  const existingRow = db.getFirstSync<RawCreditCardTransactionRow>(
    `SELECT * FROM credit_card_transactions
     WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [id, userId]
  );
  if (!existingRow) throw new Error('Compra no cartão não encontrada.');
  const existing = mapCreditCardTransactionRow(existingRow);

  db.withTransactionSync(() => {
    const rawItems = existing.installment_group_id
      ? db.getAllSync<RawCreditCardTransactionRow>(
          `SELECT * FROM credit_card_transactions
           WHERE installment_group_id = ? AND user_id = ? AND sync_status != 'deleted'`,
          [existing.installment_group_id, userId]
        )
      : [existingRow];
    const items = rawItems.map(mapCreditCardTransactionRow);
    const affectedInvoiceIds = [...new Set(items.map((item) => item.invoice_id))];

    for (const invoiceId of affectedInvoiceIds) {
      const invoiceRow = db.getFirstSync<RawCreditCardInvoiceRow>(
        `SELECT * FROM credit_card_invoices
         WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
        [invoiceId, userId]
      );
      if (invoiceRow?.status === 'paid') {
        throw new Error('Não é possível excluir lançamentos de uma fatura já paga.');
      }
    }

    const updatedAt = new Date().toISOString();
    for (const item of items) {
      const deletedCardTransaction: CreditCardTransaction = {
        ...item,
        sync_status: 'deleted',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE credit_card_transactions
         SET sync_status = 'deleted', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, item.id, userId]
      );
      enqueueSync('credit_card_transactions', item.id, 'DELETE', deletedCardTransaction);

      const matchingTransaction =
        db.getFirstSync<RawTransactionRow>(
          `SELECT * FROM transactions
           WHERE invoice_id = ? AND user_id = ? AND type = 'expense' AND sync_status != 'deleted'
             AND description = ? AND ABS(amount - ?) < 0.001
           ORDER BY date ASC LIMIT 1`,
          [item.invoice_id, userId, item.description, item.amount]
        ) ??
        db.getFirstSync<RawTransactionRow>(
          `SELECT * FROM transactions
           WHERE invoice_id = ? AND user_id = ? AND type = 'expense' AND sync_status != 'deleted'
             AND ABS(amount - ?) < 0.001
           ORDER BY date ASC LIMIT 1`,
          [item.invoice_id, userId, item.amount]
        );
      if (matchingTransaction) {
        const regular = mapTransactionRow(matchingTransaction);
        const deletedRegular: Transaction = {
          ...regular,
          sync_status: 'deleted',
          updated_at: updatedAt,
        };
        db.runSync(
          `UPDATE transactions
           SET sync_status = 'deleted', updated_at = ?
           WHERE id = ? AND user_id = ?`,
          [updatedAt, regular.id, userId]
        );
        db.runSync(
          `DELETE FROM transaction_metadata WHERE transaction_id = ? AND user_id = ?`,
          [regular.id, userId]
        );
        enqueueSync('transactions', regular.id, 'DELETE', deletedRegular);
      }
    }

    affectedInvoiceIds.forEach((invoiceId) =>
      recalculateCreditCardInvoiceTotal(db, invoiceId, userId)
    );
  });
}

export interface CreditCardInput {
  userId: string;
  name: string;
  brand: string;
  color: string;
  creditLimit: number;
  closingDay: number;
  dueDay: number;
  defaultAccountId?: string | null;
}

export interface CreditCardUpdates {
  name: string;
  brand: string;
  color: string;
  creditLimit: number;
  closingDay: number;
  dueDay: number;
  defaultAccountId?: string | null;
}

function validateCreditCardFields(fields: Omit<CreditCardInput, 'userId' | 'defaultAccountId'>) {
  const name = fields.name.trim();
  const brand = fields.brand.trim();
  if (!name) throw new Error('Informe o nome do cartão.');
  if (!brand) throw new Error('Selecione a bandeira do cartão.');
  if (!Number.isFinite(fields.creditLimit) || fields.creditLimit < 0) {
    throw new Error('Informe um limite válido.');
  }
  if (!Number.isSafeInteger(fields.closingDay) || fields.closingDay < 1 || fields.closingDay > 31) {
    throw new Error('O dia de fechamento deve estar entre 1 e 31.');
  }
  if (!Number.isSafeInteger(fields.dueDay) || fields.dueDay < 1 || fields.dueDay > 31) {
    throw new Error('O dia de vencimento deve estar entre 1 e 31.');
  }
  return { ...fields, name, brand };
}

function validateDefaultPaymentAccount(
  db: SQLite.SQLiteDatabase,
  userId: string,
  accountId: string | null | undefined
): string | null {
  if (!accountId) return null;
  const account = db.getFirstSync<{ id: string }>(
    `SELECT id FROM accounts
     WHERE id = ? AND user_id = ? AND is_archived = 0 AND sync_status != 'deleted'`,
    [accountId, userId]
  );
  if (!account) throw new Error('A conta padrão selecionada não está disponível.');
  return account.id;
}

export function createCreditCardOffline(input: CreditCardInput): CreditCard {
  const db = initializeDatabase();
  if (!input.userId) throw new Error('Usuário inválido para criar o cartão.');
  const fields = validateCreditCardFields(input);
  const defaultAccountId = validateDefaultPaymentAccount(
    db,
    input.userId,
    input.defaultAccountId
  );
  const card: CreditCard = {
    id: generateUUID(),
    user_id: input.userId,
    name: fields.name,
    brand_preset: fields.brand,
    icon: 'credit-card',
    color: fields.color,
    credit_limit: fields.creditLimit,
    closing_day: fields.closingDay,
    due_day: fields.dueDay,
    default_payment_account_id: defaultAccountId,
    is_archived: false,
    sync_status: 'pending',
    updated_at: new Date().toISOString(),
  };

  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO credit_cards (
         id, user_id, name, brand_preset, icon, color, credit_limit,
         closing_day, due_day, default_payment_account_id, is_archived, sync_status, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending', ?)`,
      [
        card.id,
        card.user_id,
        card.name,
        card.brand_preset,
        card.icon,
        card.color,
        card.credit_limit,
        card.closing_day,
        card.due_day,
        card.default_payment_account_id,
        card.updated_at,
      ]
    );
    enqueueSync('credit_cards', card.id, 'INSERT', card);
  });

  return card;
}

export function updateCreditCardOffline(
  cardId: string,
  userId: string,
  updates: CreditCardUpdates
): CreditCard {
  const db = initializeDatabase();
  let updatedCard: CreditCard | null = null;
  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawCreditCardRow>(
      `SELECT * FROM credit_cards
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [cardId, userId]
    );
    if (!row) throw new Error('O cartão não foi encontrado para este usuário.');

    const fields = validateCreditCardFields({ ...updates });
    const defaultAccountId = validateDefaultPaymentAccount(
      db,
      userId,
      updates.defaultAccountId === undefined
        ? row.default_payment_account_id
        : updates.defaultAccountId
    );
    const updatedAt = new Date().toISOString();
    updatedCard = {
      ...row,
      name: fields.name,
      brand_preset: fields.brand,
      color: fields.color,
      credit_limit: fields.creditLimit,
      closing_day: fields.closingDay,
      due_day: fields.dueDay,
      default_payment_account_id: defaultAccountId,
      is_archived: Boolean(row.is_archived),
      sync_status: 'pending',
      updated_at: updatedAt,
    };

    db.runSync(
      `UPDATE credit_cards SET
         name = ?, brand_preset = ?, color = ?, credit_limit = ?,
         closing_day = ?, due_day = ?, default_payment_account_id = ?,
         sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        updatedCard.name,
        updatedCard.brand_preset,
        updatedCard.color,
        updatedCard.credit_limit,
        updatedCard.closing_day,
        updatedCard.due_day,
        updatedCard.default_payment_account_id,
        updatedAt,
        cardId,
        userId,
      ]
    );
    enqueueSync('credit_cards', cardId, 'UPDATE', updatedCard);
  });

  if (!updatedCard) throw new Error('Não foi possível atualizar o cartão.');
  return updatedCard;
}

export function toggleArchiveCreditCardOffline(
  cardId: string,
  userId: string,
  archive: boolean
): void {
  const db = initializeDatabase();
  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawCreditCardRow>(
      `SELECT * FROM credit_cards
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [cardId, userId]
    );
    if (!row) throw new Error('O cartão não foi encontrado para este usuário.');
    const updatedAt = new Date().toISOString();
    const updatedCard: CreditCard = {
      ...row,
      is_archived: archive,
      sync_status: 'pending',
      updated_at: updatedAt,
    };
    db.runSync(
      `UPDATE credit_cards SET is_archived = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [archive ? 1 : 0, updatedAt, cardId, userId]
    );
    enqueueSync('credit_cards', cardId, 'UPDATE', updatedCard);
  });
}

export function deleteCreditCardOffline(cardId: string, userId: string): void {
  const db = initializeDatabase();
  db.withTransactionSync(() => {
    const cardRow = db.getFirstSync<RawCreditCardRow>(
      `SELECT * FROM credit_cards
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [cardId, userId]
    );
    if (!cardRow) throw new Error('O cartão não foi encontrado para este usuário.');
    const invoiceRows = db.getAllSync<RawCreditCardInvoiceRow>(
      `SELECT * FROM credit_card_invoices
       WHERE credit_card_id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [cardId, userId]
    );
    const updatedAt = new Date().toISOString();
    const linkedTransactions = db.getAllSync<RawTransactionRow>(
      `SELECT transactions.* FROM transactions
       INNER JOIN credit_card_invoices AS invoices ON invoices.id = transactions.invoice_id
       WHERE invoices.credit_card_id = ? AND invoices.user_id = ?
         AND transactions.user_id = ? AND transactions.sync_status != 'deleted'`,
      [cardId, userId, userId]
    );

    for (const row of linkedTransactions) {
      const transaction = mapTransactionRow(row);
      applyTransactionBalanceImpact(db, transaction, -1, updatedAt);
      const deletedTransaction: Transaction = {
        ...transaction,
        sync_status: 'deleted',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE transactions SET sync_status = 'deleted', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, transaction.id, userId]
      );
      enqueueSync('transactions', transaction.id, 'DELETE', deletedTransaction);
    }

    const linkedCardTransactions = db.getAllSync<RawCreditCardTransactionRow>(
      `SELECT * FROM credit_card_transactions
       WHERE credit_card_id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [cardId, userId]
    );
    for (const row of linkedCardTransactions) {
      const deletedCardTransaction: CreditCardTransaction = {
        ...mapCreditCardTransactionRow(row),
        sync_status: 'deleted',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE credit_card_transactions SET sync_status = 'deleted', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, row.id, userId]
      );
      enqueueSync('credit_card_transactions', row.id, 'DELETE', deletedCardTransaction);
    }

    for (const row of invoiceRows) {
      const deletedInvoice: CreditCardInvoice = {
        ...mapCreditCardInvoiceRow(row),
        sync_status: 'deleted',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE credit_card_invoices SET sync_status = 'deleted', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, row.id, userId]
      );
      enqueueSync('credit_card_invoices', row.id, 'DELETE', deletedInvoice);
    }

    const deletedCard: CreditCard = {
      ...mapCreditCardRow(cardRow),
      sync_status: 'deleted',
      updated_at: updatedAt,
    };
    db.runSync(
      `UPDATE credit_cards SET sync_status = 'deleted', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [updatedAt, cardId, userId]
    );
    enqueueSync('credit_cards', cardId, 'DELETE', deletedCard);
  });
}

export function resolveInvoiceMonthForPurchase(
  purchaseDate: string,
  closingDay: number
): string {
  validateTransactionDate(purchaseDate);
  if (!Number.isSafeInteger(closingDay) || closingDay < 1 || closingDay > 31) {
    throw new Error('O dia de fechamento do cartão deve estar entre 1 e 31.');
  }
  const [year, month, day] = purchaseDate.split('-').map(Number);
  const referenceDate = new Date(year, month - 1 + (day >= closingDay ? 1 : 0), 1);
  return `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, '0')}`;
}

function getDateForMonthDay(referenceMonth: string, day: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(referenceMonth);
  if (!match) throw new Error('O mês de referência da fatura é inválido.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) throw new Error('O mês de referência da fatura é inválido.');
  const lastDay = new Date(year, month, 0).getDate();
  return `${referenceMonth}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

function addMonthsToReferenceMonth(referenceMonth: string, offset: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(referenceMonth);
  if (!match) throw new Error('O mês de referência da fatura é inválido.');
  const date = new Date(Number(match[1]), Number(match[2]) - 1 + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function getOrCreateCreditCardInvoice(
  db: SQLite.SQLiteDatabase,
  userId: string,
  card: CreditCard,
  referenceMonth: string
): CreditCardInvoice {
  if (card.user_id !== userId) throw new Error('O cartão não pertence a este usuário.');
  const existing = db.getFirstSync<RawCreditCardInvoiceRow>(
    `SELECT * FROM credit_card_invoices
     WHERE credit_card_id = ? AND user_id = ? AND reference_month = ?
       AND sync_status != 'deleted'`,
    [card.id, userId, referenceMonth]
  );
  if (existing) return mapCreditCardInvoiceRow(existing);

  const cardRow = db.getFirstSync<{ id: string }>(
    `SELECT id FROM credit_cards
     WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [card.id, userId]
  );
  if (!cardRow) throw new Error('O cartão não está disponível para criar a fatura.');
  const dueMonthOffset = card.due_day <= card.closing_day ? 1 : 0;
  const updatedAt = new Date().toISOString();
  const invoice: CreditCardInvoice = {
    id: generateUUID(),
    user_id: userId,
    credit_card_id: card.id,
    reference_month: referenceMonth,
    closing_date: getDateForMonthDay(referenceMonth, card.closing_day),
    due_date: getDateForMonthDay(
      addMonthsToReferenceMonth(referenceMonth, dueMonthOffset),
      card.due_day
    ),
    total_amount: 0,
    paid_amount: 0,
    status: 'open',
    paid_at: null,
    paid_account_id: null,
    sync_status: 'pending',
    updated_at: updatedAt,
  };
  db.runSync(
    `INSERT INTO credit_card_invoices (
       id, user_id, credit_card_id, reference_month, closing_date, due_date,
       total_amount, paid_amount, status, paid_at, paid_account_id, sync_status, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 'open', NULL, NULL, 'pending', ?)`,
    [
      invoice.id,
      invoice.user_id,
      invoice.credit_card_id,
      invoice.reference_month,
      invoice.closing_date,
      invoice.due_date,
      invoice.updated_at,
    ]
  );
  enqueueSync('credit_card_invoices', invoice.id, 'INSERT', invoice);
  return invoice;
}

export interface CreditCardInvoiceWithItems {
  invoice: CreditCardInvoice;
  transactions: Transaction[];
  cardTransactions: CreditCardTransaction[];
}

export interface CreditCardInvoicesAndItems {
  card: CreditCard;
  invoices: CreditCardInvoiceWithItems[];
  availableLimit: number;
}

export function getCreditCardInvoicesAndItems(
  cardId: string,
  userId: string
): CreditCardInvoicesAndItems {
  const db = initializeDatabase();
  const cardRow = db.getFirstSync<RawCreditCardRow>(
    `SELECT * FROM credit_cards
     WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [cardId, userId]
  );
  if (!cardRow) throw new Error('O cartão não foi encontrado para este usuário.');

  const invoiceRows = db.getAllSync<RawCreditCardInvoiceRow>(
    `SELECT * FROM credit_card_invoices
     WHERE credit_card_id = ? AND user_id = ? AND sync_status != 'deleted'
     ORDER BY reference_month DESC`,
    [cardId, userId]
  );
  const invoices = invoiceRows.map((row) => {
    const invoice = mapCreditCardInvoiceRow(row);
    const transactionRows = db.getAllSync<RawTransactionRow>(
      `SELECT * FROM transactions
       WHERE invoice_id = ? AND user_id = ? AND type = 'expense'
         AND is_ignored = 0 AND sync_status != 'deleted'
       ORDER BY date ASC, updated_at ASC`,
      [invoice.id, userId]
    );
    const cardTransactionRows = db.getAllSync<RawCreditCardTransactionRow>(
      `SELECT * FROM credit_card_transactions
       WHERE invoice_id = ? AND user_id = ? AND sync_status != 'deleted'
       ORDER BY purchase_date DESC, updated_at DESC`,
      [invoice.id, userId]
    );
    return {
      invoice,
      transactions: transactionRows.map(mapTransactionRow),
      cardTransactions: cardTransactionRows.map(mapCreditCardTransactionRow),
    };
  });
  const reservedLimit = invoices.reduce(
    (total, { invoice }) =>
      invoice.status === 'paid'
        ? total
        : total + Math.max(0, invoice.total_amount - invoice.paid_amount),
    0
  );

  return {
    card: mapCreditCardRow(cardRow),
    invoices,
    availableLimit: cardRow.credit_limit - reservedLimit,
  };
}

export function createCardExpenseOffline(input: {
  userId: string;
  cardId: string;
  categoryId: string | null;
  description: string;
  totalAmount: number;
  date: string;
  installments: number;
  notes?: string;
  isIgnored?: boolean;
  localDetails?: TransactionLocalDetails;
}): Transaction[] {
  const db = initializeDatabase();
  if (!Number.isFinite(input.totalAmount) || input.totalAmount <= 0) {
    throw new Error('Informe um valor maior que zero para a despesa.');
  }
  if (!Number.isSafeInteger(input.installments) || input.installments < 1 || input.installments > 24) {
    throw new Error('O parcelamento deve ser de 1 a 24 vezes.');
  }
  validateTransactionDate(input.date);

  const cardRow = db.getFirstSync<RawCreditCardRow>(
    `SELECT * FROM credit_cards
     WHERE id = ? AND user_id = ? AND is_archived = 0 AND sync_status != 'deleted'`,
    [input.cardId, input.userId]
  );
  if (!cardRow) throw new Error('Selecione um cartão ativo.');
  const card = mapCreditCardRow(cardRow);
  const category = input.categoryId
    ? db.getFirstSync<{ name: string }>(
        `SELECT name FROM categories
         WHERE id = ? AND user_id = ? AND is_archived = 0 AND sync_status != 'deleted'`,
        [input.categoryId, input.userId]
      )
    : null;
  if (input.categoryId && !category) {
    throw new Error('A categoria selecionada não está disponível.');
  }
  const accountRows = db.getAllSync<{ id: string }>(
    `SELECT id FROM accounts
     WHERE user_id = ? AND is_archived = 0 AND sync_status != 'deleted'
     ORDER BY updated_at DESC`,
    [input.userId]
  );
  const accountId =
    accountRows.find((account) => account.id === card.default_payment_account_id)?.id ??
    accountRows[0]?.id;
  if (!accountId) {
    throw new Error('Cadastre uma conta para associar a despesa do cartão.');
  }

  const totalCents = Math.round(input.totalAmount * 100);
  if (totalCents < input.installments) {
    throw new Error('O valor não pode ser dividido em parcelas menores que um centavo.');
  }
  const baseCents = Math.floor(totalCents / input.installments);
  const firstInstallmentCents = baseCents + (totalCents % input.installments);
  const installmentGroupId = input.installments > 1 ? generateUUID() : null;
  const initialReferenceMonth = resolveInvoiceMonthForPurchase(input.date, card.closing_day);
  const description =
    input.description.trim() || category?.name || 'Despesa';
  const createdTransactions: Transaction[] = [];

  db.withTransactionSync(() => {
    const unpaidInvoiceRows = db.getAllSync<{
      total_amount: number;
      paid_amount: number;
    }>(
      `SELECT total_amount, paid_amount FROM credit_card_invoices
       WHERE credit_card_id = ? AND user_id = ? AND status != 'paid'
         AND sync_status != 'deleted'`,
      [card.id, input.userId]
    );
    const openInvoices = unpaidInvoiceRows.reduce(
      (total, invoice) => total + Math.max(0, invoice.total_amount - invoice.paid_amount),
      0
    );
    const availableLimitCents = Math.round((card.credit_limit - openInvoices) * 100);
    if (totalCents > availableLimitCents) {
      throw new Error('O valor da despesa excede o limite disponível do cartão.');
    }

    for (let index = 0; index < input.installments; index += 1) {
      const referenceMonth = addMonthsToReferenceMonth(initialReferenceMonth, index);
      const invoice = getOrCreateCreditCardInvoice(db, input.userId, card, referenceMonth);
      if (invoice.status === 'paid') {
        throw new Error('Não é possível adicionar uma despesa a uma fatura já paga.');
      }

      const installmentAmount =
        (index === 0 ? firstInstallmentCents : baseCents) / 100;
      const updatedAt = new Date().toISOString();
      const updatedInvoice: CreditCardInvoice = {
        ...invoice,
        total_amount: invoice.total_amount + installmentAmount,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE credit_card_invoices
         SET total_amount = ?, sync_status = 'pending', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedInvoice.total_amount, updatedAt, invoice.id, input.userId]
      );
      enqueueSync('credit_card_invoices', invoice.id, 'UPDATE', updatedInvoice);

      const installmentDate = getDateForMonthOffset(input.date, index);
      const transaction: Transaction = {
        id: generateUUID(),
        user_id: input.userId,
        account_id: accountId,
        destination_account_id: null,
        category_id: input.categoryId,
        invoice_id: invoice.id,
        type: 'expense',
        description:
          input.installments > 1
            ? `${description} (${index + 1}/${input.installments})`
            : description,
        amount: installmentAmount,
        date: installmentDate,
        is_paid: false,
        is_recurring: false,
        recurrence_rule: null,
        recurrence_group_id: null,
        is_favorite: false,
        is_ignored: input.isIgnored ?? false,
        notes: input.notes?.trim() || null,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `INSERT INTO transactions (
          id, user_id, account_id, destination_account_id, category_id, invoice_id,
          type, description, amount, date, is_paid, is_recurring, recurrence_rule,
          recurrence_group_id, is_favorite, is_ignored, notes, sync_status, updated_at
        ) VALUES (?, ?, ?, NULL, ?, ?, 'expense', ?, ?, ?, 0, 0, NULL, NULL, 0, ?, ?, 'pending', ?)`,
        [
          transaction.id,
          transaction.user_id,
          transaction.account_id,
          transaction.category_id,
          transaction.invoice_id,
          transaction.description,
          transaction.amount,
          transaction.date,
          transaction.is_ignored ? 1 : 0,
          transaction.notes,
          transaction.updated_at,
        ]
      );
      enqueueSync('transactions', transaction.id, 'INSERT', transaction);
      saveTransactionLocalDetails(
        db,
        transaction.id,
        transaction.user_id,
        input.localDetails,
        transaction.updated_at
      );

      const cardTransaction: CreditCardTransaction = {
        id: generateUUID(),
        user_id: input.userId,
        credit_card_id: card.id,
        invoice_id: invoice.id,
        category_id: input.categoryId,
        description: transaction.description,
        amount: installmentAmount,
        purchase_date: input.date,
        installment_current: index + 1,
        installment_total: input.installments,
        installment_group_id: installmentGroupId,
        type: 'purchase',
        is_ignored: input.isIgnored ?? false,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `INSERT INTO credit_card_transactions (
          id, user_id, credit_card_id, invoice_id, category_id, description,
          amount, purchase_date, installment_current, installment_total,
          installment_group_id, type, is_ignored, sync_status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'purchase', ?, 'pending', ?)`,
        [
          cardTransaction.id,
          cardTransaction.user_id,
          cardTransaction.credit_card_id,
          cardTransaction.invoice_id,
          cardTransaction.category_id,
          cardTransaction.description,
          cardTransaction.amount,
          cardTransaction.purchase_date,
          cardTransaction.installment_current,
          cardTransaction.installment_total,
          cardTransaction.installment_group_id,
          cardTransaction.is_ignored ? 1 : 0,
          cardTransaction.updated_at,
        ]
      );
      enqueueSync('credit_card_transactions', cardTransaction.id, 'INSERT', cardTransaction);
      createdTransactions.push(transaction);
    }
  });

  return createdTransactions;
}

export function payCreditCardInvoiceOffline(
  invoiceId: string,
  userId: string,
  accountId: string,
  paymentDate: string,
  paymentAmount?: number
): void {
  const db = initializeDatabase();
  validateTransactionDate(paymentDate);
  db.withTransactionSync(() => {
    const invoiceRow = db.getFirstSync<RawCreditCardInvoiceRow>(
      `SELECT * FROM credit_card_invoices
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [invoiceId, userId]
    );
    if (!invoiceRow) throw new Error('A fatura não foi encontrada para este usuário.');
    const invoice = mapCreditCardInvoiceRow(invoiceRow);
    const remainingAmount = Math.max(
      0,
      Math.round((invoice.total_amount - invoice.paid_amount) * 100) / 100
    );
    if (invoice.status === 'paid' || remainingAmount <= 0) {
      throw new Error('Esta fatura já foi paga.');
    }

    const amountToPay =
      paymentAmount !== undefined ? Math.round(paymentAmount * 100) / 100 : remainingAmount;
    if (!Number.isFinite(amountToPay) || amountToPay <= 0) {
      throw new Error('Informe um valor de pagamento válido maior que zero.');
    }
    if (amountToPay > remainingAmount + 0.001) {
      throw new Error('O valor do pagamento não pode ultrapassar o saldo restante da fatura.');
    }

    const cardRow = db.getFirstSync<RawCreditCardRow>(
      `SELECT * FROM credit_cards
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [invoice.credit_card_id, userId]
    );
    if (!cardRow) throw new Error('O cartão associado à fatura não está disponível.');
    const account = db.getFirstSync<{ id: string }>(
      `SELECT id FROM accounts
       WHERE id = ? AND user_id = ? AND is_archived = 0 AND sync_status != 'deleted'`,
      [accountId, userId]
    );
    if (!account) throw new Error('Selecione uma conta bancária ativa para pagar a fatura.');

    const isPartialPayment = amountToPay < remainingAmount - 0.001;
    const updatedAt = new Date().toISOString();
    const paymentTransaction: Transaction = {
      id: generateUUID(),
      user_id: userId,
      account_id: accountId,
      destination_account_id: null,
      category_id: null,
      invoice_id: invoice.id,
      type: 'expense',
      description: isPartialPayment
        ? `Pagamento parcial fatura ${cardRow.name}`
        : `Pagamento fatura ${cardRow.name}`,
      amount: amountToPay,
      date: paymentDate,
      is_paid: true,
      is_recurring: false,
      recurrence_rule: null,
      recurrence_group_id: null,
      is_favorite: false,
      is_ignored: true,
      notes: null,
      sync_status: 'pending',
      updated_at: updatedAt,
    };
    db.runSync(
      `INSERT INTO transactions (
        id, user_id, account_id, destination_account_id, category_id, invoice_id,
        type, description, amount, date, is_paid, is_recurring, recurrence_rule,
        recurrence_group_id, is_favorite, is_ignored, notes, sync_status, updated_at
      ) VALUES (?, ?, ?, NULL, NULL, ?, 'expense', ?, ?, ?, 1, 0, NULL, NULL, 0, 1, NULL, 'pending', ?)`,
      [
        paymentTransaction.id,
        paymentTransaction.user_id,
        paymentTransaction.account_id,
        paymentTransaction.invoice_id,
        paymentTransaction.description,
        paymentTransaction.amount,
        paymentTransaction.date,
        paymentTransaction.updated_at,
      ]
    );
    enqueueSync('transactions', paymentTransaction.id, 'INSERT', paymentTransaction);
    applyTransactionBalanceImpact(db, paymentTransaction, 1, updatedAt);

    const newPaidAmount = Math.round((invoice.paid_amount + amountToPay) * 100) / 100;
    const isFullyPaid = newPaidAmount >= Math.round(invoice.total_amount * 100) / 100 - 0.001;
    const updatedInvoice: CreditCardInvoice = {
      ...invoice,
      status: isFullyPaid ? 'paid' : 'partial',
      paid_amount: newPaidAmount,
      paid_at: paymentDate,
      paid_account_id: accountId,
      sync_status: 'pending',
      updated_at: updatedAt,
    };
    db.runSync(
      `UPDATE credit_card_invoices SET
         status = ?, paid_amount = ?, paid_at = ?, paid_account_id = ?,
         sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        updatedInvoice.status,
        updatedInvoice.paid_amount,
        updatedInvoice.paid_at,
        updatedInvoice.paid_account_id,
        updatedAt,
        invoiceId,
        userId,
      ]
    );
    enqueueSync('credit_card_invoices', invoiceId, 'UPDATE', updatedInvoice);
  });
}

export function createCardRefundOffline(input: {
  userId: string;
  cardId: string;
  invoiceId?: string;
  categoryId?: string | null;
  description: string;
  amount: number;
  date: string;
}): CreditCardTransaction {
  const db = initializeDatabase();
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Informe um valor válido maior que zero para o estorno.');
  }
  validateTransactionDate(input.date);

  const cardRow = db.getFirstSync<RawCreditCardRow>(
    `SELECT * FROM credit_cards
     WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [input.cardId, input.userId]
  );
  if (!cardRow) throw new Error('Cartão não encontrado.');
  const card = mapCreditCardRow(cardRow);

  let createdRefund: CreditCardTransaction | null = null;
  db.withTransactionSync(() => {
    const invoice = input.invoiceId
      ? (() => {
          const row = db.getFirstSync<RawCreditCardInvoiceRow>(
            `SELECT * FROM credit_card_invoices
             WHERE id = ? AND credit_card_id = ? AND user_id = ? AND sync_status != 'deleted'`,
            [input.invoiceId, card.id, input.userId]
          );
          if (!row) throw new Error('Fatura não encontrada para lançar o estorno.');
          return mapCreditCardInvoiceRow(row);
        })()
      : getOrCreateCreditCardInvoice(
          db,
          input.userId,
          card,
          resolveInvoiceMonthForPurchase(input.date, card.closing_day)
        );

    const updatedAt = new Date().toISOString();
    const refundAmount = Math.round(input.amount * 100) / 100;
    createdRefund = {
      id: generateUUID(),
      user_id: input.userId,
      credit_card_id: card.id,
      invoice_id: invoice.id,
      category_id: input.categoryId ?? null,
      description: input.description.trim() || 'Estorno na fatura',
      amount: refundAmount,
      purchase_date: input.date,
      installment_current: 1,
      installment_total: 1,
      installment_group_id: null,
      type: 'refund',
      is_ignored: false,
      sync_status: 'pending',
      updated_at: updatedAt,
    };

    db.runSync(
      `INSERT INTO credit_card_transactions (
        id, user_id, credit_card_id, invoice_id, category_id, description,
        amount, purchase_date, installment_current, installment_total,
        installment_group_id, type, is_ignored, sync_status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, NULL, 'refund', 0, 'pending', ?)`,
      [
        createdRefund.id,
        createdRefund.user_id,
        createdRefund.credit_card_id,
        createdRefund.invoice_id,
        createdRefund.category_id,
        createdRefund.description,
        createdRefund.amount,
        createdRefund.purchase_date,
        createdRefund.updated_at,
      ]
    );
    enqueueSync('credit_card_transactions', createdRefund.id, 'INSERT', createdRefund);
    recalculateCreditCardInvoiceTotal(db, invoice.id, input.userId);
  });

  if (!createdRefund) throw new Error('Não foi possível registrar o estorno.');
  return createdRefund;
}

export interface CreditCardHomeSummary {
  card: CreditCard;
  invoiceAmount: number;
  invoiceStatus: InvoiceStatus | null;
  closingDate: string | null;
}

export function getCreditCardHomeSummaryByUser(
  userId: string,
  referenceMonth: string
): CreditCardHomeSummary[] {
  const db = initializeDatabase();
  const rows = db.getAllSync<
    RawCreditCardRow & {
      invoice_status: InvoiceStatus | null;
      invoice_closing_date: string | null;
      invoice_amount: number | null;
    }
  >(
    `SELECT
       cards.*,
       invoices.status AS invoice_status,
       invoices.closing_date AS invoice_closing_date,
       COALESCE(
         NULLIF(invoices.total_amount, 0),
         (
           SELECT SUM(
             CASE
               WHEN card_transactions.type = 'refund' THEN -ABS(card_transactions.amount)
               WHEN card_transactions.type = 'adjustment' THEN card_transactions.amount
               ELSE ABS(card_transactions.amount)
             END
           )
           FROM credit_card_transactions AS card_transactions
           WHERE card_transactions.invoice_id = invoices.id
             AND card_transactions.user_id = cards.user_id
             AND card_transactions.is_ignored = 0
             AND card_transactions.sync_status != 'deleted'
         ),
         0
       ) AS invoice_amount
     FROM credit_cards AS cards
     LEFT JOIN credit_card_invoices AS invoices
       ON invoices.credit_card_id = cards.id
       AND invoices.user_id = cards.user_id
       AND invoices.reference_month = ?
       AND invoices.sync_status != 'deleted'
     WHERE cards.user_id = ?
       AND cards.is_archived = 0
       AND cards.sync_status != 'deleted'
     ORDER BY cards.updated_at DESC`,
    [referenceMonth, userId]
  );

  return rows.map((row) => ({
    card: {
      id: row.id,
      user_id: row.user_id,
      name: row.name,
      brand_preset: row.brand_preset,
      icon: row.icon,
      color: row.color,
      credit_limit: row.credit_limit,
      closing_day: row.closing_day,
      due_day: row.due_day,
      default_payment_account_id: row.default_payment_account_id,
      is_archived: Boolean(row.is_archived),
      sync_status: row.sync_status,
      updated_at: row.updated_at,
    },
    invoiceAmount: row.invoice_amount ?? 0,
    invoiceStatus: row.invoice_status,
    closingDate: row.invoice_closing_date,
  }));
}

export function getCategoriesByUser(
  userId: string,
  type?: 'income' | 'expense'
): Category[] {
  const db = initializeDatabase();
  const rows = type
    ? db.getAllSync<RawCategoryRow>(
        `SELECT * FROM categories
         WHERE user_id = ? AND is_archived = 0 AND sync_status != 'deleted'
           AND type IN (?, 'both')
         ORDER BY name COLLATE NOCASE ASC`,
        [userId, type]
      )
    : db.getAllSync<RawCategoryRow>(
        `SELECT * FROM categories
         WHERE user_id = ? AND is_archived = 0 AND sync_status != 'deleted'
         ORDER BY name COLLATE NOCASE ASC`,
        [userId]
      );

  return rows.map((row) => ({
    ...row,
    is_archived: Boolean(row.is_archived),
  }));
}

export function getTagsByUser(userId: string): Tag[] {
  if (!userId) throw new Error('Usuário inválido para consultar marcadores.');
  const rows = initializeDatabase().getAllSync<Tag>(
    `SELECT * FROM tags
     WHERE user_id = ? AND sync_status != 'deleted'
     ORDER BY name COLLATE NOCASE ASC`,
    [userId]
  );
  return rows;
}

export function createTagOffline(userId: string, name: string, color = '#7C3AED'): Tag {
  const normalizedName = name.trim();
  if (!userId) throw new Error('Usuário inválido para criar marcador.');
  if (!normalizedName || normalizedName.length > 32) {
    throw new Error('O nome do marcador deve ter entre 1 e 32 caracteres.');
  }
  const db = initializeDatabase();
  const existing = db.getFirstSync<Tag>(
    `SELECT * FROM tags
     WHERE user_id = ? AND name = ? COLLATE NOCASE AND sync_status != 'deleted'
     LIMIT 1`,
    [userId, normalizedName]
  );
  if (existing) return existing;

  const tag: Tag = {
    id: generateUUID(),
    user_id: userId,
    name: normalizedName,
    color,
    sync_status: 'pending',
    updated_at: new Date().toISOString(),
  };
  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO tags (id, user_id, name, color, sync_status, updated_at)
       VALUES (?, ?, ?, ?, 'pending', ?)`,
      [tag.id, tag.user_id, tag.name, tag.color, tag.updated_at]
    );
    enqueueSync('tags', tag.id, 'INSERT', tag);
  });
  return tag;
}

export interface BudgetCategoryProgress {
  budget: Budget;
  category: Category;
  limitAmount: number;
  paidAmount: number;
  plannedOrPendingAmount: number;
  totalSpent: number;
  remaining: number;
  percentage: number;
}

export interface MonthlyBudgetsWithProgress {
  budgets: BudgetCategoryProgress[];
  totalLimit: number;
  totalPaid: number;
  totalPending: number;
  totalSpent: number;
  totalRemaining: number;
  percentage: number;
  dailyAvailable: number;
}

function assertValidBudgetMonth(yearMonth: string): void {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) throw new Error('O mês do orçamento deve estar no formato AAAA-MM.');
  const month = Number(match[2]);
  if (month < 1 || month > 12) throw new Error('O mês do orçamento informado não é válido.');
}

export function getMonthlyBudgetsWithProgress(
  userId: string,
  yearMonth: string,
  ccMode: BudgetCreditCardMode
): MonthlyBudgetsWithProgress {
  if (!userId) throw new Error('Usuário inválido para consultar o planejamento.');
  assertValidBudgetMonth(yearMonth);
  const db = initializeDatabase();
  const budgetRows = db.getAllSync<
    RawMonthlyBudgetRow & {
      category_id: string;
      category_name: string;
      category_type: CategoryType;
      category_icon: string;
      category_color: string;
      category_is_archived: number;
      category_updated_at: string;
      category_sync_status: SyncStatus;
    }
  >(
    `SELECT
       budgets.id, budgets.user_id, budgets.reference_month, budgets.category_id,
       budgets.planned_amount, budgets.sync_status, budgets.updated_at,
       categories.name AS category_name,
       categories.type AS category_type,
       categories.icon AS category_icon,
       categories.color AS category_color,
       categories.is_archived AS category_is_archived,
       categories.updated_at AS category_updated_at,
       categories.sync_status AS category_sync_status
     FROM monthly_budgets AS budgets
     INNER JOIN categories
       ON categories.id = budgets.category_id
       AND categories.user_id = budgets.user_id
     WHERE budgets.user_id = ?
       AND budgets.reference_month = ?
       AND budgets.sync_status != 'deleted'
       AND categories.sync_status != 'deleted'
     ORDER BY categories.name COLLATE NOCASE ASC`,
    [userId, yearMonth]
  );

  const monthStart = `${yearMonth}-01`;
  const nextMonthStart = `${addMonthsToReferenceMonth(yearMonth, 1)}-01`;
  const budgets: BudgetCategoryProgress[] = budgetRows.map((row) => {
    const budget: Budget = {
      id: row.id,
      user_id: row.user_id,
      reference_month: row.reference_month,
      category_id: row.category_id,
      planned_amount: row.planned_amount,
      sync_status: row.sync_status,
      updated_at: row.updated_at,
    };
    const category: Category = {
      id: row.category_id,
      user_id: row.user_id,
      name: row.category_name,
      type: row.category_type,
      icon: row.category_icon,
      color: row.category_color,
      is_archived: Boolean(row.category_is_archived),
      sync_status: row.category_sync_status,
      updated_at: row.category_updated_at,
    };

    const transactionAmounts = db.getFirstSync<{
      paid_amount: number | null;
      pending_amount: number | null;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN is_paid = 1 THEN ABS(amount) ELSE 0 END), 0) AS paid_amount,
         COALESCE(SUM(CASE WHEN is_paid = 0 THEN ABS(amount) ELSE 0 END), 0) AS pending_amount
       FROM transactions
       WHERE user_id = ? AND category_id = ? AND type = 'expense'
         AND invoice_id IS NULL
         AND is_ignored = 0 AND sync_status != 'deleted'
         AND date >= ? AND date < ?`,
      [userId, row.category_id, monthStart, nextMonthStart]
    );
    const cardAmounts = db.getFirstSync<{ amount: number | null }>(
      `SELECT COALESCE(SUM(ABS(card_transactions.amount)), 0) AS amount
       FROM credit_card_transactions AS card_transactions
       INNER JOIN credit_card_invoices AS invoices
         ON invoices.id = card_transactions.invoice_id
         AND invoices.user_id = card_transactions.user_id
       WHERE card_transactions.user_id = ?
         AND card_transactions.category_id = ?
         AND card_transactions.type IN ('purchase', 'fixed')
         AND card_transactions.is_ignored = 0
         AND card_transactions.sync_status != 'deleted'
         AND invoices.sync_status != 'deleted'
         AND (
           (? = 'purchase_date' AND card_transactions.purchase_date >= ?
             AND card_transactions.purchase_date < ?)
           OR
           (? = 'invoice_date' AND invoices.reference_month = ?)
         )`,
      [userId, row.category_id, ccMode, monthStart, nextMonthStart, ccMode, yearMonth]
    );

    const paidAmount = transactionAmounts?.paid_amount ?? 0;
    const plannedOrPendingAmount =
      (transactionAmounts?.pending_amount ?? 0) + (cardAmounts?.amount ?? 0);
    const totalSpent = paidAmount + plannedOrPendingAmount;
    const limitAmount = budget.planned_amount;

    return {
      budget,
      category,
      limitAmount,
      paidAmount,
      plannedOrPendingAmount,
      totalSpent,
      remaining: limitAmount - totalSpent,
      percentage: limitAmount > 0 ? (totalSpent / limitAmount) * 100 : 0,
    };
  });

  const allocatedLimit = budgets.reduce((sum, item) => sum + item.limitAmount, 0);
  const explicitTotal = db.getFirstSync<{ planned_amount: number }>(
    `SELECT planned_amount FROM monthly_budgets
     WHERE user_id = ? AND reference_month = ? AND category_id IS NULL
       AND sync_status != 'deleted'
     ORDER BY updated_at DESC
     LIMIT 1`,
    [userId, yearMonth]
  );
  const totalLimit = Math.max(allocatedLimit, explicitTotal?.planned_amount ?? 0);
  const totalPaid = budgets.reduce((sum, item) => sum + item.paidAmount, 0);
  const totalPending = budgets.reduce((sum, item) => sum + item.plannedOrPendingAmount, 0);
  const totalSpent = totalPaid + totalPending;
  const totalRemaining = totalLimit - totalSpent;
  const [year, month] = yearMonth.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const now = new Date();
  const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const remainingDays =
    yearMonth === currentYearMonth
      ? daysInMonth - now.getDate() + 1
      : yearMonth > currentYearMonth
        ? daysInMonth
        : 0;

  return {
    budgets,
    totalLimit,
    totalPaid,
    totalPending,
    totalSpent,
    totalRemaining,
    percentage: totalLimit > 0 ? (totalSpent / totalLimit) * 100 : 0,
    dailyAvailable: remainingDays > 0 ? totalRemaining / remainingDays : 0,
  };
}

export function upsertBudgetOffline(input: {
  userId: string;
  categoryId: string;
  month: string;
  limitAmount: number;
}): Budget {
  if (!input.userId) throw new Error('Usuário inválido para salvar o orçamento.');
  if (!input.categoryId) throw new Error('Selecione uma categoria para o orçamento.');
  assertValidBudgetMonth(input.month);
  if (!Number.isFinite(input.limitAmount) || input.limitAmount < 0) {
    throw new Error('Informe um limite mensal válido.');
  }

  const db = initializeDatabase();
  let savedBudget: Budget | null = null;
  db.withTransactionSync(() => {
    const category = db.getFirstSync<{ id: string }>(
      `SELECT id FROM categories
       WHERE id = ? AND user_id = ? AND type IN ('expense', 'both')
         AND is_archived = 0 AND sync_status != 'deleted'`,
      [input.categoryId, input.userId]
    );
    if (!category) throw new Error('A categoria de despesa selecionada não está disponível.');

    const existing = db.getFirstSync<RawMonthlyBudgetRow>(
      `SELECT * FROM monthly_budgets
       WHERE user_id = ? AND category_id = ? AND reference_month = ?
         AND sync_status != 'deleted'
       ORDER BY updated_at DESC
       LIMIT 1`,
      [input.userId, input.categoryId, input.month]
    );
    const updatedAt = new Date().toISOString();
    if (existing) {
      savedBudget = {
        ...existing,
        planned_amount: input.limitAmount,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE monthly_budgets
         SET planned_amount = ?, sync_status = 'pending', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [input.limitAmount, updatedAt, existing.id, input.userId]
      );
      enqueueSync('monthly_budgets', existing.id, 'UPDATE', savedBudget);
    } else {
      savedBudget = {
        id: generateUUID(),
        user_id: input.userId,
        reference_month: input.month,
        category_id: input.categoryId,
        planned_amount: input.limitAmount,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `INSERT INTO monthly_budgets (
           id, user_id, reference_month, category_id, planned_amount, sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
        [
          savedBudget.id,
          savedBudget.user_id,
          savedBudget.reference_month,
          savedBudget.category_id,
          savedBudget.planned_amount,
          savedBudget.updated_at,
        ]
      );
      enqueueSync('monthly_budgets', savedBudget.id, 'INSERT', savedBudget);
    }
  });

  if (!savedBudget) throw new Error('Não foi possível salvar o orçamento.');
  return savedBudget;
}

export interface BudgetMonthSummary {
  referenceMonth: string;
  budgetCount: number;
}

export function getBudgetMonthsByUser(userId: string): BudgetMonthSummary[] {
  if (!userId) throw new Error('Usuário inválido para consultar meses planejados.');
  const db = initializeDatabase();
  return db.getAllSync<{ reference_month: string; budget_count: number }>(
    `SELECT reference_month, COUNT(category_id) AS budget_count
     FROM monthly_budgets
     WHERE user_id = ? AND sync_status != 'deleted'
     GROUP BY reference_month
     ORDER BY reference_month DESC`,
    [userId]
  ).map((row) => ({
    referenceMonth: row.reference_month,
    budgetCount: row.budget_count,
  }));
}

export function getMonthlyBudgetTotal(userId: string, month: string): number | null {
  if (!userId) throw new Error('Usuário inválido para consultar o total planejado.');
  assertValidBudgetMonth(month);
  const db = initializeDatabase();
  const row = db.getFirstSync<{ planned_amount: number }>(
    `SELECT planned_amount FROM monthly_budgets
     WHERE user_id = ? AND reference_month = ? AND category_id IS NULL
       AND sync_status != 'deleted'
     ORDER BY updated_at DESC
     LIMIT 1`,
    [userId, month]
  );
  return row?.planned_amount ?? null;
}

export function upsertMonthlyBudgetTotalOffline(
  userId: string,
  month: string,
  totalAmount: number
): Budget {
  if (!userId) throw new Error('Usuário inválido para salvar o total planejado.');
  assertValidBudgetMonth(month);
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    throw new Error('Informe um orçamento total maior que zero.');
  }
  const db = initializeDatabase();
  let savedBudget: Budget | null = null;
  db.withTransactionSync(() => {
    const existing = db.getFirstSync<RawMonthlyBudgetRow>(
      `SELECT * FROM monthly_budgets
       WHERE user_id = ? AND reference_month = ? AND category_id IS NULL
         AND sync_status != 'deleted'
       ORDER BY updated_at DESC
       LIMIT 1`,
      [userId, month]
    );
    const updatedAt = new Date().toISOString();
    if (existing) {
      savedBudget = {
        ...existing,
        planned_amount: totalAmount,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE monthly_budgets
         SET planned_amount = ?, sync_status = 'pending', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [totalAmount, updatedAt, existing.id, userId]
      );
      enqueueSync('monthly_budgets', existing.id, 'UPDATE', savedBudget);
    } else {
      savedBudget = {
        id: generateUUID(),
        user_id: userId,
        reference_month: month,
        category_id: null,
        planned_amount: totalAmount,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `INSERT INTO monthly_budgets (
           id, user_id, reference_month, category_id, planned_amount, sync_status, updated_at
         ) VALUES (?, ?, ?, NULL, ?, 'pending', ?)`,
        [savedBudget.id, userId, month, totalAmount, updatedAt]
      );
      enqueueSync('monthly_budgets', savedBudget.id, 'INSERT', savedBudget);
    }
  });
  if (!savedBudget) throw new Error('Não foi possível salvar o orçamento total.');
  return savedBudget;
}

export function copyBudgetMonthOffline(
  userId: string,
  sourceMonth: string,
  targetMonth: string
): number {
  if (!userId) throw new Error('Usuário inválido para copiar o planejamento.');
  assertValidBudgetMonth(sourceMonth);
  assertValidBudgetMonth(targetMonth);
  if (sourceMonth === targetMonth) {
    throw new Error('Escolha um mês diferente para copiar o planejamento.');
  }
  const db = initializeDatabase();
  let copiedCount = 0;
  db.withTransactionSync(() => {
    const previousBudgets = db.getAllSync<RawMonthlyBudgetRow>(
      `SELECT * FROM monthly_budgets
       WHERE user_id = ? AND reference_month = ? AND category_id IS NOT NULL
         AND sync_status != 'deleted'
       ORDER BY updated_at DESC`,
      [userId, sourceMonth]
    );
    const seenCategoryIds = new Set<string>();
    for (const previousBudget of previousBudgets) {
      const categoryId = previousBudget.category_id;
      if (!categoryId || seenCategoryIds.has(categoryId)) continue;
      seenCategoryIds.add(categoryId);
      const targetBudget = db.getFirstSync<{ id: string }>(
        `SELECT id FROM monthly_budgets
         WHERE user_id = ? AND category_id = ? AND reference_month = ?
           AND sync_status != 'deleted'
         LIMIT 1`,
        [userId, categoryId, targetMonth]
      );
      if (targetBudget) continue;

      const updatedAt = new Date().toISOString();
      const budget: Budget = {
        id: generateUUID(),
        user_id: userId,
        reference_month: targetMonth,
        category_id: categoryId,
        planned_amount: previousBudget.planned_amount,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `INSERT INTO monthly_budgets (
           id, user_id, reference_month, category_id, planned_amount, sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
        [
          budget.id,
          budget.user_id,
          budget.reference_month,
          budget.category_id,
          budget.planned_amount,
          budget.updated_at,
        ]
      );
      enqueueSync('monthly_budgets', budget.id, 'INSERT', budget);
      copiedCount += 1;
    }

    const sourceTotal = db.getFirstSync<{ planned_amount: number }>(
      `SELECT planned_amount FROM monthly_budgets
       WHERE user_id = ? AND reference_month = ? AND category_id IS NULL
         AND sync_status != 'deleted'
       ORDER BY updated_at DESC
       LIMIT 1`,
      [userId, sourceMonth]
    );
    const targetTotal = db.getFirstSync<{ id: string }>(
      `SELECT id FROM monthly_budgets
       WHERE user_id = ? AND reference_month = ? AND category_id IS NULL
         AND sync_status != 'deleted'
       LIMIT 1`,
      [userId, targetMonth]
    );
    if (sourceTotal && !targetTotal) {
      const updatedAt = new Date().toISOString();
      const budget: Budget = {
        id: generateUUID(),
        user_id: userId,
        reference_month: targetMonth,
        category_id: null,
        planned_amount: sourceTotal.planned_amount,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `INSERT INTO monthly_budgets (
           id, user_id, reference_month, category_id, planned_amount, sync_status, updated_at
         ) VALUES (?, ?, ?, NULL, ?, 'pending', ?)`,
        [budget.id, userId, targetMonth, budget.planned_amount, updatedAt]
      );
      enqueueSync('monthly_budgets', budget.id, 'INSERT', budget);
    }
  });
  return copiedCount;
}

export function deleteBudgetOffline(budgetId: string, userId: string): void {
  if (!budgetId || !userId) throw new Error('Orçamento ou usuário inválido.');
  const db = initializeDatabase();
  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawMonthlyBudgetRow>(
      `SELECT * FROM monthly_budgets
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [budgetId, userId]
    );
    if (!row) throw new Error('O orçamento não foi encontrado.');

    const deletedBudget: Budget = {
      ...row,
      sync_status: 'deleted',
      updated_at: new Date().toISOString(),
    };
    db.runSync(
      `UPDATE monthly_budgets
       SET sync_status = 'deleted', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [deletedBudget.updated_at, budgetId, userId]
    );
    enqueueSync('monthly_budgets', budgetId, 'DELETE', deletedBudget);
  });
}

export function deleteBudgetMonthOffline(userId: string, referenceMonth: string): number {
  if (!userId) throw new Error('Usuário inválido para excluir o planejamento.');
  assertValidBudgetMonth(referenceMonth);
  const db = initializeDatabase();
  let deletedCount = 0;
  db.withTransactionSync(() => {
    const rows = db.getAllSync<RawMonthlyBudgetRow>(
      `SELECT * FROM monthly_budgets
       WHERE user_id = ? AND reference_month = ? AND sync_status != 'deleted'`,
      [userId, referenceMonth]
    );
    const updatedAt = new Date().toISOString();
    for (const row of rows) {
      const deletedBudget: Budget = {
        ...row,
        sync_status: 'deleted',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE monthly_budgets
         SET sync_status = 'deleted', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, row.id, userId]
      );
      enqueueSync('monthly_budgets', row.id, 'DELETE', deletedBudget);
      deletedCount += 1;
    }
  });
  return deletedCount;
}

export function copyPreviousMonthBudgetsOffline(userId: string, targetMonth: string): number {
  assertValidBudgetMonth(targetMonth);
  return copyBudgetMonthOffline(
    userId,
    addMonthsToReferenceMonth(targetMonth, -1),
    targetMonth
  );
}

function mapGoalRow(row: RawGoalRow): Goal {
  return {
    ...row,
    is_completed: row.is_completed === 1,
  };
}

function validateGoalDeadline(deadline: string | null | undefined): string | null {
  if (deadline == null || deadline.trim() === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(deadline);
  if (!match) throw new Error('Informe o prazo no formato AAAA-MM-DD.');

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() !== month - 1 ||
    parsedDate.getUTCDate() !== day
  ) {
    throw new Error('Informe uma data válida para o prazo.');
  }
  return deadline;
}

function validateGoalNameAndTarget(name: string, targetAmount: number): string {
  const normalizedName = name.trim();
  if (!normalizedName) throw new Error('Informe um nome para o objetivo.');
  if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
    throw new Error('O valor do objetivo deve ser maior que zero.');
  }
  return normalizedName;
}

export function getGoalsByUser(userId: string): Goal[] {
  if (!userId) throw new Error('Usuário inválido para consultar objetivos.');
  const db = initializeDatabase();
  const rows = db.getAllSync<RawGoalRow>(
    `SELECT * FROM goals
     WHERE user_id = ? AND sync_status != 'deleted'
     -- The synced goals schema has no created_at; rowid preserves local insertion order.
     ORDER BY is_completed ASC, rowid DESC`,
    [userId]
  );
  return rows.map(mapGoalRow);
}

export function createGoalOffline(input: {
  userId: string;
  name: string;
  targetAmount: number;
  currentAmount?: number;
  deadline?: string | null;
  icon: string;
  color: string;
}): Goal {
  if (!input.userId) throw new Error('Usuário inválido para criar objetivo.');
  const name = validateGoalNameAndTarget(input.name, input.targetAmount);
  const currentAmount = input.currentAmount ?? 0;
  if (!Number.isFinite(currentAmount) || currentAmount < 0) {
    throw new Error('O valor inicial guardado não pode ser negativo.');
  }
  const icon = input.icon.trim();
  const color = input.color.trim();
  if (!icon || !color) throw new Error('Escolha um ícone e uma cor para o objetivo.');

  const updatedAt = new Date().toISOString();
  const goal: Goal = {
    id: generateUUID(),
    user_id: input.userId,
    name,
    target_amount: input.targetAmount,
    current_amount: currentAmount,
    deadline: validateGoalDeadline(input.deadline),
    icon,
    color,
    is_completed: currentAmount >= input.targetAmount,
    sync_status: 'pending',
    updated_at: updatedAt,
  };
  const db = initializeDatabase();
  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO goals (
         id, user_id, name, target_amount, current_amount, deadline, icon, color,
         is_completed, sync_status, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [
        goal.id,
        goal.user_id,
        goal.name,
        goal.target_amount,
        goal.current_amount,
        goal.deadline,
        goal.icon,
        goal.color,
        goal.is_completed ? 1 : 0,
        goal.updated_at,
      ]
    );
    enqueueSync('goals', goal.id, 'INSERT', goal);
  });
  return goal;
}

export function updateGoalOffline(
  goalId: string,
  userId: string,
  updates: {
    name: string;
    targetAmount: number;
    deadline?: string | null;
    icon: string;
    color: string;
  }
): Goal {
  if (!goalId || !userId) throw new Error('Objetivo ou usuário inválido.');
  const name = validateGoalNameAndTarget(updates.name, updates.targetAmount);
  const icon = updates.icon.trim();
  const color = updates.color.trim();
  if (!icon || !color) throw new Error('Escolha um ícone e uma cor para o objetivo.');

  const db = initializeDatabase();
  let updatedGoal: Goal | null = null;
  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawGoalRow>(
      `SELECT * FROM goals
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [goalId, userId]
    );
    if (!row) throw new Error('O objetivo não foi encontrado.');

    updatedGoal = {
      ...mapGoalRow(row),
      name,
      target_amount: updates.targetAmount,
      deadline:
        updates.deadline === undefined
          ? row.deadline
          : validateGoalDeadline(updates.deadline),
      icon,
      color,
      is_completed: row.current_amount >= updates.targetAmount,
      sync_status: 'pending',
      updated_at: new Date().toISOString(),
    };
    db.runSync(
      `UPDATE goals
       SET name = ?, target_amount = ?, deadline = ?, icon = ?, color = ?,
           is_completed = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        updatedGoal.name,
        updatedGoal.target_amount,
        updatedGoal.deadline,
        updatedGoal.icon,
        updatedGoal.color,
        updatedGoal.is_completed ? 1 : 0,
        updatedGoal.updated_at,
        goalId,
        userId,
      ]
    );
    enqueueSync('goals', goalId, 'UPDATE', updatedGoal);
  });
  if (!updatedGoal) throw new Error('Não foi possível atualizar o objetivo.');
  return updatedGoal;
}

export function adjustGoalAmountOffline(
  goalId: string,
  userId: string,
  deltaAmount: number
): Goal {
  if (!goalId || !userId) throw new Error('Objetivo ou usuário inválido.');
  if (!Number.isFinite(deltaAmount)) throw new Error('Informe um valor válido.');

  const db = initializeDatabase();
  let adjustedGoal: Goal | null = null;
  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawGoalRow>(
      `SELECT * FROM goals
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [goalId, userId]
    );
    if (!row) throw new Error('O objetivo não foi encontrado.');

    const currentAmount = Math.max(0, row.current_amount + deltaAmount);
    adjustedGoal = {
      ...mapGoalRow(row),
      current_amount: currentAmount,
      is_completed: currentAmount >= row.target_amount,
      sync_status: 'pending',
      updated_at: new Date().toISOString(),
    };
    db.runSync(
      `UPDATE goals
       SET current_amount = ?, is_completed = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        adjustedGoal.current_amount,
        adjustedGoal.is_completed ? 1 : 0,
        adjustedGoal.updated_at,
        goalId,
        userId,
      ]
    );
    enqueueSync('goals', goalId, 'UPDATE', adjustedGoal);
  });
  if (!adjustedGoal) throw new Error('Não foi possível ajustar o valor do objetivo.');
  return adjustedGoal;
}

export function adjustGoalAmountWithAccountOffline(
  goalId: string,
  userId: string,
  deltaAmount: number,
  accountId: string
): Goal {
  if (!goalId || !userId || !accountId) {
    throw new Error('Selecione um objetivo e uma conta válidos.');
  }
  if (!Number.isFinite(deltaAmount) || deltaAmount === 0) {
    throw new Error('Informe um valor válido maior que zero.');
  }

  const db = initializeDatabase();
  let adjustedGoal: Goal | null = null;
  db.withTransactionSync(() => {
    const goalRow = db.getFirstSync<RawGoalRow>(
      `SELECT * FROM goals
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [goalId, userId]
    );
    if (!goalRow) throw new Error('O objetivo não foi encontrado.');

    const accountRow = db.getFirstSync<RawAccountRow>(
      `SELECT * FROM accounts
       WHERE id = ? AND user_id = ? AND is_archived = 0 AND sync_status != 'deleted'`,
      [accountId, userId]
    );
    if (!accountRow) throw new Error('A conta selecionada não está disponível.');

    const currentAmount = Math.max(0, goalRow.current_amount + deltaAmount);
    const appliedGoalDelta = currentAmount - goalRow.current_amount;
    if (appliedGoalDelta === 0) {
      throw new Error('O objetivo já está sem saldo para resgatar.');
    }
    const accountDelta = -appliedGoalDelta;
    if (accountDelta < 0 && accountRow.current_balance < Math.abs(accountDelta)) {
      throw new Error('O saldo atual da conta é insuficiente para este aporte.');
    }

    const updatedAt = new Date().toISOString();
    adjustedGoal = {
      ...mapGoalRow(goalRow),
      current_amount: currentAmount,
      is_completed: currentAmount >= goalRow.target_amount,
      sync_status: 'pending',
      updated_at: updatedAt,
    };
    db.runSync(
      `UPDATE goals
       SET current_amount = ?, is_completed = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        adjustedGoal.current_amount,
        adjustedGoal.is_completed ? 1 : 0,
        updatedAt,
        goalId,
        userId,
      ]
    );
    enqueueSync('goals', goalId, 'UPDATE', adjustedGoal);

    updateAccountBalance(db, userId, accountId, accountDelta, updatedAt);
    const adjustment: Transaction = {
      id: generateUUID(),
      user_id: userId,
      account_id: accountId,
      destination_account_id: null,
      category_id: null,
      invoice_id: null,
      type: 'adjustment',
      description: accountDelta < 0 ? `Aporte para ${goalRow.name}` : `Resgate de ${goalRow.name}`,
      amount: accountDelta,
      date: updatedAt.slice(0, 10),
      is_paid: true,
      is_recurring: false,
      recurrence_rule: null,
      recurrence_group_id: null,
      is_favorite: false,
      is_ignored: true,
      notes: null,
      sync_status: 'pending',
      updated_at: updatedAt,
    };
    db.runSync(
      `INSERT INTO transactions (
        id, user_id, account_id, destination_account_id, category_id, invoice_id,
        type, description, amount, date, is_paid, is_recurring, recurrence_rule,
        recurrence_group_id, is_favorite, is_ignored, notes, sync_status, updated_at
      ) VALUES (?, ?, ?, NULL, NULL, NULL, 'adjustment', ?, ?, ?, 1, 0, NULL, NULL, 0, 1, NULL, 'pending', ?)`,
      [
        adjustment.id,
        adjustment.user_id,
        adjustment.account_id,
        adjustment.description,
        adjustment.amount,
        adjustment.date,
        adjustment.updated_at,
      ]
    );
    enqueueSync('transactions', adjustment.id, 'INSERT', adjustment);
  });
  if (!adjustedGoal) {
    throw new Error('Não foi possível movimentar o valor do objetivo.');
  }
  return adjustedGoal;
}

export function deleteGoalOffline(goalId: string, userId: string): void {
  if (!goalId || !userId) throw new Error('Objetivo ou usuário inválido.');
  const db = initializeDatabase();
  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawGoalRow>(
      `SELECT * FROM goals
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [goalId, userId]
    );
    if (!row) throw new Error('O objetivo não foi encontrado.');

    const deletedGoal: Goal = {
      ...mapGoalRow(row),
      sync_status: 'deleted',
      updated_at: new Date().toISOString(),
    };
    db.runSync(
      `UPDATE goals
       SET sync_status = 'deleted', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [deletedGoal.updated_at, goalId, userId]
    );
    enqueueSync('goals', goalId, 'DELETE', deletedGoal);
  });
}

export function getAllCategoriesByUser(userId: string, type?: CategoryType): Category[] {
  const db = initializeDatabase();
  const rows = type
    ? type === 'both'
      ? db.getAllSync<RawCategoryRow>(
          `SELECT * FROM categories
           WHERE user_id = ? AND sync_status != 'deleted' AND type = ?
           ORDER BY is_archived ASC, name COLLATE NOCASE ASC`,
          [userId, type]
        )
      : db.getAllSync<RawCategoryRow>(
          `SELECT * FROM categories
           WHERE user_id = ? AND sync_status != 'deleted' AND type IN (?, 'both')
           ORDER BY is_archived ASC, name COLLATE NOCASE ASC`,
          [userId, type]
        )
    : db.getAllSync<RawCategoryRow>(
        `SELECT * FROM categories
         WHERE user_id = ? AND sync_status != 'deleted'
         ORDER BY is_archived ASC, name COLLATE NOCASE ASC`,
        [userId]
      );

  return rows.map((row) => ({
    ...row,
    is_archived: Boolean(row.is_archived),
  }));
}

export function createCategoryOffline(input: {
  user_id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
}): Category {
  const db = initializeDatabase();
  const name = input.name.trim();
  if (!input.user_id || !name) {
    throw new Error('Informe um nome para a categoria.');
  }

  const category: Category = {
    id: generateUUID(),
    user_id: input.user_id,
    name,
    type: input.type,
    icon: input.icon,
    color: input.color,
    is_archived: false,
    sync_status: 'pending',
    updated_at: new Date().toISOString(),
  };

  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO categories (
        id, user_id, name, type, icon, color, is_archived, sync_status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        category.id,
        category.user_id,
        category.name,
        category.type,
        category.icon,
        category.color,
        category.sync_status,
        category.updated_at,
      ]
    );
    enqueueSync('categories', category.id, 'INSERT', category);
  });

  return category;
}

export function updateCategoryOffline(
  id: string,
  userId: string,
  updates: { name: string; icon: string; color: string }
): Category {
  const db = initializeDatabase();
  let updatedCategory: Category | null = null;

  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawCategoryRow>(
      `SELECT * FROM categories WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [id, userId]
    );
    if (!row) {
      throw new Error('A categoria não foi encontrada para este usuário.');
    }

    const name = updates.name.trim();
    if (!name) {
      throw new Error('O nome da categoria não pode ficar vazio.');
    }
    const updatedAt = new Date().toISOString();
    updatedCategory = {
      ...row,
      name,
      icon: updates.icon,
      color: updates.color,
      is_archived: Boolean(row.is_archived),
      sync_status: 'pending',
      updated_at: updatedAt,
    };

    db.runSync(
      `UPDATE categories SET name = ?, icon = ?, color = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [name, updates.icon, updates.color, updatedAt, id, userId]
    );
    enqueueSync('categories', id, 'UPDATE', updatedCategory);
  });

  if (!updatedCategory) {
    throw new Error('Não foi possível atualizar a categoria.');
  }
  return updatedCategory;
}

export function toggleArchiveCategoryOffline(
  categoryId: string,
  userId: string,
  archive: boolean
): Category {
  const db = initializeDatabase();
  let updatedCategory: Category | null = null;

  db.withTransactionSync(() => {
    const row = db.getFirstSync<RawCategoryRow>(
      `SELECT * FROM categories WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [categoryId, userId]
    );
    if (!row) {
      throw new Error('A categoria não foi encontrada para este usuário.');
    }

    const updatedAt = new Date().toISOString();
    updatedCategory = {
      ...row,
      is_archived: archive,
      sync_status: 'pending',
      updated_at: updatedAt,
    };
    db.runSync(
      `UPDATE categories SET is_archived = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [archive ? 1 : 0, updatedAt, categoryId, userId]
    );
    enqueueSync('categories', categoryId, 'UPDATE', updatedCategory);
  });

  if (!updatedCategory) {
    throw new Error('Não foi possível alterar o arquivamento da categoria.');
  }
  return updatedCategory;
}

function mapTransactionRow(row: RawTransactionRow): Transaction {
  return {
    ...row,
    is_paid: Boolean(row.is_paid),
    is_recurring: Boolean(row.is_recurring),
    is_favorite: Boolean(row.is_favorite),
    is_ignored: Boolean(row.is_ignored),
  };
}

function getTransactionForUser(db: SQLite.SQLiteDatabase, id: string, userId: string): Transaction {
  const row = db.getFirstSync<RawTransactionRow>(
    `SELECT * FROM transactions WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [id, userId]
  );
  if (!row) {
    throw new Error('A transação não foi encontrada para este usuário.');
  }
  return mapTransactionRow(row);
}

function validateTransactionDate(date: string): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    throw new Error('A data da transação deve estar no formato AAAA-MM-DD.');
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    throw new Error('A data informada não é válida.');
  }
}

function validateTransactionInput(
  db: SQLite.SQLiteDatabase,
  input: TransactionInput
): { description: string; amount: number; destinationAccountId: string | null } {
  const category = input.categoryId
    ? db.getFirstSync<{ name: string }>(
        `SELECT name FROM categories
         WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
        [input.categoryId, input.userId]
      )
    : null;
  const fallbackDescription =
    input.type === 'income' ? 'Receita' : input.type === 'expense' ? 'Despesa' : 'Transferência';
  const description = input.description.trim() || category?.name || fallbackDescription;
  const amount = Math.abs(input.amount);
  if (!input.userId || !input.accountId) {
    throw new Error('Selecione uma conta para o lançamento.');
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Informe um valor maior que zero.');
  }
  validateTransactionDate(input.date);

  const sourceAccount = db.getFirstSync<{ id: string }>(
    `SELECT id FROM accounts
     WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [input.accountId, input.userId]
  );
  if (!sourceAccount) {
    throw new Error('A conta selecionada não está disponível.');
  }

  const destinationAccountId =
    input.type === 'transfer' ? (input.destinationAccountId ?? null) : null;
  if (input.type === 'transfer') {
    if (!destinationAccountId) {
      throw new Error('Selecione a conta de destino da transferência.');
    }
    if (destinationAccountId === input.accountId) {
      throw new Error('A conta de origem e destino devem ser diferentes.');
    }
    const destinationAccount = db.getFirstSync<{ id: string }>(
      `SELECT id FROM accounts
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [destinationAccountId, input.userId]
    );
    if (!destinationAccount) {
      throw new Error('A conta de destino não está disponível.');
    }
  }

  return { description, amount, destinationAccountId };
}

function updateAccountBalance(
  db: SQLite.SQLiteDatabase,
  userId: string,
  accountId: string,
  amountDelta: number,
  updatedAt: string
): void {
  const row = db.getFirstSync<RawAccountRow>(
    `SELECT * FROM accounts
     WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
    [accountId, userId]
  );
  if (!row) {
    throw new Error('Não foi possível atualizar o saldo: a conta não foi encontrada.');
  }

  const updatedAccount: Account = {
    ...row,
    current_balance: row.current_balance + amountDelta,
    include_in_total: Boolean(row.include_in_total),
    is_archived: Boolean(row.is_archived),
    sync_status: 'pending',
    updated_at: updatedAt,
  };
  if (!Number.isFinite(updatedAccount.current_balance)) {
    throw new Error('O saldo calculado para a conta é inválido.');
  }

  db.runSync(
    `UPDATE accounts SET current_balance = ?, sync_status = 'pending', updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [updatedAccount.current_balance, updatedAt, accountId, userId]
  );
  enqueueSync('accounts', accountId, 'UPDATE', updatedAccount);
}

function applyTransactionBalanceImpact(
  db: SQLite.SQLiteDatabase,
  transaction: Transaction,
  direction: 1 | -1,
  updatedAt: string
): void {
  if (!transaction.is_paid || transaction.type === 'adjustment') return;

  const amount = Math.abs(transaction.amount) * direction;
  if (transaction.type === 'income') {
    updateAccountBalance(db, transaction.user_id, transaction.account_id, amount, updatedAt);
    return;
  }
  if (transaction.type === 'expense') {
    updateAccountBalance(db, transaction.user_id, transaction.account_id, -amount, updatedAt);
    return;
  }

  updateAccountBalance(db, transaction.user_id, transaction.account_id, -amount, updatedAt);
  if (transaction.destination_account_id) {
    updateAccountBalance(
      db,
      transaction.user_id,
      transaction.destination_account_id,
      amount,
      updatedAt
    );
  }
}

function createTransactionRecord(
  input: TransactionInput,
  id: string,
  recurrenceGroupId: string | null,
  repeatMode: CreateTransactionInput['repeatMode'],
  isPaid: boolean,
  date: string,
  updatedAt: string,
  description: string,
  amount: number,
  destinationAccountId: string | null
): Transaction {
  const isRecurring = recurrenceGroupId !== null;
  return {
    id,
    user_id: input.userId,
    account_id: input.accountId,
    destination_account_id: destinationAccountId,
    category_id: input.categoryId ?? null,
    invoice_id: null,
    type: input.type,
    description,
    amount,
    date,
    is_paid: isPaid,
    is_recurring: isRecurring,
    recurrence_rule: isRecurring ? repeatMode ?? 'monthly' : null,
    recurrence_group_id: recurrenceGroupId,
    is_favorite: false,
    is_ignored: input.isIgnored ?? false,
    notes: input.notes?.trim() || null,
    sync_status: 'pending',
    updated_at: updatedAt,
  };
}

function saveTransactionLocalDetails(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  userId: string,
  details: TransactionLocalDetails | undefined,
  updatedAt: string
): void {
  const tagIds = [...new Set(details?.tagIds ?? [])];
  for (const tagId of tagIds) {
    const tag = db.getFirstSync<{ id: string }>(
      `SELECT id FROM tags
       WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [tagId, userId]
    );
    if (!tag) throw new Error('Um dos marcadores selecionados não está disponível.');
  }

  const reminderAt = details?.reminderAt?.trim() || null;
  if (reminderAt) validateTransactionDate(reminderAt.slice(0, 10));
  const attachmentUri = details?.attachmentUri?.trim() || null;
  const attachmentName = details?.attachmentName?.trim() || null;
  if (!tagIds.length && !reminderAt && !attachmentUri && !attachmentName) {
    db.runSync(
      `DELETE FROM transaction_metadata WHERE transaction_id = ? AND user_id = ?`,
      [transactionId, userId]
    );
    return;
  }
  if (attachmentName && !attachmentUri) {
    throw new Error('O comprovante selecionado não tem um caminho válido.');
  }

  db.runSync(
    `INSERT INTO transaction_metadata (
       transaction_id, user_id, tags_json, reminder_at, attachment_uri, attachment_name, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(transaction_id, user_id) DO UPDATE SET
       tags_json = excluded.tags_json,
       reminder_at = excluded.reminder_at,
       attachment_uri = excluded.attachment_uri,
       attachment_name = excluded.attachment_name,
       updated_at = excluded.updated_at`,
    [
      transactionId,
      userId,
      JSON.stringify(tagIds),
      reminderAt,
      attachmentUri,
      attachmentName,
      updatedAt,
    ]
  );
}

export function getTransactionLocalDetails(
  transactionId: string,
  userId: string
): TransactionLocalDetails {
  const row = initializeDatabase().getFirstSync<{
    tags_json: string;
    reminder_at: string | null;
    attachment_uri: string | null;
    attachment_name: string | null;
  }>(
    `SELECT tags_json, reminder_at, attachment_uri, attachment_name
     FROM transaction_metadata WHERE transaction_id = ? AND user_id = ?`,
    [transactionId, userId]
  );
  if (!row) {
    return { tagIds: [], reminderAt: null, attachmentUri: null, attachmentName: null };
  }
  let tagIds: unknown;
  try {
    tagIds = JSON.parse(row.tags_json);
  } catch {
    throw new Error('Os marcadores locais deste lançamento estão corrompidos.');
  }
  if (!Array.isArray(tagIds) || !tagIds.every((tagId) => typeof tagId === 'string')) {
    throw new Error('Os marcadores locais deste lançamento têm um formato inválido.');
  }
  return {
    tagIds,
    reminderAt: row.reminder_at,
    attachmentUri: row.attachment_uri,
    attachmentName: row.attachment_name,
  };
}

function getDateForMonthOffset(date: string, monthOffset: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const targetMonth = new Date(year, month - 1 + monthOffset, 1);
  const lastDayOfTargetMonth = new Date(
    targetMonth.getFullYear(),
    targetMonth.getMonth() + 1,
    0
  ).getDate();
  const targetDay = Math.min(day, lastDayOfTargetMonth);
  return `${targetMonth.getFullYear()}-${String(targetMonth.getMonth() + 1).padStart(2, '0')}-${String(
    targetDay
  ).padStart(2, '0')}`;
}

function getDateForRepeatOffset(
  date: string,
  offset: number,
  repeatMode: CreateTransactionInput['repeatMode']
): string {
  if (repeatMode !== 'weekly') return getDateForMonthOffset(date, offset);
  const [year, month, day] = date.split('-').map(Number);
  const nextDate = new Date(year, month - 1, day + offset * 7);
  return `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(
    nextDate.getDate()
  ).padStart(2, '0')}`;
}

export function createTransactionOffline(input: CreateTransactionInput): Transaction[] {
  const db = initializeDatabase();
  const repeatMonths = input.repeatMonths ?? 1;
  const repeatMode = input.repeatMode ?? 'monthly';
  if (!Number.isSafeInteger(repeatMonths) || repeatMonths < 1 || repeatMonths > 24) {
    throw new Error('A repetição deve ser um número inteiro entre 1 e 24.');
  }
  if (repeatMode === 'installments' && input.type !== 'expense') {
    throw new Error('O parcelamento está disponível somente para despesas.');
  }

  const validation = validateTransactionInput(db, input);
  const totalCents = Math.round(validation.amount * 100);
  if (repeatMode === 'installments' && totalCents < repeatMonths) {
    throw new Error('O valor não pode ser dividido em parcelas menores que um centavo.');
  }
  const baseCents = Math.floor(totalCents / repeatMonths);
  const firstInstallmentCents = baseCents + (totalCents % repeatMonths);
  const recurrenceGroupId = repeatMonths > 1 ? generateUUID() : null;
  const createdTransactions: Transaction[] = [];

  db.withTransactionSync(() => {
    for (let monthOffset = 0; monthOffset < repeatMonths; monthOffset += 1) {
      const updatedAt = new Date().toISOString();
      const transaction = createTransactionRecord(
        input,
        generateUUID(),
        recurrenceGroupId,
        repeatMode,
        monthOffset === 0 && input.isPaid,
        getDateForRepeatOffset(input.date, monthOffset, repeatMode),
        updatedAt,
        validation.description,
        repeatMode === 'installments'
          ? (monthOffset === 0 ? firstInstallmentCents : baseCents) / 100
          : validation.amount,
        validation.destinationAccountId
      );

      db.runSync(
        `INSERT INTO transactions (
          id, user_id, account_id, destination_account_id, category_id, invoice_id,
          type, description, amount, date, is_paid, is_recurring, recurrence_rule,
          recurrence_group_id, is_favorite, is_ignored, notes, sync_status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          transaction.id,
          transaction.user_id,
          transaction.account_id,
          transaction.destination_account_id,
          transaction.category_id,
          transaction.invoice_id,
          transaction.type,
          transaction.description,
          transaction.amount,
          transaction.date,
          transaction.is_paid ? 1 : 0,
          transaction.is_recurring ? 1 : 0,
          transaction.recurrence_rule,
          transaction.recurrence_group_id,
          0,
          transaction.is_ignored ? 1 : 0,
          transaction.notes,
          transaction.sync_status,
          transaction.updated_at,
        ]
      );
      enqueueSync('transactions', transaction.id, 'INSERT', transaction);
      saveTransactionLocalDetails(
        db,
        transaction.id,
        transaction.user_id,
        input.localDetails,
        transaction.updated_at
      );

      if (monthOffset === 0) {
        applyTransactionBalanceImpact(db, transaction, 1, updatedAt);
      }
      createdTransactions.push(transaction);
    }
  });

  return createdTransactions;
}

export function updateTransactionOffline(id: string, input: TransactionInput): Transaction {
  const db = initializeDatabase();
  let updatedTransaction: Transaction | null = null;

  db.withTransactionSync(() => {
    const previousTransaction = getTransactionForUser(db, id, input.userId);
    if (previousTransaction.invoice_id) {
      throw new Error('Compras de cartão são gerenciadas pela fatura e não podem ser editadas aqui.');
    }
    const validation = validateTransactionInput(db, input);
    const updatedAt = new Date().toISOString();

    applyTransactionBalanceImpact(db, previousTransaction, -1, updatedAt);
    updatedTransaction = {
      ...previousTransaction,
      account_id: input.accountId,
      destination_account_id: validation.destinationAccountId,
      category_id: input.categoryId ?? null,
      type: input.type,
      description: validation.description,
      amount: validation.amount,
      date: input.date,
      is_paid: input.isPaid,
      is_ignored: input.isIgnored ?? previousTransaction.is_ignored,
      notes: input.notes?.trim() || null,
      sync_status: 'pending' as const,
      updated_at: updatedAt,
    };

    db.runSync(
      `UPDATE transactions SET
        account_id = ?, destination_account_id = ?, category_id = ?, type = ?,
        description = ?, amount = ?, date = ?, is_paid = ?, is_ignored = ?, notes = ?,
        sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        updatedTransaction.account_id,
        updatedTransaction.destination_account_id,
        updatedTransaction.category_id,
        updatedTransaction.type,
        updatedTransaction.description,
        updatedTransaction.amount,
        updatedTransaction.date,
        updatedTransaction.is_paid ? 1 : 0,
        updatedTransaction.is_ignored ? 1 : 0,
        updatedTransaction.notes,
        updatedAt,
        id,
        input.userId,
      ]
    );
    saveTransactionLocalDetails(
      db,
      id,
      input.userId,
      input.localDetails,
      updatedTransaction.updated_at
    );
    enqueueSync('transactions', id, 'UPDATE', updatedTransaction);
    applyTransactionBalanceImpact(db, updatedTransaction, 1, updatedAt);
  });

  if (!updatedTransaction) {
    throw new Error('Não foi possível atualizar a transação.');
  }
  return updatedTransaction;
}

export function deleteTransactionOffline(id: string, userId: string): void {
  const db = initializeDatabase();
  const initialTransaction = getTransactionForUser(db, id, userId);
  if (initialTransaction.invoice_id) {
    const linkedCardTx = findCreditCardTransactionForTransaction(userId, initialTransaction);
    if (linkedCardTx) {
      deleteCardExpenseOffline(linkedCardTx.id, userId);
      return;
    }
    db.withTransactionSync(() => {
      const updatedAt = new Date().toISOString();
      const deletedTransaction: Transaction = {
        ...initialTransaction,
        sync_status: 'deleted',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE transactions SET sync_status = 'deleted', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, id, userId]
      );
      db.runSync(
        `DELETE FROM transaction_metadata WHERE transaction_id = ? AND user_id = ?`,
        [id, userId]
      );
      enqueueSync('transactions', id, 'DELETE', deletedTransaction);
      recalculateCreditCardInvoiceTotal(db, initialTransaction.invoice_id!, userId);
    });
    return;
  }
  db.withTransactionSync(() => {
    const transaction = getTransactionForUser(db, id, userId);
    const updatedAt = new Date().toISOString();
    applyTransactionBalanceImpact(db, transaction, -1, updatedAt);
    const deletedTransaction: Transaction = {
      ...transaction,
      sync_status: 'deleted',
      updated_at: updatedAt,
    };

    db.runSync(
      `UPDATE transactions SET sync_status = 'deleted', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [updatedAt, id, userId]
    );
    db.runSync(
      `DELETE FROM transaction_metadata WHERE transaction_id = ? AND user_id = ?`,
      [id, userId]
    );
    enqueueSync('transactions', id, 'DELETE', deletedTransaction);
  });
}

export function deleteAccountOffline(accountId: string, userId: string): void {
  const db = initializeDatabase();
  db.withTransactionSync(() => {
    const account = db.getFirstSync<RawAccountRow>(
      `SELECT * FROM accounts WHERE id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [accountId, userId]
    );
    if (!account) throw new Error('A conta não foi encontrada para este usuário.');
    const updatedAt = new Date().toISOString();
    const linkedTransactions = db.getAllSync<RawTransactionRow>(
      `SELECT * FROM transactions
       WHERE user_id = ? AND (account_id = ? OR destination_account_id = ?)
         AND sync_status != 'deleted'`,
      [userId, accountId, accountId]
    );
    const affectedInvoiceIds = new Set<string>();
    const fallbackAccount = db.getFirstSync<{ id: string }>(
      `SELECT id FROM accounts
       WHERE user_id = ? AND id != ? AND is_archived = 0 AND sync_status != 'deleted'
       ORDER BY updated_at DESC LIMIT 1`,
      [userId, accountId]
    );

    for (const row of linkedTransactions) {
      const transaction = mapTransactionRow(row);
      if (transaction.invoice_id) {
        if (fallbackAccount && transaction.account_id === accountId) {
          const reassigned: Transaction = {
            ...transaction,
            account_id: fallbackAccount.id,
            sync_status: 'pending',
            updated_at: updatedAt,
          };
          db.runSync(
            `UPDATE transactions SET account_id = ?, sync_status = 'pending', updated_at = ?
             WHERE id = ? AND user_id = ?`,
            [fallbackAccount.id, updatedAt, transaction.id, userId]
          );
          enqueueSync('transactions', transaction.id, 'UPDATE', reassigned);
        }
        continue;
      }

      db.runSync(
        `DELETE FROM transaction_metadata WHERE transaction_id = ? AND user_id = ?`,
        [transaction.id, userId]
      );
      const deletedTransaction: Transaction = {
        ...transaction,
        sync_status: 'deleted',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE transactions SET sync_status = 'deleted', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, transaction.id, userId]
      );
      enqueueSync('transactions', transaction.id, 'DELETE', deletedTransaction);
    }
    affectedInvoiceIds.forEach((invoiceId) =>
      recalculateCreditCardInvoiceTotal(db, invoiceId, userId)
    );
    const linkedCards = db.getAllSync<RawCreditCardRow>(
      `SELECT * FROM credit_cards
       WHERE default_payment_account_id = ? AND user_id = ? AND sync_status != 'deleted'`,
      [accountId, userId]
    );
    for (const cardRow of linkedCards) {
      const card = mapCreditCardRow(cardRow);
      db.runSync(
        `UPDATE credit_cards SET default_payment_account_id = NULL, sync_status = 'pending', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, card.id, userId]
      );
      enqueueSync('credit_cards', card.id, 'UPDATE', { ...card, default_payment_account_id: null, sync_status: 'pending', updated_at: updatedAt });
    }
    db.runSync(
      `UPDATE profiles SET default_account_id = NULL, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND default_account_id = ?`,
      [updatedAt, userId, accountId]
    );
    const profile = db.getFirstSync<RawProfileRow>(
      `SELECT * FROM profiles WHERE id = ?`,
      [userId]
    );
    if (profile) {
      enqueueSync('profiles', userId, 'UPDATE', profile);
    }
    const deletedAccount: Account = {
      ...account,
      include_in_total: Boolean(account.include_in_total),
      is_archived: Boolean(account.is_archived),
      sync_status: 'deleted',
      updated_at: updatedAt,
    };
    db.runSync(
      `UPDATE accounts SET sync_status = 'deleted', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [updatedAt, accountId, userId]
    );
    enqueueSync('accounts', accountId, 'DELETE', deletedAccount);
  });
}

export function clearAccountRecordsOffline(accountId: string, userId: string): number {
  const db = initializeDatabase();
  let deletedCount = 0;
  db.withTransactionSync(() => {
    const rows = db.getAllSync<RawTransactionRow>(
      `SELECT * FROM transactions
       WHERE user_id = ? AND (account_id = ? OR destination_account_id = ?)
         AND invoice_id IS NULL
         AND sync_status != 'deleted'`,
      [userId, accountId, accountId]
    );
    const updatedAt = new Date().toISOString();
    for (const row of rows) {
      const transaction = mapTransactionRow(row);
      db.runSync(
        `DELETE FROM transaction_metadata WHERE transaction_id = ? AND user_id = ?`,
        [transaction.id, userId]
      );
      const deletedTransaction: Transaction = {
        ...transaction,
        sync_status: 'deleted',
        updated_at: updatedAt,
      };
      db.runSync(
        `DELETE FROM sync_queue
         WHERE operation != 'DELETE' AND table_name = 'transactions' AND record_id = ?`,
        [transaction.id]
      );
      db.runSync(
        `UPDATE transactions SET sync_status = 'deleted', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, transaction.id, userId]
      );
      enqueueSync('transactions', transaction.id, 'DELETE', deletedTransaction);
      deletedCount += 1;
    }
    const account = db.getFirstSync<RawAccountRow>(
      `SELECT * FROM accounts WHERE id = ? AND user_id = ?`,
      [accountId, userId]
    );
    if (account) {
      db.runSync(
        `UPDATE accounts SET current_balance = initial_balance, sync_status = 'pending', updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [updatedAt, accountId, userId]
      );
      enqueueSync('accounts', accountId, 'UPDATE', {
        ...account,
        current_balance: account.initial_balance,
        sync_status: 'pending',
        updated_at: updatedAt,
      });
    }
  });
  return deletedCount;
}

export function clearAllUserRecordsOffline(userId: string): void {
  if (!userId) throw new Error('Usuário inválido para limpar os registros.');
  const db = initializeDatabase();
  db.withTransactionSync(() => {
    const updatedAt = new Date().toISOString();

    // 1. Reseta o perfil para o estado inicial de um novo usuário antes de excluir contas
    // (evita violação de FK em profiles.default_account_id no Supabase)
    const profileRow = db.getFirstSync<RawProfileRow>(
      `SELECT * FROM profiles WHERE id = ?`,
      [userId]
    );
    if (profileRow) {
      const defaultHomeCards = DEFAULT_HOME_CARDS_CONFIG.map((item) => ({ ...item }));
      const resetProfile: Profile = {
        ...profileRow,
        default_account_id: null,
        planning_cc_mode: 'due_date',
        biometric_enabled: Boolean(profileRow.biometric_enabled),
        home_cards_config: defaultHomeCards,
        sync_status: 'pending',
        updated_at: updatedAt,
      };
      db.runSync(
        `UPDATE profiles
         SET default_account_id = NULL,
             planning_cc_mode = 'due_date',
             home_cards_config = ?,
             sync_status = 'pending',
             updated_at = ?
         WHERE id = ?`,
        [JSON.stringify(defaultHomeCards), updatedAt, userId]
      );
      enqueueSync('profiles', userId, 'UPDATE', resetProfile);
    }

    // 2. Remove operações pendentes de INSERT/UPDATE dos dados do usuário que serão apagados
    db.runSync(
      `DELETE FROM sync_queue
       WHERE operation != 'DELETE'
         AND table_name IN (
           'credit_card_transactions',
           'transactions',
           'credit_card_invoices',
           'monthly_budgets',
           'goals',
           'credit_cards',
           'categories',
           'tags',
           'accounts'
         )
         AND json_extract(payload, '$.user_id') = ?`,
      [userId]
    );

    // 3. Remove todos os registros financeiros e cadastros em ordem filha -> pai
    // e enfileira DELETE para espelhar a limpeza completa no Supabase
    const syncableUserTables: SyncableTableName[] = [
      'credit_card_transactions',
      'transactions',
      'credit_card_invoices',
      'monthly_budgets',
      'goals',
      'credit_cards',
      'categories',
      'tags',
      'accounts',
    ];

    for (const table of syncableUserTables) {
      const rows = db.getAllSync<{ id: string; sync_status: SyncStatus }>(
        `SELECT id, sync_status FROM ${table} WHERE user_id = ?`,
        [userId]
      );
      for (const row of rows) {
        if (row.sync_status !== 'deleted') {
          enqueueSync(table, row.id, 'DELETE', {
            id: row.id,
            user_id: userId,
            sync_status: 'deleted',
            updated_at: updatedAt,
          });
        }
      }
      // Mantém tombstone 'deleted' localmente até o syncEngine confirmar o DELETE no Supabase,
      // evitando que pullFromSupabase reinsira os registros caso o usuário saia/entre antes do envio.
      db.runSync(
        `UPDATE ${table} SET sync_status = 'deleted', updated_at = ? WHERE user_id = ?`,
        [updatedAt, userId]
      );
    }

    // 4. Limpa tabelas auxiliares exclusivamente locais
    db.runSync(`DELETE FROM transaction_metadata WHERE user_id = ?`, [userId]);
    db.runSync(`DELETE FROM planning_spending_goal_settings WHERE user_id = ?`, [userId]);
  });
  notifyQueueListeners();
}

export function deleteUserAccountCascadeOffline(userId: string): void {
  if (!userId) throw new Error('Usuário inválido para excluir a conta.');
  const db = initializeDatabase();
  db.withTransactionSync(() => {
    const updatedAt = new Date().toISOString();
    db.runSync(`DELETE FROM transaction_metadata WHERE user_id = ?`, [userId]);
    const tables: Array<{ table: SyncableTableName; sql: string }> = [
      { table: 'credit_card_transactions', sql: 'credit_card_transactions' },
      { table: 'credit_card_invoices', sql: 'credit_card_invoices' },
      { table: 'transactions', sql: 'transactions' },
      { table: 'monthly_budgets', sql: 'monthly_budgets' },
      { table: 'goals', sql: 'goals' },
      { table: 'credit_cards', sql: 'credit_cards' },
      { table: 'categories', sql: 'categories' },
      { table: 'tags', sql: 'tags' },
      { table: 'accounts', sql: 'accounts' },
      { table: 'profiles', sql: 'profiles' },
    ];
    for (const item of tables) {
      const rows = db.getAllSync<{ id: string }>(
        `SELECT id FROM ${item.sql} WHERE ${item.sql === 'profiles' ? 'id' : 'user_id'} = ?`,
        [userId]
      );
      for (const row of rows) {
        db.runSync(
          `DELETE FROM sync_queue
           WHERE operation != 'DELETE' AND table_name = ? AND record_id = ?`,
          [item.table, row.id]
        );
        db.runSync(
          `UPDATE ${item.sql} SET sync_status = 'deleted', updated_at = ? WHERE id = ?`,
          [updatedAt, row.id]
        );
        enqueueSync(item.table, row.id, 'DELETE', {
          id: row.id,
          user_id: userId,
          sync_status: 'deleted',
          updated_at: updatedAt,
        });
      }
    }
  });
  notifyQueueListeners();
}

export function toggleTransactionPaidOffline(id: string, userId: string): Transaction {
  const db = initializeDatabase();
  let updatedTransaction: Transaction | null = null;

  db.withTransactionSync(() => {
    const previousTransaction = getTransactionForUser(db, id, userId);
    if (previousTransaction.invoice_id) {
      throw new Error('Compras de cartão têm status controlado pela fatura.');
    }
    const updatedAt = new Date().toISOString();
    applyTransactionBalanceImpact(db, previousTransaction, -1, updatedAt);
    updatedTransaction = {
      ...previousTransaction,
      is_paid: !previousTransaction.is_paid,
      sync_status: 'pending' as const,
      updated_at: updatedAt,
    };

    db.runSync(
      `UPDATE transactions SET is_paid = ?, sync_status = 'pending', updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [updatedTransaction.is_paid ? 1 : 0, updatedAt, id, userId]
    );
    enqueueSync('transactions', id, 'UPDATE', updatedTransaction);
    applyTransactionBalanceImpact(db, updatedTransaction, 1, updatedAt);
  });

  if (!updatedTransaction) {
    throw new Error('Não foi possível alterar o status da transação.');
  }
  return updatedTransaction;
}

/**
 * Retorna movimentações do usuário no mês de referência (`YYYY-MM`).
 */
export function getTransactionsByMonth(
  userId: string,
  yearMonth: string,
  limit: number | null = 10
): Transaction[] {
  const db = initializeDatabase();
  const monthPrefix = `${yearMonth}%`;
  const rows =
    limit === null
      ? db.getAllSync<RawTransactionRow>(
          `SELECT * FROM transactions
           WHERE user_id = ? AND date LIKE ? AND sync_status != 'deleted'
           ORDER BY date DESC, updated_at DESC`,
          [userId, monthPrefix]
        )
      : db.getAllSync<RawTransactionRow>(
          `SELECT * FROM transactions
           WHERE user_id = ? AND date LIKE ? AND sync_status != 'deleted'
           ORDER BY date DESC, updated_at DESC
           LIMIT ?`,
          [userId, monthPrefix, limit]
        );

  return rows.map(mapTransactionRow);
}

export function getAccountTransactionCounts(
  accountId: string,
  userId: string
): { expenses: number; incomes: number; transfers: number } {
  const db = initializeDatabase();
  const row = db.getFirstSync<{
    expenses: number | null;
    incomes: number | null;
    transfers: number | null;
  }>(
    `SELECT
       SUM(CASE WHEN type = 'expense' AND account_id = ? THEN 1 ELSE 0 END) AS expenses,
       SUM(CASE WHEN type = 'income' AND account_id = ? THEN 1 ELSE 0 END) AS incomes,
       SUM(CASE WHEN type = 'transfer'
         AND (account_id = ? OR destination_account_id = ?) THEN 1 ELSE 0 END) AS transfers
     FROM transactions
     WHERE user_id = ? AND invoice_id IS NULL AND sync_status != 'deleted'`,
    [accountId, accountId, accountId, accountId, userId]
  );

  return {
    expenses: row?.expenses ?? 0,
    incomes: row?.incomes ?? 0,
    transfers: row?.transfers ?? 0,
  };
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
     WHERE user_id = ? AND date LIKE ? AND invoice_id IS NULL AND is_ignored = 0 AND sync_status != 'deleted'`,
    [userId, monthPrefix]
  );

  return {
    income: row?.income ?? 0,
    expense: row?.expense ?? 0,
  };
}

export interface CategoryBreakdownByMonthItem {
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string;
  totalAmount: number;
  percentage: number;
}

export interface AccountBreakdownByMonthItem {
  accountId: string;
  accountName: string;
  accountColor: string;
  bankPreset: string | null;
  incomeTotal: number;
  expenseTotal: number;
  netBalance: number;
}

export interface MonthlyCashflowHistoryItem {
  yearMonth: string;
  label: string;
  incomeTotal: number;
  expenseTotal: number;
  balance: number;
}

function assertValidAnalyticsMonth(yearMonth: string): void {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) {
    throw new Error('O mês deve estar no formato AAAA-MM e ser válido.');
  }
}

function getAnalyticsMonthBounds(yearMonth: string): { start: string; end: string } {
  assertValidAnalyticsMonth(yearMonth);
  return {
    start: `${yearMonth}-01`,
    end: `${addMonthsToReferenceMonth(yearMonth, 1)}-01`,
  };
}

export function getCategoryBreakdownByMonth(
  userId: string,
  yearMonth: string,
  type: 'expense' | 'income'
): CategoryBreakdownByMonthItem[] {
  if (!userId) throw new Error('Usuário inválido para consultar as categorias.');
  const { start, end } = getAnalyticsMonthBounds(yearMonth);
  const db = initializeDatabase();
  const rows = db.getAllSync<{
    category_id: string | null;
    category_name: string;
    category_color: string;
    category_icon: string;
    total_amount: number | null;
  }>(
    `SELECT
       transactions.category_id,
       COALESCE(categories.name, 'Sem categoria') AS category_name,
       COALESCE(categories.color, '#94A3B8') AS category_color,
       COALESCE(categories.icon, 'Tag') AS category_icon,
       COALESCE(SUM(
         CASE WHEN transactions.type = 'expense'
           THEN ABS(transactions.amount) ELSE transactions.amount END
       ), 0) AS total_amount
     FROM transactions
     LEFT JOIN categories
       ON categories.id = transactions.category_id
       AND categories.user_id = transactions.user_id
     WHERE transactions.user_id = ?
        AND transactions.type = ?
        AND transactions.invoice_id IS NULL
        AND transactions.is_ignored = 0
        AND transactions.sync_status != 'deleted'
        AND transactions.date >= ?
        AND transactions.date < ?
     GROUP BY transactions.category_id, categories.name, categories.color, categories.icon
     ORDER BY total_amount DESC, category_name COLLATE NOCASE ASC`,
    [userId, type, start, end]
  );
  const total = rows.reduce((sum, row) => sum + (row.total_amount ?? 0), 0);

  return rows.map((row) => {
    const totalAmount = row.total_amount ?? 0;
    return {
      categoryId: row.category_id,
      categoryName: row.category_name,
      categoryColor: row.category_color,
      categoryIcon: row.category_icon,
      totalAmount,
      percentage: total > 0 ? (totalAmount / total) * 100 : 0,
    };
  });
}

export function getAccountBreakdownByMonth(
  userId: string,
  yearMonth: string
): AccountBreakdownByMonthItem[] {
  if (!userId) throw new Error('Usuário inválido para consultar as contas.');
  const { start, end } = getAnalyticsMonthBounds(yearMonth);
  const db = initializeDatabase();
  const rows = db.getAllSync<{
    account_id: string;
    account_name: string;
    account_color: string;
    bank_preset: string | null;
    income_total: number | null;
    expense_total: number | null;
  }>(
    `SELECT
       accounts.id AS account_id,
       accounts.name AS account_name,
       accounts.color AS account_color,
       accounts.bank_preset,
       COALESCE(SUM(CASE WHEN transactions.type = 'income'
         THEN transactions.amount ELSE 0 END), 0) AS income_total,
       COALESCE(SUM(CASE WHEN transactions.type = 'expense'
         THEN ABS(transactions.amount) ELSE 0 END), 0) AS expense_total
     FROM accounts
     INNER JOIN transactions
       ON transactions.account_id = accounts.id
       AND transactions.user_id = accounts.user_id
     WHERE accounts.user_id = ?
        AND accounts.sync_status != 'deleted'
        AND transactions.type IN ('income', 'expense')
        AND transactions.invoice_id IS NULL
        AND transactions.is_ignored = 0
        AND transactions.sync_status != 'deleted'
        AND transactions.date >= ?
        AND transactions.date < ?
     GROUP BY accounts.id, accounts.name, accounts.color, accounts.bank_preset
       ORDER BY (
         SUM(CASE WHEN transactions.type = 'income' THEN transactions.amount ELSE 0 END)
         + SUM(CASE WHEN transactions.type = 'expense' THEN ABS(transactions.amount) ELSE 0 END)
       ) DESC, account_name COLLATE NOCASE ASC`,
    [userId, start, end]
  );

  return rows.map((row) => {
    const incomeTotal = row.income_total ?? 0;
    const expenseTotal = row.expense_total ?? 0;
    return {
      accountId: row.account_id,
      accountName: row.account_name,
      accountColor: row.account_color,
      bankPreset: row.bank_preset,
      incomeTotal,
      expenseTotal,
      netBalance: incomeTotal - expenseTotal,
    };
  });
}

export function getMonthlyCashflowHistory(
  userId: string,
  centerYearMonth: string,
  monthsCount = 6
): MonthlyCashflowHistoryItem[] {
  if (!userId) throw new Error('Usuário inválido para consultar o histórico mensal.');
  assertValidAnalyticsMonth(centerYearMonth);
  if (!Number.isInteger(monthsCount) || monthsCount < 1) {
    throw new Error('A quantidade de meses deve ser um inteiro maior que zero.');
  }

  const firstMonth = addMonthsToReferenceMonth(centerYearMonth, -(monthsCount - 1));
  const { start } = getAnalyticsMonthBounds(firstMonth);
  const end = getAnalyticsMonthBounds(addMonthsToReferenceMonth(centerYearMonth, 1)).start;
  const db = initializeDatabase();
  const rows = db.getAllSync<{
    year_month: string;
    income_total: number | null;
    expense_total: number | null;
  }>(
    `SELECT
       SUBSTR(date, 1, 7) AS year_month,
       COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income_total,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN ABS(amount) ELSE 0 END), 0) AS expense_total
     FROM transactions
     WHERE user_id = ?
        AND type IN ('income', 'expense')
        AND invoice_id IS NULL
        AND is_ignored = 0
        AND sync_status != 'deleted'
        AND date >= ?
        AND date < ?
     GROUP BY SUBSTR(date, 1, 7)`,
    [userId, start, end]
  );
  const totalsByMonth = new Map(
    rows.map((row) => [
      row.year_month,
      {
        incomeTotal: row.income_total ?? 0,
        expenseTotal: row.expense_total ?? 0,
      },
    ])
  );
  const monthLabels = [
    'JAN.',
    'FEV.',
    'MAR.',
    'ABR.',
    'MAI.',
    'JUN.',
    'JUL.',
    'AGO.',
    'SET.',
    'OUT.',
    'NOV.',
    'DEZ.',
  ];

  return Array.from({ length: monthsCount }, (_, index) => {
    const yearMonth = addMonthsToReferenceMonth(firstMonth, index);
    const [year, month] = yearMonth.split('-');
    const totals = totalsByMonth.get(yearMonth) ?? { incomeTotal: 0, expenseTotal: 0 };
    return {
      yearMonth,
      label: `${monthLabels[Number(month) - 1]} ${year}`,
      incomeTotal: totals.incomeTotal,
      expenseTotal: totals.expenseTotal,
      balance: totals.incomeTotal - totals.expenseTotal,
    };
  });
}

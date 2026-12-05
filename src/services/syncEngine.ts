
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import {
  enqueueSync,
  getDatabase,
  getPendingSyncCount,
  getPendingSyncItems,
  incrementSyncRetry,
  initializeDatabase,
  markLocalRecordSynced,
  normalizeHomeCardsConfig,
  purgeLocalDeletedRecord,
  removeSyncQueueItem,
  subscribeSyncQueueChange,
} from '@/database/sqlite';
import { supabase } from '@/services/supabase';
import { DEFAULT_HOME_CARDS_CONFIG, type SyncableTableName } from '@/types/database';

export interface SyncStatusSnapshot {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

type SyncListener = (snapshot: SyncStatusSnapshot) => void;

const BOOLEAN_COLUMNS: ReadonlySet<string> = new Set([
  'biometric_enabled',
  'include_in_total',
  'is_archived',
  'is_paid',
  'is_recurring',
  'is_favorite',
  'is_ignored',
  'is_completed',
]);

const JSON_COLUMNS: ReadonlySet<string> = new Set(['home_cards_config']);

const TABLE_COLUMNS: Record<SyncableTableName, readonly string[]> = {
  profiles: [
    'id',
    'email',
    'full_name',
    'default_account_id',
    'planning_cc_mode',
    'biometric_enabled',
    'theme_mode',
    'home_cards_config',
    'updated_at',
  ],
  accounts: [
    'id',
    'user_id',
    'name',
    'type',
    'bank_preset',
    'icon',
    'color',
    'initial_balance',
    'current_balance',
    'include_in_total',
    'is_archived',
    'updated_at',
  ],
  categories: [
    'id',
    'user_id',
    'name',
    'type',
    'icon',
    'color',
    'is_archived',
    'updated_at',
  ],
  tags: ['id', 'user_id', 'name', 'color', 'updated_at'],
  credit_cards: [
    'id',
    'user_id',
    'name',
    'brand_preset',
    'icon',
    'color',
    'credit_limit',
    'closing_day',
    'due_day',
    'default_payment_account_id',
    'is_archived',
    'updated_at',
  ],
  credit_card_invoices: [
    'id',
    'user_id',
    'credit_card_id',
    'reference_month',
    'closing_date',
    'due_date',
    'total_amount',
    'paid_amount',
    'status',
    'paid_at',
    'paid_account_id',
    'updated_at',
  ],
  transactions: [
    'id',
    'user_id',
    'account_id',
    'destination_account_id',
    'category_id',
    'invoice_id',
    'type',
    'description',
    'amount',
    'date',
    'is_paid',
    'is_recurring',
    'recurrence_rule',
    'recurrence_group_id',
    'is_favorite',
    'is_ignored',
    'notes',
    'updated_at',
  ],
  credit_card_transactions: [
    'id',
    'user_id',
    'credit_card_id',
    'invoice_id',
    'category_id',
    'description',
    'amount',
    'purchase_date',
    'installment_current',
    'installment_total',
    'installment_group_id',
    'type',
    'is_ignored',
    'updated_at',
  ],
  monthly_budgets: ['id', 'user_id', 'reference_month', 'category_id', 'planned_amount', 'updated_at'],
  goals: [
    'id',
    'user_id',
    'name',
    'target_amount',
    'current_amount',
    'deadline',
    'icon',
    'color',
    'is_completed',
    'updated_at',
  ],
};

const PULL_ORDER: readonly SyncableTableName[] = [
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
];

function isNetworkConnected(state: NetInfoState): boolean {
  return Boolean(state.isConnected) && state.isInternetReachable !== false;
}

function sanitizePayloadForSupabase(
  rawPayload: Record<string, unknown>,
  tableName: SyncableTableName
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(rawPayload)) {
    if (key === 'sync_status') continue;

    if (BOOLEAN_COLUMNS.has(key)) {
      sanitized[key] = Boolean(value);
      continue;
    }

    if (JSON_COLUMNS.has(key)) {
      if (key === 'home_cards_config') {
        sanitized[key] = normalizeHomeCardsConfig(value);
        continue;
      }
      if (typeof value === 'string') {
        try {
          sanitized[key] = JSON.parse(value);
        } catch {
          sanitized[key] = null;
        }
        continue;
      }
    }

    sanitized[key] = value;
  }

  if (tableName === 'profiles' && sanitized.home_cards_config == null) {
    sanitized.home_cards_config = DEFAULT_HOME_CARDS_CONFIG;
  }

  return sanitized;
}

function toSQLiteValue(column: string, value: unknown): string | number | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (BOOLEAN_COLUMNS.has(column)) {
    return value ? 1 : 0;
  }

  if (JSON_COLUMNS.has(column)) {
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  if (typeof value === 'number' || typeof value === 'string') {
    return value;
  }

  return String(value);
}

class SyncEngineService {
  private isOnline = false;
  private isSyncing = false;
  private lastSyncedAt: string | null = null;
  private lastError: string | null = null;
  private listeners = new Set<SyncListener>();
  private netInfoUnsubscribe: (() => void) | null = null;
  private queueUnsubscribe: (() => void) | null = null;

  public getSnapshot(): SyncStatusSnapshot {
    let pendingCount = 0;
    try {
      pendingCount = getPendingSyncCount();
    } catch {
      pendingCount = 0;
    }

    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      pendingCount,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
    };
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch {
        // Isola falhas de listeners individuais
      }
    });
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Inicia o monitoramento de conectividade (`NetInfo`) e mudanças na `sync_queue`.
   */
  public start(): () => void {
    initializeDatabase();

    if (!this.queueUnsubscribe) {
      this.queueUnsubscribe = subscribeSyncQueueChange(() => {
        this.emit();
        if (this.isOnline && !this.isSyncing) {
          void this.syncPendingQueue();
        }
      });
    }

    if (!this.netInfoUnsubscribe) {
      this.netInfoUnsubscribe = NetInfo.addEventListener((state) => {
        const connected = isNetworkConnected(state);
        const becameOnline = !this.isOnline && connected;
        this.isOnline = connected;
        this.emit();

        if (becameOnline || (connected && getPendingSyncCount() > 0)) {
          void this.syncPendingQueue();
        }
      });

      void NetInfo.fetch().then((state) => {
        this.isOnline = isNetworkConnected(state);
        this.emit();
        if (this.isOnline && getPendingSyncCount() > 0) {
          void this.syncPendingQueue();
        }
      });
    }

    return () => {
      this.stop();
    };
  }

  public stop(): void {
    if (this.netInfoUnsubscribe) {
      this.netInfoUnsubscribe();
      this.netInfoUnsubscribe = null;
    }
    if (this.queueUnsubscribe) {
      this.queueUnsubscribe();
      this.queueUnsubscribe = null;
    }
  }

  /**
   * Processa a fila local `sync_queue` em ordem FIFO quando houver conexão e sessão ativa.
   */
  public async syncPendingQueue(manual = false): Promise<{ synced: number; failed: number }> {
    if (this.isSyncing) {
      return { synced: 0, failed: 0 };
    }

    const netState = await NetInfo.fetch();
    this.isOnline = isNetworkConnected(netState);

    if (!this.isOnline) {
      this.emit();
      return { synced: 0, failed: 0 };
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.user) {
      this.emit();
      return { synced: 0, failed: 0 };
    }

    const items = getPendingSyncItems();
    if (items.length === 0) {
      this.emit();
      return { synced: 0, failed: 0 };
    }

    // Evita loop automático se o item do topo já falhou 3+ vezes (libera no clique manual)
    if (!manual && items[0].retry_count >= 3) {
      this.emit();
      return { synced: 0, failed: 0 };
    }

    this.isSyncing = true;
    this.lastError = null;
    this.emit();

    let synced = 0;
    let failed = 0;
    const db = getDatabase();

    try {
      for (const item of items) {
        try {
          if (item.operation === 'DELETE') {
            const { error } = await supabase
              .from(item.table_name)
              .delete()
              .eq('id', item.record_id);

            if (error) {
              throw new Error(error.message);
            }

            removeSyncQueueItem(item.id);
            purgeLocalDeletedRecord(item.table_name, item.record_id);
            synced += 1;
            continue;
          }

          const parsedPayload = JSON.parse(item.payload) as Record<string, unknown>;
          const cleanPayload = sanitizePayloadForSupabase(parsedPayload, item.table_name);
          let deferDefaultAccountLink = false;
          const pendingAccountId =
            item.table_name === 'profiles' && typeof cleanPayload.default_account_id === 'string'
              ? cleanPayload.default_account_id
              : null;

          if (pendingAccountId) {
            const localAccount = db.getFirstSync<{ sync_status: string }>(
              `SELECT sync_status FROM accounts WHERE id = ? AND sync_status != 'deleted'`,
              [pendingAccountId]
            );

            if (!localAccount) {
              // Conta órfã inexistente: limpa a referência localmente e no envio
              cleanPayload.default_account_id = null;
              db.runSync(`UPDATE profiles SET default_account_id = NULL WHERE id = ?`, [
                item.record_id,
              ]);
            } else if (localAccount.sync_status !== 'synced') {
              // Conta ainda não subiu para o Supabase: envia o perfil sem FK agora
              // e agenda o vínculo para o fim da fila (após o INSERT da conta)
              cleanPayload.default_account_id = null;
              deferDefaultAccountLink = true;
            }
          }

          const { error } = await supabase
            .from(item.table_name)
            .upsert(cleanPayload, { onConflict: 'id' });

          if (error) {
            throw new Error(error.message);
          }

          removeSyncQueueItem(item.id);

          if (deferDefaultAccountLink && pendingAccountId) {
            enqueueSync('profiles', item.record_id, 'UPDATE', {
              ...cleanPayload,
              default_account_id: pendingAccountId,
              updated_at: new Date().toISOString(),
            });
          } else {
            markLocalRecordSynced(item.table_name, item.record_id);
          }

          synced += 1;
        } catch (err) {
          incrementSyncRetry(item.id);
          failed += 1;
          this.lastError = err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar.';
          break;
        }
      }

      if (synced > 0) {
        this.lastSyncedAt = new Date().toISOString();
      }
    } finally {
      this.isSyncing = false;
      this.emit();
    }

    return { synced, failed };
  }

  /**
   * Baixa registros atualizados da nuvem (Supabase) para o SQLite local,
   * preservando qualquer alteração local ainda pendente na fila (`sync_status != 'synced'`).
   */
  public async pullFromSupabase(userId: string): Promise<{ pulled: number }> {
    const netState = await NetInfo.fetch();
    this.isOnline = isNetworkConnected(netState);

    if (!this.isOnline) {
      this.emit();
      return { pulled: 0 };
    }

    const db = getDatabase();
    let pulled = 0;
    this.isSyncing = true;
    this.lastError = null;
    this.emit();

    try {
      for (const table of PULL_ORDER) {
        const filterColumn = table === 'profiles' ? 'id' : 'user_id';
        const { data, error } = await supabase.from(table).select('*').eq(filterColumn, userId);

        if (error) {
          throw new Error(`[${table}] ${error.message}`);
        }

        if (!data || data.length === 0) {
          continue;
        }

        const columns = TABLE_COLUMNS[table];
        const placeholders = [...columns, 'sync_status'].map(() => '?').join(', ');
        const updateSet = columns
          .filter((col) => col !== 'id')
          .map((col) => `${col} = excluded.${col}`)
          .concat(`sync_status = 'synced'`)
          .join(', ');

        const upsertSql = `
          INSERT INTO ${table} (${[...columns, 'sync_status'].join(', ')})
          VALUES (${placeholders})
          ON CONFLICT(id) DO UPDATE SET ${updateSet}
        `;

        db.withTransactionSync(() => {
          for (const remoteRow of data as Record<string, unknown>[]) {
            const remoteId = String(remoteRow.id ?? '');
            if (!remoteId) continue;

            const localRow = db.getFirstSync<{ updated_at: string; sync_status: string }>(
              `SELECT updated_at, sync_status FROM ${table} WHERE id = ?`,
              [remoteId]
            );

            // Nunca sobrescreve alterações ou exclusões locais ainda não enviadas à nuvem
            if (localRow && localRow.sync_status !== 'synced') {
              continue;
            }

            const pendingDelete = db.getFirstSync<{ id: number }>(
              `SELECT id FROM sync_queue WHERE table_name = ? AND record_id = ? AND operation = 'DELETE' LIMIT 1`,
              [table, remoteId]
            );
            if (pendingDelete) {
              continue;
            }

            const remoteUpdatedAt = String(remoteRow.updated_at ?? '');
            if (localRow && localRow.updated_at && remoteUpdatedAt) {
              const localTime = Date.parse(localRow.updated_at);
              const remoteTime = Date.parse(remoteUpdatedAt);
              if (!Number.isNaN(localTime) && !Number.isNaN(remoteTime) && remoteTime <= localTime) {
                continue;
              }
            }

            const values = columns.map((col) => {
              if (table === 'profiles' && col === 'home_cards_config') {
                return JSON.stringify(normalizeHomeCardsConfig(remoteRow[col]));
              }
              return toSQLiteValue(col, remoteRow[col]);
            });
            values.push('synced');
            db.runSync(upsertSql, values);
            pulled += 1;
          }
        });
      }

      this.lastSyncedAt = new Date().toISOString();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Falha ao baixar dados do Supabase.';
    } finally {
      this.isSyncing = false;
      this.emit();
    }

    return { pulled };
  }
}

export const syncEngine = new SyncEngineService();

/**
 * Tipagem forte de todo o schema relacional do MobFinance.
 * Espelha exatamente as 10 tabelas do PostgreSQL (Supabase) + colunas locais
 * de sincronização e a 11ª tabela exclusivamente local (`sync_queue`).
 */

export type SyncStatus = 'pending' | 'synced' | 'deleted';

export type SyncOperation = 'INSERT' | 'UPDATE' | 'DELETE';

export type ThemeMode = 'system' | 'light' | 'dark';

export type PlanningCreditCardMode = 'purchase_date' | 'due_date';

export type AccountType = 'checking' | 'wallet' | 'savings' | 'investment' | 'other';

export type CategoryType = 'income' | 'expense' | 'both';

export type TransactionType = 'income' | 'expense' | 'transfer' | 'adjustment';

export type InvoiceStatus = 'open' | 'closed' | 'paid' | 'partial';

export type CreditCardTransactionType = 'purchase' | 'refund' | 'adjustment' | 'fixed';

export type SyncableTableName =
  | 'profiles'
  | 'accounts'
  | 'categories'
  | 'tags'
  | 'credit_cards'
  | 'credit_card_invoices'
  | 'transactions'
  | 'credit_card_transactions'
  | 'monthly_budgets'
  | 'goals';

export interface HomeCardConfig {
  id: string;
  visible: boolean;
  order: number;
}

export const DEFAULT_HOME_CARDS_CONFIG: HomeCardConfig[] = [
  { id: 'balance_summary', visible: true, order: 0 },
  { id: 'accounts_list', visible: true, order: 1 },
  { id: 'monthly_flow', visible: true, order: 2 },
  { id: 'recent_transactions', visible: true, order: 3 },
];

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  default_account_id: string | null;
  planning_cc_mode: PlanningCreditCardMode;
  biometric_enabled: boolean;
  theme_mode: ThemeMode;
  home_cards_config: HomeCardConfig[];
  sync_status: SyncStatus;
  updated_at: string;
}

export interface Account {
  id: string;
  user_id: string;
  name: string;
  type: AccountType;
  bank_preset: string | null;
  icon: string;
  color: string;
  initial_balance: number;
  current_balance: number;
  include_in_total: boolean;
  is_archived: boolean;
  sync_status: SyncStatus;
  updated_at: string;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  is_archived: boolean;
  sync_status: SyncStatus;
  updated_at: string;
}

export interface Tag {
  id: string;
  user_id: string;
  name: string;
  color: string;
  sync_status: SyncStatus;
  updated_at: string;
}

export interface CreditCard {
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
  is_archived: boolean;
  sync_status: SyncStatus;
  updated_at: string;
}

export interface CreditCardInvoice {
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
  sync_status: SyncStatus;
  updated_at: string;
}

export interface Transaction {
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
  is_paid: boolean;
  is_recurring: boolean;
  recurrence_rule: string | null;
  recurrence_group_id: string | null;
  is_favorite: boolean;
  is_ignored: boolean;
  notes: string | null;
  sync_status: SyncStatus;
  updated_at: string;
}

export interface CreditCardTransaction {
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
  type: CreditCardTransactionType;
  is_ignored: boolean;
  sync_status: SyncStatus;
  updated_at: string;
}

export interface MonthlyBudget {
  id: string;
  user_id: string;
  reference_month: string;
  category_id: string | null;
  planned_amount: number;
  sync_status: SyncStatus;
  updated_at: string;
}

export interface Goal {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  deadline: string | null;
  icon: string;
  color: string;
  is_completed: boolean;
  sync_status: SyncStatus;
  updated_at: string;
}

export interface SyncQueueItem {
  id: number;
  table_name: SyncableTableName;
  record_id: string;
  operation: SyncOperation;
  payload: string;
  created_at: string;
  retry_count: number;
}

export type SyncableRecordMap = {
  profiles: Profile;
  accounts: Account;
  categories: Category;
  tags: Tag;
  credit_cards: CreditCard;
  credit_card_invoices: CreditCardInvoice;
  transactions: Transaction;
  credit_card_transactions: CreditCardTransaction;
  monthly_budgets: MonthlyBudget;
  goals: Goal;
};

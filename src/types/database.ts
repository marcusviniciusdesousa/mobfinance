export type AccountType =
  | 'checking'
  | 'savings'
  | 'wallet'
  | 'investment'
  | 'other';

export type TransactionType = 'income' | 'expense' | 'transfer';

export type RecurrenceType = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export type InvoiceStatus = 'open' | 'closed' | 'paid' | 'overdue';

export type GoalStatus = 'active' | 'completed' | 'paused';

export type ThemeMode = 'system' | 'light' | 'dark';

export type PlanningCreditCardMode = 'invoice_date' | 'purchase_date';

export type HomeCardKey =
  | 'accounts'
  | 'credit_cards'
  | 'monthly_balance'
  | 'expenses_by_category'
  | 'planning'
  | 'goals'
  | 'recent_transactions'
  | 'pending_bills'
  | 'credit_limit_overview'
  | 'daily_average'
  | 'spending_goal';

export type HomeCardDisplayMode = 'expanded' | 'compact';

export type HomeCardViewMode =
  | 'detailed'
  | 'compact'
  | 'floating'
  | 'carousel'
  | 'consolidated'
  | 'summary'
  | 'grid'
  | 'top3'
  | 'savings';

export const HOME_CARD_VIEW_MODES: Record<HomeCardKey, HomeCardViewMode[]> = {
  accounts: ['detailed', 'carousel', 'consolidated'],
  credit_cards: ['detailed', 'carousel', 'summary'],
  monthly_balance: ['detailed', 'savings'],
  expenses_by_category: ['detailed', 'grid', 'top3'],
  planning: ['detailed', 'floating', 'consolidated'],
  goals: ['detailed', 'carousel'],
  recent_transactions: ['detailed', 'compact'],
  pending_bills: ['detailed', 'compact'],
  credit_limit_overview: ['detailed', 'compact'],
  daily_average: ['detailed', 'compact'],
  spending_goal: ['detailed', 'compact'],
};

/**
 * Item de configuração dos cards da Home (persistido em `profiles.home_cards_config`).
 * A posição no array define a ordem de exibição. `mode` é derivado de `viewMode`
 * ('compact' => 'compact', demais => 'expanded') para manter compatibilidade.
 */
export interface HomeCardConfigItem {
  key: HomeCardKey;
  visible: boolean;
  mode: HomeCardDisplayMode;
  viewMode?: HomeCardViewMode;
}

export const DEFAULT_HOME_CARDS_CONFIG: HomeCardConfigItem[] = [
  { key: 'accounts', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'credit_cards', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'monthly_balance', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'expenses_by_category', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'planning', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'goals', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'recent_transactions', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'pending_bills', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'credit_limit_overview', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'daily_average', visible: true, mode: 'expanded', viewMode: 'detailed' },
  { key: 'spending_goal', visible: true, mode: 'expanded', viewMode: 'detailed' },
];

export type AppLockType = 'none' | 'pin' | 'pattern';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  currency: string;
  language: string;
  app_lock_enabled?: boolean;
  app_lock_type?: AppLockType | null;
  app_lock_biometric?: boolean;
  app_lock_updated_at?: string | null;
  home_cards_config?: HomeCardConfigItem[] | null;
  planning_cc_mode?: PlanningCreditCardMode | null;
  default_account_id?: string | null;
  default_credit_card_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Account {
  id: string;
  user_id: string;
  name: string;
  type: AccountType;
  institution: string | null;
  bank_code: string | null;
  initial_balance: number;
  current_balance: number;
  color: string;
  icon: string;
  include_in_total: boolean;
  is_default?: boolean;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  type: 'income' | 'expense';
  color: string;
  icon: string;
  parent_id: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface Tag {
  id: string;
  user_id: string;
  name: string;
  color: string;
  created_at: string;
}

export interface CreditCard {
  id: string;
  user_id: string;
  account_id: string | null;
  name: string;
  brand: string;
  last_four_digits: string | null;
  credit_limit: number;
  closing_day: number;
  due_day: number;
  color: string;
  is_default?: boolean;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreditCardInvoice {
  id: string;
  user_id: string;
  credit_card_id: string;
  reference_month: string; // YYYY-MM-01
  closing_date: string; // YYYY-MM-DD
  due_date: string; // YYYY-MM-DD
  total_amount: number;
  paid_amount: number;
  status: InvoiceStatus;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  type: TransactionType;
  amount: number;
  description: string;
  notes: string | null;
  transaction_date: string; // YYYY-MM-DD
  is_paid: boolean;
  is_fixed: boolean;
  recurrence_type: RecurrenceType;
  installment_group_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  created_at: string;
  updated_at: string;
}

export interface CreditCardTransaction {
  id: string;
  user_id: string;
  credit_card_id: string;
  invoice_id: string;
  category_id: string | null;
  amount: number;
  description: string;
  notes: string | null;
  purchase_date: string; // YYYY-MM-DD
  is_fixed: boolean;
  installment_group_id: string | null;
  installment_number: number;
  installment_total: number;
  created_at: string;
  updated_at: string;
}

export interface MonthlyBudget {
  id: string;
  user_id: string;
  category_id: string;
  reference_month: string; // YYYY-MM-01
  planned_amount: number;
  alert_threshold: number;
  created_at: string;
  updated_at: string;
}

export interface Goal {
  id: string;
  user_id: string;
  account_id: string | null;
  name: string;
  description: string | null;
  target_amount: number;
  current_amount: number;
  deadline: string | null; // YYYY-MM-DD
  color: string;
  icon: string;
  status: GoalStatus;
  created_at: string;
  updated_at: string;
}
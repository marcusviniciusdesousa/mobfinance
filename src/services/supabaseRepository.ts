import * as Crypto from 'expo-crypto';
import { supabase } from '@/services/supabase';
import {
  DEFAULT_HOME_CARDS_CONFIG,
  HOME_CARD_VIEW_MODES,
  Account,
  AccountType,
  Category,
  CreditCard,
  CreditCardInvoice,
  CreditCardTransaction,
  Goal,
  HomeCardConfigItem,
  HomeCardDisplayMode,
  HomeCardKey,
  HomeCardViewMode,
  InvoiceStatus,
  MonthlyBudget,
  PlanningCreditCardMode,
  Profile,
  RecurrenceType,
  Transaction,
  TransactionType,
} from '@/types/database';
import {
  PLANNING_SPENDING_GOAL_ICON,
  PLANNING_SPENDING_GOAL_NAME,
  createPlanningSpendingGoal,
  isPlanningSpendingGoalRecord,
  parsePlanningSpendingGoalNotes,
  serializePlanningSpendingGoalNotes,
  type PlanningSpendingGoalConfig,
  type SpendingGoalDeficitStrategy,
  type SpendingGoalFrequency,
  type SpendingGoalSurplusStrategy,
} from '@/utils/planningSpendingGoal';
import {
  getEffectiveInstallmentAmount,
  resolveCardTransactionEffectiveMonthKey,
} from '@/utils/budgetProgress';
// -----------------------------------------------------------------------------
// Helpers Utilitários
// -----------------------------------------------------------------------------

export const generateUUID = (): string => Crypto.randomUUID();

const nowIso = (): string => new Date().toISOString();

/** Data local (America/Sao_Paulo etc.) no formato YYYY-MM-DD — nunca UTC. */
const localIsoDate = (date: Date = new Date()): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;

const throwIfSupabaseError = (error: unknown, context: string): void => {
  if (!error) return;
  const message =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message: unknown }).message)
      : String(error);
  throw new Error(`[${context}] ${message}`);
};

const POSTGREST_PAGE_SIZE = 1000;

export const fetchAllPaginated = async <T>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
  context: string,
  pageSize: number = POSTGREST_PAGE_SIZE
): Promise<T[]> => {
  const allRows: T[] = [];
  let from = 0;

  while (true) {
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);
    throwIfSupabaseError(error, context);

    const page = data ?? [];
    allRows.push(...page);

    if (page.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return allRows;
};

export const normalizeHomeCardsConfig = (
  raw: unknown
): HomeCardConfigItem[] => {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }

  if (!Array.isArray(parsed)) {
    return DEFAULT_HOME_CARDS_CONFIG.map((item) => ({ ...item }));
  }

  const validKeys = new Set<HomeCardKey>(
    DEFAULT_HOME_CARDS_CONFIG.map((item) => item.key)
  );
  const seen = new Set<HomeCardKey>();
  const result: HomeCardConfigItem[] = [];

  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue;
    const key = (entry as { key?: HomeCardKey }).key;
    if (!key || !validKeys.has(key) || seen.has(key)) continue;
    seen.add(key);

    const visible = Boolean((entry as { visible?: boolean }).visible ?? true);
    const rawMode = (entry as { mode?: HomeCardDisplayMode }).mode;
    const rawViewMode = (entry as { viewMode?: HomeCardViewMode }).viewMode;
    const allowedViewModes = HOME_CARD_VIEW_MODES[key];

    let viewMode: HomeCardViewMode;
    if (rawViewMode && allowedViewModes.includes(rawViewMode)) {
      viewMode = rawViewMode;
    } else if (rawMode === 'compact' && allowedViewModes.includes('compact')) {
      viewMode = 'compact';
    } else {
      viewMode = 'detailed';
    }
    const mode: HomeCardDisplayMode = viewMode === 'compact' ? 'compact' : 'expanded';

    result.push({ key, visible, mode, viewMode });
  }

  for (const fallback of DEFAULT_HOME_CARDS_CONFIG) {
    if (!seen.has(fallback.key)) {
      result.push({ ...fallback });
    }
  }

  return result;
};

const normalizeMonthKey = (monthOrRef: string): string => {
  return monthOrRef.slice(0, 7);
};

const toReferenceMonth = (monthOrRef: string): string => {
  return `${normalizeMonthKey(monthOrRef)}-01`;
};

const addMonthsToMonthKey = (monthKey: string, delta: number): string => {
  const [y, m] = normalizeMonthKey(monthKey).split('-').map(Number);
  const zeroBased = y * 12 + (m - 1) + delta;
  const targetYear = Math.floor(zeroBased / 12);
  const targetMonth = ((zeroBased % 12) + 12) % 12;
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}`;
};

const clampDayInMonth = (year: number, month1Based: number, day: number): string => {
  const maxDay = new Date(year, month1Based, 0).getDate();
  const safeDay = Math.max(1, Math.min(maxDay, day));
  return `${year}-${String(month1Based).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
};

const buildMonthBounds = (monthKey: string): { start: string; end: string } => {
  const normalized = normalizeMonthKey(monthKey);
  const [yearStr, monthStr] = normalized.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${yearStr}-${monthStr}-01`,
    end: `${yearStr}-${monthStr}-${String(lastDay).padStart(2, '0')}`,
  };
};

const addRecurrenceStep = (
  isoDate: string,
  recurrence: Exclude<RecurrenceType, 'none'>,
  step: number
): string => {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (recurrence === 'daily') {
    const dt = new Date(y, m - 1, d + step);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
  if (recurrence === 'weekly') {
    const dt = new Date(y, m - 1, d + step * 7);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
  if (recurrence === 'yearly') {
    const targetYear = y + step;
    const maxDay = new Date(targetYear, m, 0).getDate();
    return `${targetYear}-${String(m).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`;
  }
  const zeroBasedMonth = m - 1 + step;
  const targetYear = y + Math.floor(zeroBasedMonth / 12);
  const targetMonth = ((zeroBasedMonth % 12) + 12) % 12;
  const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`;
};

// -----------------------------------------------------------------------------
// Perfis e Preferências
// -----------------------------------------------------------------------------

export const getProfile = async (userId: string): Promise<Profile | null> => {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  throwIfSupabaseError(error, 'getProfile');
  if (!data) return null;

  return {
    ...(data as Profile),
    home_cards_config: normalizeHomeCardsConfig(data.home_cards_config),
    planning_cc_mode:
      data.planning_cc_mode === 'purchase_date'
        ? 'purchase_date'
        : 'invoice_date',
  };
};

export const upsertProfile = async (
  profile: Partial<Profile> & { id: string; email: string }
): Promise<Profile> => {
  const timestamp = nowIso();
  const payload = {
    id: profile.id,
    email: profile.email,
    full_name: profile.full_name ?? null,
    avatar_url: profile.avatar_url ?? null,
    currency: profile.currency ?? 'BRL',
    language: profile.language ?? 'pt-BR',
    app_lock_enabled: profile.app_lock_enabled ?? false,
    app_lock_type: profile.app_lock_type ?? 'none',
    app_lock_biometric: profile.app_lock_biometric ?? false,
    app_lock_updated_at: profile.app_lock_updated_at ?? null,
    home_cards_config: normalizeHomeCardsConfig(profile.home_cards_config),
    planning_cc_mode: profile.planning_cc_mode ?? 'invoice_date',
    updated_at: timestamp,
  };

  const { data, error } = await supabase
    .from('profiles')
    .upsert(payload, { onConflict: 'id' })
    .select('*')
    .single();

  throwIfSupabaseError(error, 'upsertProfile');
  return data as Profile;
};

export const saveHomeCardsConfig = async (
  userId: string,
  config: HomeCardConfigItem[]
): Promise<HomeCardConfigItem[]> => {
  const normalized = normalizeHomeCardsConfig(config);
  const { data, error } = await supabase
    .from('profiles')
    .update({
      home_cards_config: normalized,
      updated_at: nowIso(),
    })
    .eq('id', userId)
    .select('id');

  throwIfSupabaseError(error, 'saveHomeCardsConfig');
  if (!data || data.length === 0) {
    throw new Error('[saveHomeCardsConfig] Perfil não encontrado para salvar a configuração.');
  }
  return normalized;
};

export const updateHomeCardsConfig = saveHomeCardsConfig;

export const updatePlanningCreditCardMode = async (
  userId: string,
  mode: PlanningCreditCardMode
): Promise<void> => {
  const { data, error } = await supabase
    .from('profiles')
    .update({
      planning_cc_mode: mode,
      updated_at: nowIso(),
    })
    .eq('id', userId)
    .select('id');

  throwIfSupabaseError(error, 'updatePlanningCreditCardMode');
  if (!data || data.length === 0) {
    throw new Error('[updatePlanningCreditCardMode] Perfil não encontrado.');
  }
};

export const getPlanningSpendingGoal = async (
  userId: string
): Promise<PlanningSpendingGoalConfig> => {
  const { data, error } = await supabase
    .from('goals')
    .select('id, target_amount, status, description')
    .eq('user_id', userId)
    .eq('icon', PLANNING_SPENDING_GOAL_ICON)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  throwIfSupabaseError(error, 'getPlanningSpendingGoal');

  if (!data) {
    return createPlanningSpendingGoal(true, 0, 'weekly', null, 'next_week', 'next_week');
  }

  return parsePlanningSpendingGoalNotes(
    data.description,
    Number(data.target_amount ?? 0),
    data.status !== 'paused'
  );
};

export const updatePlanningSpendingGoal = async (params: {
  userId: string;
  frequency: SpendingGoalFrequency;
  targetCategoryId: string | null;
  surplusStrategy?: SpendingGoalSurplusStrategy;
  deficitStrategy?: SpendingGoalDeficitStrategy;
  enabled?: boolean;
  amount?: number;
}): Promise<PlanningSpendingGoalConfig> => {
  const current = await getPlanningSpendingGoal(params.userId);
  const nextConfig = createPlanningSpendingGoal(
    params.enabled ?? current.enabled,
    params.amount ?? current.amount,
    params.frequency,
    params.targetCategoryId,
    params.surplusStrategy ?? current.surplusStrategy,
    params.deficitStrategy ?? current.deficitStrategy
  );
  const serializedNotes = serializePlanningSpendingGoalNotes(nextConfig);
  const timestamp = nowIso();

  const { data: existing, error: fetchError } = await supabase
    .from('goals')
    .select('id')
    .eq('user_id', params.userId)
    .eq('icon', PLANNING_SPENDING_GOAL_ICON)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  throwIfSupabaseError(fetchError, 'updatePlanningSpendingGoal.fetch');

  if (existing?.id) {
    const { error: updateError } = await supabase
      .from('goals')
      .update({
        target_amount: nextConfig.amount,
        status: nextConfig.enabled ? 'active' : 'paused',
        description: serializedNotes,
        updated_at: timestamp,
      })
      .eq('id', existing.id)
      .eq('user_id', params.userId);

    throwIfSupabaseError(updateError, 'updatePlanningSpendingGoal.update');
    return nextConfig;
  }

  const { error: insertError } = await supabase.from('goals').insert({
    id: generateUUID(),
    user_id: params.userId,
    name: PLANNING_SPENDING_GOAL_NAME,
    description: serializedNotes,
    target_amount: nextConfig.amount,
    current_amount: 0,
    icon: PLANNING_SPENDING_GOAL_ICON,
    color: '#5E35B1',
    status: nextConfig.enabled ? 'active' : 'paused',
    created_at: timestamp,
    updated_at: timestamp,
  });

  throwIfSupabaseError(insertError, 'updatePlanningSpendingGoal.insert');
  return nextConfig;
};


// -----------------------------------------------------------------------------
// Preferências de Conta Padrão e Cartão de Crédito Padrão
// -----------------------------------------------------------------------------

const DEFAULT_PAYMENT_PREFS_ICON = '__default_payment_prefs__';
const DEFAULT_PAYMENT_PREFS_NAME = '__MobFinance_Default_Payment_Prefs__';

export interface DefaultPaymentPreferences {
  defaultAccountId: string | null;
  defaultCreditCardId: string | null;
}

export const getDefaultPaymentPreferences = async (
  userId: string
): Promise<DefaultPaymentPreferences> => {
  const { data, error } = await supabase
    .from('goals')
    .select('description')
    .eq('user_id', userId)
    .eq('icon', DEFAULT_PAYMENT_PREFS_ICON)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  throwIfSupabaseError(error, 'getDefaultPaymentPreferences');
  if (!data?.description) {
    return { defaultAccountId: null, defaultCreditCardId: null };
  }

  try {
    const parsed = JSON.parse(data.description) as Partial<DefaultPaymentPreferences>;
    return {
      defaultAccountId:
        typeof parsed.defaultAccountId === 'string' && parsed.defaultAccountId.length > 0
          ? parsed.defaultAccountId
          : null,
      defaultCreditCardId:
        typeof parsed.defaultCreditCardId === 'string' && parsed.defaultCreditCardId.length > 0
          ? parsed.defaultCreditCardId
          : null,
    };
  } catch {
    return { defaultAccountId: null, defaultCreditCardId: null };
  }
};

const saveDefaultPaymentPreferences = async (
  userId: string,
  nextPrefs: DefaultPaymentPreferences
): Promise<DefaultPaymentPreferences> => {
  const serialized = JSON.stringify(nextPrefs);
  const timestamp = nowIso();

  const { data: existing, error: fetchError } = await supabase
    .from('goals')
    .select('id')
    .eq('user_id', userId)
    .eq('icon', DEFAULT_PAYMENT_PREFS_ICON)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  throwIfSupabaseError(fetchError, 'saveDefaultPaymentPreferences.fetch');

  if (existing?.id) {
    const { error: updateError } = await supabase
      .from('goals')
      .update({
        description: serialized,
        updated_at: timestamp,
      })
      .eq('id', existing.id)
      .eq('user_id', userId);

    throwIfSupabaseError(updateError, 'saveDefaultPaymentPreferences.update');
    return nextPrefs;
  }

  const { error: insertError } = await supabase.from('goals').insert({
    id: generateUUID(),
    user_id: userId,
    name: DEFAULT_PAYMENT_PREFS_NAME,
    description: serialized,
    target_amount: 0,
    current_amount: 0,
    icon: DEFAULT_PAYMENT_PREFS_ICON,
    color: '#5E35B1',
    status: 'paused',
    created_at: timestamp,
    updated_at: timestamp,
  });

  throwIfSupabaseError(insertError, 'saveDefaultPaymentPreferences.insert');
  return nextPrefs;
};

export const setDefaultAccountId = async (
  userId: string,
  accountId: string | null
): Promise<DefaultPaymentPreferences> => {
  const current = await getDefaultPaymentPreferences(userId);
  return saveDefaultPaymentPreferences(userId, {
    ...current,
    defaultAccountId: accountId,
  });
};

export const setDefaultCreditCardId = async (
  userId: string,
  creditCardId: string | null
): Promise<DefaultPaymentPreferences> => {
  const current = await getDefaultPaymentPreferences(userId);
  return saveDefaultPaymentPreferences(userId, {
    ...current,
    defaultCreditCardId: creditCardId,
  });
};

// -----------------------------------------------------------------------------
// Contas (accounts)
// -----------------------------------------------------------------------------

export const getAccountsByUser = async (
  userId: string
): Promise<Account[]> => {
  const { data, error } = await supabase
    .from('accounts')
    .select('*')
    .eq('user_id', userId)
    .eq('is_archived', false)
    .order('created_at', { ascending: true });

  throwIfSupabaseError(error, 'getAccountsByUser');
  return (data ?? []) as Account[];
};

export const getAllAccountsByUser = async (
  userId: string
): Promise<Account[]> => {
  const { data, error } = await supabase
    .from('accounts')
    .select('*')
    .eq('user_id', userId)
    .order('is_archived', { ascending: true })
    .order('created_at', { ascending: true });

  throwIfSupabaseError(error, 'getAllAccountsByUser');
  return (data ?? []) as Account[];
};

export const createAccount = async (input: {
  userId: string;
  name: string;
  type: AccountType;
  institution?: string | null;
  bankCode?: string | null;
  initialBalance: number;
  color: string;
  icon: string;
  includeInTotal?: boolean;
}): Promise<Account> => {
  const timestamp = nowIso();
  const payload = {
    id: generateUUID(),
    user_id: input.userId,
    name: input.name.trim(),
    type: input.type,
    institution: input.institution?.trim() || null,
    bank_code: input.bankCode || null,
    initial_balance: Number(input.initialBalance || 0),
    current_balance: Number(input.initialBalance || 0),
    color: input.color,
    icon: input.icon,
    include_in_total: input.includeInTotal ?? true,
    is_archived: false,
    created_at: timestamp,
    updated_at: timestamp,
  };

  const { data, error } = await supabase
    .from('accounts')
    .insert(payload)
    .select('*')
    .single();

  throwIfSupabaseError(error, 'createAccount');
  return data as Account;
};

export const updateAccount = async (input: {
  id: string;
  userId: string;
  name: string;
  type: AccountType;
  institution?: string | null;
  bankCode?: string | null;
  color: string;
  icon: string;
  includeInTotal: boolean;
}): Promise<void> => {
  const { error } = await supabase
    .from('accounts')
    .update({
      name: input.name.trim(),
      type: input.type,
      institution: input.institution?.trim() || null,
      bank_code: input.bankCode || null,
      color: input.color,
      icon: input.icon,
      include_in_total: input.includeInTotal,
      updated_at: nowIso(),
    })
    .eq('id', input.id)
    .eq('user_id', input.userId);

  throwIfSupabaseError(error, 'updateAccount');
};

const adjustSingleAccountBalance = async (
  _userId: string,
  accountId: string,
  delta: number
): Promise<void> => {
  if (!delta) return;

  // Atômico no servidor (public.adjust_account_balance): sem leitura-e-escrita no cliente.
  const { error } = await supabase.rpc('adjust_account_balance', {
    p_account_id: accountId,
    p_delta: Number(delta.toFixed(2)),
  });

  throwIfSupabaseError(error, 'adjustSingleAccountBalance');
};

export const adjustAccountBalance = async (input: {
  accountId: string;
  userId: string;
  newBalance: number;
  description?: string;
}): Promise<void> => {
  // Atômico no servidor: lê o saldo com FOR UPDATE, calcula a diferença,
  // insere a transação de ajuste e grava o novo saldo na mesma transação SQL.
  const { error } = await supabase.rpc('set_account_balance_atomic', {
    p_account_id: input.accountId,
    p_new_balance: Number(input.newBalance),
    p_description: input.description?.trim() || null,
    p_date: localIsoDate(),
  });

  throwIfSupabaseError(error, 'adjustAccountBalance');
};

export const toggleArchiveAccount = async (
  accountId: string,
  userId: string,
  isArchived: boolean
): Promise<void> => {
  const { error } = await supabase
    .from('accounts')
    .update({
      is_archived: isArchived,
      updated_at: nowIso(),
    })
    .eq('id', accountId)
    .eq('user_id', userId);

  throwIfSupabaseError(error, 'toggleArchiveAccount');
  const prefs = await getDefaultPaymentPreferences(userId);
  if (prefs.defaultAccountId === accountId) {
    await setDefaultAccountId(userId, null);
  }
};
export const DEFAULT_USER_CATEGORIES: ReadonlyArray<{
  name: string;
  type: 'income' | 'expense';
  color: string;
  icon: string;
}> = [
  // Despesas
  { name: 'Alimentação', type: 'expense', color: '#F97316', icon: 'Utensils' },
  { name: 'Supermercado', type: 'expense', color: '#EA580C', icon: 'ShoppingCart' },
  { name: 'Moradia', type: 'expense', color: '#3B82F6', icon: 'Home' },
  { name: 'Contas e Serviços', type: 'expense', color: '#EAB308', icon: 'Zap' },
  { name: 'Transporte', type: 'expense', color: '#0EA5E9', icon: 'Car' },
  { name: 'Saúde', type: 'expense', color: '#EF4444', icon: 'HeartPulse' },
  { name: 'Educação', type: 'expense', color: '#8B5CF6', icon: 'GraduationCap' },
  { name: 'Lazer', type: 'expense', color: '#EC4899', icon: 'Gamepad2' },
  { name: 'Compras', type: 'expense', color: '#14B8A6', icon: 'ShoppingBag' },
  { name: 'Assinaturas', type: 'expense', color: '#6366F1', icon: 'Smartphone' },
  { name: 'Outros', type: 'expense', color: '#64748B', icon: 'Tag' },
  // Receitas
  { name: 'Salário', type: 'income', color: '#10B981', icon: 'Briefcase' },
  { name: 'Freelance / Extra', type: 'income', color: '#059669', icon: 'Coins' },
  { name: 'Investimentos', type: 'income', color: '#0D9488', icon: 'TrendingUp' },
  { name: 'Presentes / Outros', type: 'income', color: '#22C55E', icon: 'Gift' },
];

const defaultCategoriesInFlight = new Map<string, Promise<void>>();

export const ensureDefaultCategories = async (userId: string): Promise<void> => {
  if (!userId) return;

  const existingPromise = defaultCategoriesInFlight.get(userId);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async () => {
    const existing = await getAllCategoriesByUser(userId);
    if (existing.length > 0) return;

    const timestamp = nowIso();
    const rows = DEFAULT_USER_CATEGORIES.map((item) => ({
      id: generateUUID(),
      user_id: userId,
      name: item.name,
      type: item.type,
      color: item.color,
      icon: item.icon,
      parent_id: null,
      is_archived: false,
      created_at: timestamp,
      updated_at: timestamp,
    }));

    const { error } = await supabase.from('categories').insert(rows);
    throwIfSupabaseError(error, 'ensureDefaultCategories');
  })().finally(() => {
    defaultCategoriesInFlight.delete(userId);
  });

  defaultCategoriesInFlight.set(userId, task);
  return task;
};

export const getMostUsedCategoryIdByMonth = async (
  userId: string,
  type: 'income' | 'expense',
  monthKey?: string
): Promise<string | null> => {
  const targetMonth = normalizeMonthKey(monthKey ?? localIsoDate().slice(0, 7));
  const { start, end } = buildMonthBounds(targetMonth);

  const [activeCategories, txRes, ccRes] = await Promise.all([
    getCategoriesByUser(userId, type),
    supabase
      .from('transactions')
      .select('category_id')
      .eq('user_id', userId)
      .eq('type', type)
      .not('category_id', 'is', null)
      .gte('transaction_date', start)
      .lte('transaction_date', end),
    type === 'expense'
      ? supabase
          .from('credit_card_transactions')
          .select('category_id')
          .eq('user_id', userId)
          .not('category_id', 'is', null)
          .gte('purchase_date', start)
          .lte('purchase_date', end)
      : Promise.resolve({ data: [], error: null }),
  ]);

  throwIfSupabaseError(txRes.error, 'getMostUsedCategoryIdByMonth.tx');
  throwIfSupabaseError(ccRes.error, 'getMostUsedCategoryIdByMonth.cc');

  if (activeCategories.length === 0) return null;

  const activeIds = new Set(activeCategories.map((cat) => cat.id));
  const counts = new Map<string, number>();

  for (const row of txRes.data ?? []) {
    const id = row.category_id;
    if (id && activeIds.has(id)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  for (const row of ccRes.data ?? []) {
    const id = row.category_id;
    if (id && activeIds.has(id)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  let bestId: string | null = null;
  let bestCount = 0;

  for (const [id, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestId = id;
    }
  }

  return bestId;
};


export const getMostUsedAccountIdByMonth = async (
  userId: string,
  type: TransactionType,
  monthKey?: string
): Promise<string | null> => {
  const targetMonth = normalizeMonthKey(monthKey ?? localIsoDate().slice(0, 7));
  const { start, end } = buildMonthBounds(targetMonth);

  const [activeAccounts, txRes] = await Promise.all([
    getAccountsByUser(userId),
    supabase
      .from('transactions')
      .select('account_id')
      .eq('user_id', userId)
      .eq('type', type)
      .gte('transaction_date', start)
      .lte('transaction_date', end),
  ]);

  throwIfSupabaseError(txRes.error, 'getMostUsedAccountIdByMonth');
  if (activeAccounts.length === 0) return null;

  const activeIds = new Set(activeAccounts.map((acc) => acc.id));
  const counts = new Map<string, number>();

  for (const row of txRes.data ?? []) {
    if (row.account_id && activeIds.has(row.account_id)) {
      counts.set(row.account_id, (counts.get(row.account_id) ?? 0) + 1);
    }
  }

  let bestId: string | null = null;
  let bestCount = 0;
  for (const [id, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestId = id;
    }
  }

  return bestId;
};

export const getMostUsedCreditCardIdByMonth = async (
  userId: string,
  monthKey?: string
): Promise<string | null> => {
  const targetMonth = normalizeMonthKey(monthKey ?? localIsoDate().slice(0, 7));
  const { start, end } = buildMonthBounds(targetMonth);

  const [activeCards, ccRes] = await Promise.all([
    getCreditCardsByUser(userId),
    supabase
      .from('credit_card_transactions')
      .select('credit_card_id')
      .eq('user_id', userId)
      .gte('purchase_date', start)
      .lte('purchase_date', end),
  ]);

  throwIfSupabaseError(ccRes.error, 'getMostUsedCreditCardIdByMonth');
  if (activeCards.length === 0) return null;

  const activeIds = new Set(activeCards.map((card) => card.id));
  const counts = new Map<string, number>();

  for (const row of ccRes.data ?? []) {
    if (row.credit_card_id && activeIds.has(row.credit_card_id)) {
      counts.set(row.credit_card_id, (counts.get(row.credit_card_id) ?? 0) + 1);
    }
  }

  let bestId: string | null = null;
  let bestCount = 0;
  for (const [id, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestId = id;
    }
  }

  return bestId;
};

export interface DescriptionSuggestionItem {
  description: string;
  count: number;
  lastDate: string;
}

export const getRecentDescriptionsByType = async (
  userId: string,
  mode: TransactionType | 'card_expense',
  limit: number = 300
): Promise<DescriptionSuggestionItem[]> => {
  if (mode === 'card_expense') {
    const { data, error } = await supabase
      .from('credit_card_transactions')
      .select('description, purchase_date')
      .eq('user_id', userId)
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit);

    throwIfSupabaseError(error, 'getRecentDescriptionsByType.card');

    const map = new Map<string, DescriptionSuggestionItem>();
    for (const row of data ?? []) {
      const clean = String(row.description ?? '').trim();
      if (!clean) continue;
      const normalizedKey = clean.toLocaleLowerCase('pt-BR');
      const existing = map.get(normalizedKey);
      if (existing) {
        existing.count += 1;
        if (row.purchase_date > existing.lastDate) {
          existing.lastDate = row.purchase_date;
          existing.description = clean;
        }
      } else {
        map.set(normalizedKey, {
          description: clean,
          count: 1,
          lastDate: row.purchase_date ?? '',
        });
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate)
    );
  }

  const { data, error } = await supabase
    .from('transactions')
    .select('description, transaction_date')
    .eq('user_id', userId)
    .eq('type', mode)
    .order('transaction_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);

  throwIfSupabaseError(error, 'getRecentDescriptionsByType.tx');

  const map = new Map<string, DescriptionSuggestionItem>();
  for (const row of data ?? []) {
    const clean = String(row.description ?? '').trim();
    if (!clean) continue;
    const normalizedKey = clean.toLocaleLowerCase('pt-BR');
    const existing = map.get(normalizedKey);
    if (existing) {
      existing.count += 1;
      if (row.transaction_date > existing.lastDate) {
        existing.lastDate = row.transaction_date;
        existing.description = clean;
      }
    } else {
      map.set(normalizedKey, {
        description: clean,
        count: 1,
        lastDate: row.transaction_date ?? '',
      });
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate)
  );
};

export const clearAccountRecords = async (
  accountId: string,
  userId: string
): Promise<void> => {
  const { data: acc, error: accError } = await supabase
    .from('accounts')
    .select('initial_balance')
    .eq('id', accountId)
    .eq('user_id', userId)
    .single();

  throwIfSupabaseError(accError, 'clearAccountRecords.fetchAccount');

  // Transferências pagas que envolvem esta conta: desfaz o efeito na conta parceira.
  const { data: transferRows, error: transferError } = await supabase
    .from('transactions')
    .select('account_id, destination_account_id, amount, is_paid')
    .eq('user_id', userId)
    .eq('type', 'transfer')
    .or(`account_id.eq.${accountId},destination_account_id.eq.${accountId}`);

  throwIfSupabaseError(transferError, 'clearAccountRecords.fetchTransfers');

  for (const transfer of transferRows ?? []) {
    if (!transfer.is_paid) continue;
    const amount = Number(transfer.amount ?? 0);
    if (transfer.account_id === accountId && transfer.destination_account_id) {
      await adjustSingleAccountBalance(userId, transfer.destination_account_id, -amount);
    } else if (transfer.destination_account_id === accountId) {
      await adjustSingleAccountBalance(userId, transfer.account_id, amount);
    }
  }

  const { error: delOutgoingError } = await supabase
    .from('transactions')
    .delete()
    .eq('user_id', userId)
    .eq('account_id', accountId);

  throwIfSupabaseError(delOutgoingError, 'clearAccountRecords.deleteOutgoing');

  const { error: delIncomingError } = await supabase
    .from('transactions')
    .delete()
    .eq('user_id', userId)
    .eq('destination_account_id', accountId);

  throwIfSupabaseError(delIncomingError, 'clearAccountRecords.deleteIncoming');

  const { error: resetBalanceError } = await supabase
    .from('accounts')
    .update({
      current_balance: Number(acc?.initial_balance ?? 0),
      updated_at: nowIso(),
    })
    .eq('id', accountId)
    .eq('user_id', userId);

  throwIfSupabaseError(resetBalanceError, 'clearAccountRecords.resetBalance');
};

export const deleteAccount = async (
  accountId: string,
  userId: string
): Promise<void> => {
  await clearAccountRecords(accountId, userId);

  const { error: unlinkCardsError } = await supabase
    .from('credit_cards')
    .update({ account_id: null, updated_at: nowIso() })
    .eq('user_id', userId)
    .eq('account_id', accountId);

  throwIfSupabaseError(unlinkCardsError, 'deleteAccount.unlinkCards');

  const { error: unlinkGoalsError } = await supabase
    .from('goals')
    .update({ account_id: null, updated_at: nowIso() })
    .eq('user_id', userId)
    .eq('account_id', accountId);

  throwIfSupabaseError(unlinkGoalsError, 'deleteAccount.unlinkGoals');

  const { error: delAccError } = await supabase
    .from('accounts')
    .delete()
    .eq('id', accountId)
    .eq('user_id', userId);

  throwIfSupabaseError(delAccError, 'deleteAccount.delete');
  const prefs = await getDefaultPaymentPreferences(userId);
  if (prefs.defaultAccountId === accountId) {
    await setDefaultAccountId(userId, null);
  }
};

// -----------------------------------------------------------------------------
// Categorias (categories) e Tags (tags)
// -----------------------------------------------------------------------------

export const getCategoriesByUser = async (
  userId: string,
  type?: 'income' | 'expense'
): Promise<Category[]> => {
  let query = supabase
    .from('categories')
    .select('*')
    .eq('user_id', userId)
    .eq('is_archived', false)
    .order('name', { ascending: true });

  if (type) {
    query = query.eq('type', type);
  }

  const { data, error } = await query;
  throwIfSupabaseError(error, 'getCategoriesByUser');
  return (data ?? []) as Category[];
};

export const getAllCategoriesByUser = async (
  userId: string
): Promise<Category[]> => {
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .eq('user_id', userId)
    .order('is_archived', { ascending: true })
    .order('name', { ascending: true });

  throwIfSupabaseError(error, 'getAllCategoriesByUser');
  return (data ?? []) as Category[];
};

export const createCategory = async (input: {
  userId: string;
  name: string;
  type: 'income' | 'expense';
  color: string;
  icon: string;
  parentId?: string | null;
}): Promise<Category> => {
  const timestamp = nowIso();
  const payload = {
    id: generateUUID(),
    user_id: input.userId,
    name: input.name.trim(),
    type: input.type,
    color: input.color,
    icon: input.icon,
    parent_id: input.parentId ?? null,
    is_archived: false,
    created_at: timestamp,
    updated_at: timestamp,
  };

  const { data, error } = await supabase
    .from('categories')
    .insert(payload)
    .select('*')
    .single();

  throwIfSupabaseError(error, 'createCategory');
  return data as Category;
};

export const updateCategory = async (input: {
  id: string;
  userId: string;
  name: string;
  color: string;
  icon: string;
  parentId?: string | null;
}): Promise<void> => {
  const { error } = await supabase
    .from('categories')
    .update({
      name: input.name.trim(),
      color: input.color,
      icon: input.icon,
      parent_id: input.parentId ?? null,
      updated_at: nowIso(),
    })
    .eq('id', input.id)
    .eq('user_id', input.userId);

  throwIfSupabaseError(error, 'updateCategory');
};

export const toggleArchiveCategory = async (
  categoryId: string,
  userId: string,
  isArchived: boolean
): Promise<void> => {
  const { error } = await supabase
    .from('categories')
    .update({
      is_archived: isArchived,
      updated_at: nowIso(),
    })
    .eq('id', categoryId)
    .eq('user_id', userId);

  throwIfSupabaseError(error, 'toggleArchiveCategory');
};

// -----------------------------------------------------------------------------
// Transações (transactions)
// -----------------------------------------------------------------------------

export interface EnrichedTransaction extends Transaction {
  category_name?: string | null;
  category_color?: string | null;
  category_icon?: string | null;
  account_name?: string | null;
  account_color?: string | null;
  destination_account_name?: string | null;
}

export const getTransactionDetails = async (
  transactionId: string,
  userId: string
): Promise<EnrichedTransaction | null> => {
  const { data: tx, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('id', transactionId)
    .eq('user_id', userId)
    .maybeSingle();

  throwIfSupabaseError(error, 'getTransactionDetails');
  if (!tx) return null;

  const [accounts, categories] = await Promise.all([
    getAllAccountsByUser(userId),
    getAllCategoriesByUser(userId),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const acc = accMap.get(tx.account_id);
  const dest = tx.destination_account_id
    ? accMap.get(tx.destination_account_id)
    : undefined;
  const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;

  const rawTx = tx as Transaction & { date?: string };

  return {
    ...rawTx,
    transaction_date: rawTx.transaction_date ?? rawTx.date ?? localIsoDate(),
    account_name: acc?.name ?? null,
    account_color: acc?.color ?? null,
    destination_account_name: dest?.name ?? null,
    category_name: cat?.name ?? null,
    category_color: cat?.color ?? null,
    category_icon: cat?.icon ?? null,
  };
};

export const createTransaction = async (input: {
  userId: string;
  accountId: string;
  destinationAccountId?: string | null;
  categoryId?: string | null;
  type: TransactionType;
  amount: number;
  description: string;
  notes?: string | null;
  transactionDate: string;
  isPaid: boolean;
  isFixed?: boolean;
  recurrenceType?: RecurrenceType;
  recurrenceCount?: number;
}): Promise<Transaction[]> => {
  const timestamp = nowIso();
  const recurrenceType: RecurrenceType = input.recurrenceType ?? 'none';
  const totalOccurrences =
    recurrenceType !== 'none'
      ? Math.max(1, Math.min(60, input.recurrenceCount ?? 12))
      : 1;
  const groupId = totalOccurrences > 1 ? generateUUID() : null;

  const rows: Transaction[] = [];

  for (let i = 0; i < totalOccurrences; i++) {
    const occurrenceDate =
      i === 0
        ? input.transactionDate
        : addRecurrenceStep(
            input.transactionDate,
            recurrenceType as Exclude<RecurrenceType, 'none'>,
            i
          );

    const isPaidOccurrence = i === 0 ? input.isPaid : false;

    rows.push({
      id: generateUUID(),
      user_id: input.userId,
      account_id: input.accountId,
      destination_account_id:
        input.type === 'transfer' ? (input.destinationAccountId ?? null) : null,
      category_id: input.type === 'transfer' ? null : (input.categoryId ?? null),
      type: input.type,
      amount: Number(input.amount),
      description: input.description.trim(),
      notes: input.notes?.trim() || null,
      transaction_date: occurrenceDate,
      is_paid: isPaidOccurrence,
      is_fixed: Boolean(input.isFixed),
      recurrence_type: recurrenceType,
      installment_group_id: groupId,
      installment_number: totalOccurrences > 1 ? i + 1 : null,
      installment_total: totalOccurrences > 1 ? totalOccurrences : null,
      created_at: timestamp,
      updated_at: timestamp,
    });
  }

  // Insere todas as ocorrências e ajusta os saldos (origem/destino) numa única transação SQL.
  const payload = rows.map(({ user_id: _ignoredUserId, ...rest }) => ({
    ...rest,
    date: rest.transaction_date,
  }));
  const { error } = await supabase.rpc('create_transactions_atomic', {
    p_rows: payload,
  });
  throwIfSupabaseError(error, 'createTransaction');

  return rows;
};

export const updateTransaction = async (input: {
  id: string;
  userId: string;
  accountId: string;
  destinationAccountId?: string | null;
  categoryId?: string | null;
  type: TransactionType;
  amount: number;
  description: string;
  notes?: string | null;
  transactionDate: string;
  isPaid: boolean;
  isFixed?: boolean;
}): Promise<void> => {
  const { error } = await supabase.rpc('update_transaction_atomic', {
    p_id: input.id,
    p_account_id: input.accountId,
    p_destination_account_id:
      input.type === 'transfer' ? (input.destinationAccountId ?? null) : null,
    p_category_id: input.type === 'transfer' ? null : (input.categoryId ?? null),
    p_type: input.type,
    p_amount: Number(input.amount),
    p_description: input.description.trim(),
    p_notes: input.notes?.trim() || null,
    p_transaction_date: input.transactionDate,
    p_is_paid: input.isPaid,
    p_is_fixed: Boolean(input.isFixed),
  });

  throwIfSupabaseError(error, 'updateTransaction');
};

export const deleteTransaction = async (
  transactionId: string,
  userId: string
): Promise<void> => {
  const { error } = await supabase.rpc('delete_transaction_atomic', {
    p_id: transactionId,
  });

  throwIfSupabaseError(error, 'deleteTransaction');
};

export const toggleTransactionPaid = async (
  transactionId: string,
  userId: string,
  isPaid: boolean
): Promise<void> => {
  const { error } = await supabase.rpc('toggle_transaction_paid_atomic', {
    p_id: transactionId,
    p_is_paid: isPaid,
  });

  throwIfSupabaseError(error, 'toggleTransactionPaid');
};

export const getTransactionsByMonth = async (
  userId: string,
  monthKey: string
): Promise<EnrichedTransaction[]> => {
  const { start, end } = buildMonthBounds(monthKey);

  const [txRes, accounts, categories] = await Promise.all([
    supabase
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .gte('transaction_date', start)
      .lte('transaction_date', end)
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false }),
    getAllAccountsByUser(userId),
    getAllCategoriesByUser(userId),
  ]);

  throwIfSupabaseError(txRes.error, 'getTransactionsByMonth');

  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const catMap = new Map(categories.map((c) => [c.id, c]));

  return ((txRes.data ?? []) as Array<Transaction & { date?: string }>).map((tx) => {
    const acc = accMap.get(tx.account_id);
    const dest = tx.destination_account_id
      ? accMap.get(tx.destination_account_id)
      : undefined;
    const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;

    return {
      ...tx,
      transaction_date: tx.transaction_date ?? tx.date ?? localIsoDate(),
      account_name: acc?.name ?? null,
      account_color: acc?.color ?? null,
      destination_account_name: dest?.name ?? null,
      category_name: cat?.name ?? null,
      category_color: cat?.color ?? null,
      category_icon: cat?.icon ?? null,
    };
  });
};

export const getAccountTransactionCounts = async (
  _userId?: string
): Promise<Record<string, number>> => {
  // Contagem agregada no servidor (sem o limite de 1.000 linhas do PostgREST).
  const { data, error } = await supabase.rpc('get_account_transaction_counts');

  throwIfSupabaseError(error, 'getAccountTransactionCounts');

  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as Array<{ account_id: string; total: number | string }>) {
    counts[row.account_id] = Number(row.total ?? 0);
  }
  return counts;
};

// -----------------------------------------------------------------------------
// Agregações e Relatórios
// -----------------------------------------------------------------------------

export interface MonthlyTotals {
  income: number;
  expense: number;
  pendingIncome: number;
  pendingExpense: number;
  balance: number;
}

export const getMonthlyTotals = async (
  userId: string,
  monthKey: string
): Promise<MonthlyTotals> => {
  const { start, end } = buildMonthBounds(monthKey);

  const { data, error } = await supabase
    .from('transactions')
    .select('type, amount, is_paid')
    .eq('user_id', userId)
    .gte('transaction_date', start)
    .lte('transaction_date', end);

  throwIfSupabaseError(error, 'getMonthlyTotals');

  let income = 0;
  let expense = 0;
  let pendingIncome = 0;
  let pendingExpense = 0;

  for (const row of data ?? []) {
    const amt = Number(row.amount ?? 0);
    if (row.type === 'income') {
      if (row.is_paid) income += amt;
      else pendingIncome += amt;
    } else if (row.type === 'expense') {
      if (row.is_paid) expense += amt;
      else pendingExpense += amt;
    }
  }

  return {
    income,
    expense,
    pendingIncome,
    pendingExpense,
    balance: income - expense,
  };
};

export interface CategoryBreakdownItem {
  category_id: string | null;
  category_name: string;
  category_color: string;
  category_icon: string;
  total: number;
  percentage: number;
}

export const getCategoryBreakdownByMonth = async (
  userId: string,
  monthKey: string,
  type: 'income' | 'expense' = 'expense',
  ccMode?: PlanningCreditCardMode
): Promise<CategoryBreakdownItem[]> => {
  const { start, end } = buildMonthBounds(monthKey);
  const referenceMonth = toReferenceMonth(monthKey);

  // Mesmo critério de getMonthlyBudgetsWithProgress: o modo vem do perfil quando não informado.
  let mode: PlanningCreditCardMode = ccMode ?? 'invoice_date';
  if (!ccMode && type === 'expense') {
    const profile = await getProfile(userId);
    mode = profile?.planning_cc_mode === 'purchase_date' ? 'purchase_date' : 'invoice_date';
  }

  const [txRes, ccTxRes, categories] = await Promise.all([
    supabase
      .from('transactions')
      .select('category_id, amount')
      .eq('user_id', userId)
      .eq('type', type)
      .gte('transaction_date', start)
      .lte('transaction_date', end),
    type === 'expense'
      ? mode === 'purchase_date'
        ? supabase
            .from('credit_card_transactions')
            .select('category_id, amount')
            .eq('user_id', userId)
            .gte('purchase_date', start)
            .lte('purchase_date', end)
        : supabase
            .from('credit_card_transactions')
            .select('category_id, amount, credit_card_invoices!inner(reference_month)')
            .eq('user_id', userId)
            .eq('credit_card_invoices.reference_month', referenceMonth)
      : Promise.resolve({ data: [], error: null }),
    getAllCategoriesByUser(userId),
  ]);

  throwIfSupabaseError(txRes.error, 'getCategoryBreakdownByMonth.tx');
  throwIfSupabaseError(ccTxRes.error, 'getCategoryBreakdownByMonth.ccTx');

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const totalsMap = new Map<string, number>();

  for (const row of txRes.data ?? []) {
    const key = row.category_id ?? '__uncategorized__';
    totalsMap.set(key, (totalsMap.get(key) ?? 0) + Number(row.amount ?? 0));
  }

  if (type === 'expense') {
    for (const row of ccTxRes.data ?? []) {
      const key = row.category_id ?? '__uncategorized__';
      totalsMap.set(key, (totalsMap.get(key) ?? 0) + Number(row.amount ?? 0));
    }
  }

  const grandTotal = Array.from(totalsMap.values()).reduce(
    (sum, val) => sum + val,
    0
  );

  return Array.from(totalsMap.entries())
    .map(([key, total]) => {
      const cat = key === '__uncategorized__' ? undefined : catMap.get(key);
      return {
        category_id: cat?.id ?? null,
        category_name: cat?.name ?? 'Sem categoria',
        category_color: cat?.color ?? '#94A3B8',
        category_icon: cat?.icon ?? 'tag',
        total,
        percentage: grandTotal > 0 ? (total / grandTotal) * 100 : 0,
      };
    })
    .sort((a, b) => b.total - a.total);
};

export interface AccountBreakdownItem {
  account_id: string;
  account_name: string;
  account_color: string;
  income: number;
  expense: number;
  net: number;
}

export const getAccountBreakdownByMonth = async (
  userId: string,
  monthKey: string
): Promise<AccountBreakdownItem[]> => {
  const { start, end } = buildMonthBounds(monthKey);

  const [txRes, accounts] = await Promise.all([
    supabase
      .from('transactions')
      .select('account_id, type, amount')
      .eq('user_id', userId)
      .gte('transaction_date', start)
      .lte('transaction_date', end),
    getAllAccountsByUser(userId),
  ]);

  throwIfSupabaseError(txRes.error, 'getAccountBreakdownByMonth');

  const map = new Map<string, AccountBreakdownItem>();
  for (const acc of accounts) {
    map.set(acc.id, {
      account_id: acc.id,
      account_name: acc.name,
      account_color: acc.color,
      income: 0,
      expense: 0,
      net: 0,
    });
  }

  for (const row of txRes.data ?? []) {
    const item = map.get(row.account_id);
    if (!item) continue;
    const amt = Number(row.amount ?? 0);
    if (row.type === 'income') {
      item.income += amt;
      item.net += amt;
    } else if (row.type === 'expense') {
      item.expense += amt;
      item.net -= amt;
    }
  }

  return Array.from(map.values()).filter(
    (item) => item.income > 0 || item.expense > 0
  );
};

export interface MonthlyCashflowPoint {
  monthKey: string;
  income: number;
  expense: number;
  balance: number;
}

export const getMonthlyCashflowHistory = async (
  userId: string,
  monthsCount: number = 6,
  anchorMonthKey?: string
): Promise<MonthlyCashflowPoint[]> => {
  const baseDate = anchorMonthKey
    ? new Date(
        Number(anchorMonthKey.split('-')[0]),
        Number(anchorMonthKey.split('-')[1]) - 1,
        1
      )
    : new Date();

  const monthKeys: string[] = [];
  for (let i = monthsCount - 1; i >= 0; i--) {
    const dt = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
    monthKeys.push(
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
    );
  }

  const start = `${monthKeys[0]}-01`;
  const end = buildMonthBounds(monthKeys[monthKeys.length - 1]).end;

  const rows = await fetchAllPaginated<{
    transaction_date: string;
    type: TransactionType;
    amount: number;
    is_paid: boolean;
  }>(
    (from, to) =>
      supabase
        .from('transactions')
        .select('transaction_date, type, amount, is_paid')
        .eq('user_id', userId)
        .gte('transaction_date', start)
        .lte('transaction_date', end)
        .order('transaction_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    'getMonthlyCashflowHistory'
  );

  const grouped = new Map<string, { income: number; expense: number }>();
  for (const mk of monthKeys) {
    grouped.set(mk, { income: 0, expense: 0 });
  }

  for (const row of rows) {
    if (!row.is_paid) continue;
    const mk = String(row.transaction_date).slice(0, 7);
    const entry = grouped.get(mk);
    if (!entry) continue;
    const amt = Number(row.amount ?? 0);
    if (row.type === 'income') entry.income += amt;
    else if (row.type === 'expense') entry.expense += amt;
  }

  return monthKeys.map((mk) => {
    const entry = grouped.get(mk) ?? { income: 0, expense: 0 };
    return {
      monthKey: mk,
      income: entry.income,
      expense: entry.expense,
      balance: entry.income - entry.expense,
    };
  });
};

// -----------------------------------------------------------------------------
// Cartões de Crédito (credit_cards)
// -----------------------------------------------------------------------------

export const getCreditCardsByUser = async (
  userId: string
): Promise<CreditCard[]> => {
  const { data, error } = await supabase
    .from('credit_cards')
    .select('*')
    .eq('user_id', userId)
    .eq('is_archived', false)
    .order('created_at', { ascending: true });

  throwIfSupabaseError(error, 'getCreditCardsByUser');
  return (data ?? []) as CreditCard[];
};

export const getAllCreditCardsByUser = async (
  userId: string
): Promise<CreditCard[]> => {
  const { data, error } = await supabase
    .from('credit_cards')
    .select('*')
    .eq('user_id', userId)
    .order('is_archived', { ascending: true })
    .order('created_at', { ascending: true });

  throwIfSupabaseError(error, 'getAllCreditCardsByUser');
  return (data ?? []) as CreditCard[];
};

export const getCreditCardsLinkedToAccount = async (
  accountId: string,
  userId: string
): Promise<CreditCard[]> => {
  const { data, error } = await supabase
    .from('credit_cards')
    .select('*')
    .eq('user_id', userId)
    .eq('account_id', accountId)
    .order('created_at', { ascending: true });

  throwIfSupabaseError(error, 'getCreditCardsLinkedToAccount');
  return (data ?? []) as CreditCard[];
};

export const createCreditCard = async (input: {
  userId: string;
  accountId?: string | null;
  name: string;
  brand: string;
  lastFourDigits?: string | null;
  creditLimit: number;
  closingDay: number;
  dueDay: number;
  color: string;
}): Promise<CreditCard> => {
  const timestamp = nowIso();
  const payload = {
    id: generateUUID(),
    user_id: input.userId,
    account_id: input.accountId ?? null,
    name: input.name.trim(),
    brand: input.brand.trim() || 'Outro',
    last_four_digits: input.lastFourDigits?.trim() || null,
    credit_limit: Number(input.creditLimit || 0),
    closing_day: Math.max(1, Math.min(31, Number(input.closingDay))),
    due_day: Math.max(1, Math.min(31, Number(input.dueDay))),
    color: input.color,
    is_archived: false,
    created_at: timestamp,
    updated_at: timestamp,
  };

  const { data, error } = await supabase
    .from('credit_cards')
    .insert(payload)
    .select('*')
    .single();

  throwIfSupabaseError(error, 'createCreditCard');
  return data as CreditCard;
};

export const updateCreditCard = async (input: {
  id: string;
  userId: string;
  accountId?: string | null;
  name: string;
  brand: string;
  lastFourDigits?: string | null;
  creditLimit: number;
  closingDay: number;
  dueDay: number;
  color: string;
}): Promise<void> => {
  const { error } = await supabase
    .from('credit_cards')
    .update({
      account_id: input.accountId ?? null,
      name: input.name.trim(),
      brand: input.brand.trim() || 'Outro',
      last_four_digits: input.lastFourDigits?.trim() || null,
      credit_limit: Number(input.creditLimit || 0),
      closing_day: Math.max(1, Math.min(31, Number(input.closingDay))),
      due_day: Math.max(1, Math.min(31, Number(input.dueDay))),
      color: input.color,
      updated_at: nowIso(),
    })
    .eq('id', input.id)
    .eq('user_id', input.userId);

  throwIfSupabaseError(error, 'updateCreditCard');
};

export const toggleArchiveCreditCard = async (
  cardId: string,
  userId: string,
  isArchived: boolean
): Promise<void> => {
  const { error } = await supabase
    .from('credit_cards')
    .update({
      is_archived: isArchived,
      updated_at: nowIso(),
    })
    .eq('id', cardId)
    .eq('user_id', userId);

  throwIfSupabaseError(error, 'toggleArchiveCreditCard');
  const prefs = await getDefaultPaymentPreferences(userId);
  if (prefs.defaultCreditCardId === cardId) {
    await setDefaultCreditCardId(userId, null);
  }
};

export const deleteCreditCard = async (
  cardId: string,
  userId: string
): Promise<void> => {
  const { error: txErr } = await supabase
    .from('credit_card_transactions')
    .delete()
    .eq('user_id', userId)
    .eq('credit_card_id', cardId);
  throwIfSupabaseError(txErr, 'deleteCreditCard.deleteTransactions');

  const { error: invErr } = await supabase
    .from('credit_card_invoices')
    .delete()
    .eq('user_id', userId)
    .eq('credit_card_id', cardId);
  throwIfSupabaseError(invErr, 'deleteCreditCard.deleteInvoices');

  const { error: cardErr } = await supabase
    .from('credit_cards')
    .delete()
    .eq('id', cardId)
    .eq('user_id', userId);
  throwIfSupabaseError(cardErr, 'deleteCreditCard.deleteCard');
  const prefs = await getDefaultPaymentPreferences(userId);
  if (prefs.defaultCreditCardId === cardId) {
    await setDefaultCreditCardId(userId, null);
  }
};

// -----------------------------------------------------------------------------
// Faturas e Lançamentos de Cartão
// -----------------------------------------------------------------------------

export const resolveInvoiceMonthForPurchase = (
  purchaseDate: string,
  closingDay: number
): string => {
  const [y, m, d] = purchaseDate.split('-').map(Number);
  const baseMonthKey = `${y}-${String(m).padStart(2, '0')}`;
  if (d >= closingDay) {
    return toReferenceMonth(addMonthsToMonthKey(baseMonthKey, 1));
  }
  return toReferenceMonth(baseMonthKey);
};

const computeInvoiceDates = (
  referenceMonth: string,
  closingDay: number,
  dueDay: number
): { closingDate: string; dueDate: string } => {
  const refKey = normalizeMonthKey(referenceMonth);
  const [y, m] = refKey.split('-').map(Number);
  const closingDate = clampDayInMonth(y, m, closingDay);

  if (dueDay < closingDay) {
    const nextMonthKey = addMonthsToMonthKey(refKey, 1);
    const [ny, nm] = nextMonthKey.split('-').map(Number);
    return {
      closingDate,
      dueDate: clampDayInMonth(ny, nm, dueDay),
    };
  }

  return {
    closingDate,
    dueDate: clampDayInMonth(y, m, dueDay),
  };
};

export const getOrCreateCreditCardInvoice = async (
  userId: string,
  creditCardId: string,
  referenceMonthOrKey: string
): Promise<CreditCardInvoice> => {
  const referenceMonth = toReferenceMonth(referenceMonthOrKey);

  const { data: existing, error: fetchError } = await supabase
    .from('credit_card_invoices')
    .select('*')
    .eq('user_id', userId)
    .eq('credit_card_id', creditCardId)
    .eq('reference_month', referenceMonth)
    .maybeSingle();

  throwIfSupabaseError(fetchError, 'getOrCreateCreditCardInvoice.fetch');
  if (existing) return existing as CreditCardInvoice;

  const { data: card, error: cardError } = await supabase
    .from('credit_cards')
    .select('closing_day, due_day')
    .eq('id', creditCardId)
    .eq('user_id', userId)
    .single();

  throwIfSupabaseError(cardError, 'getOrCreateCreditCardInvoice.card');
  if (!card) throw new Error('[getOrCreateCreditCardInvoice] Cartão não encontrado.');

  const { closingDate, dueDate } = computeInvoiceDates(
    referenceMonth,
    Number(card.closing_day),
    Number(card.due_day)
  );
  const timestamp = nowIso();

  const { data: created, error: insertError } = await supabase
    .from('credit_card_invoices')
    .insert({
      id: generateUUID(),
      user_id: userId,
      credit_card_id: creditCardId,
      reference_month: referenceMonth,
      closing_date: closingDate,
      due_date: dueDate,
      total_amount: 0,
      paid_amount: 0,
      status: 'open',
      paid_at: null,
      created_at: timestamp,
      updated_at: timestamp,
    })
    .select('*')
    .single();

  if (insertError?.code === '23505') {
    // Corrida: outra chamada criou a mesma fatura (UNIQUE credit_card_id + reference_month).
    const { data: again, error: refetchError } = await supabase
      .from('credit_card_invoices')
      .select('*')
      .eq('user_id', userId)
      .eq('credit_card_id', creditCardId)
      .eq('reference_month', referenceMonth)
      .single();

    throwIfSupabaseError(refetchError, 'getOrCreateCreditCardInvoice.refetch');
    return again as CreditCardInvoice;
  }

  throwIfSupabaseError(insertError, 'getOrCreateCreditCardInvoice.insert');
  return created as CreditCardInvoice;
};

const recalculateInvoiceTotal = async (
  userId: string,
  invoiceId: string
): Promise<void> => {
  const [items, { data: inv, error: invErr }] = await Promise.all([
    fetchAllPaginated<{ amount: number }>(
      (from, to) =>
        supabase
          .from('credit_card_transactions')
          .select('amount')
          .eq('user_id', userId)
          .eq('invoice_id', invoiceId)
          .order('id', { ascending: true })
          .range(from, to),
      'recalculateInvoiceTotal.items'
    ),
    supabase
      .from('credit_card_invoices')
      .select('paid_amount, status')
      .eq('id', invoiceId)
      .eq('user_id', userId)
      .single(),
  ]);

  throwIfSupabaseError(invErr, 'recalculateInvoiceTotal.inv');

  const totalAmount = items.reduce(
    (sum, item) => sum + Number(item.amount ?? 0),
    0
  );
  const paidAmount = Number(inv?.paid_amount ?? 0);

  let nextStatus: InvoiceStatus = (inv?.status as InvoiceStatus) ?? 'open';
  if (totalAmount > 0 && paidAmount >= totalAmount) {
    nextStatus = 'paid';
  } else if (nextStatus === 'paid' && paidAmount < totalAmount) {
    nextStatus = 'open';
  }

  const { error: updateErr } = await supabase
    .from('credit_card_invoices')
    .update({
      total_amount: Number(totalAmount.toFixed(2)),
      status: nextStatus,
      updated_at: nowIso(),
    })
    .eq('id', invoiceId)
    .eq('user_id', userId);

  throwIfSupabaseError(updateErr, 'recalculateInvoiceTotal.update');
};

export interface EnrichedCreditCardTransaction extends CreditCardTransaction {
  category_name?: string | null;
  category_color?: string | null;
  category_icon?: string | null;
  card_name?: string | null;
  card_color?: string | null;
  invoice_reference_month?: string | null;
}

export interface CreditCardInvoiceWithItems {
  invoice: CreditCardInvoice;
  items: EnrichedCreditCardTransaction[];
}

export const getCreditCardInvoicesAndItems = async (
  userId: string,
  creditCardId: string
): Promise<CreditCardInvoiceWithItems[]> => {
  const [invoices, cardTransactions, categories] = await Promise.all([
    fetchAllPaginated<CreditCardInvoice>(
      (from, to) =>
        supabase
          .from('credit_card_invoices')
          .select('*')
          .eq('user_id', userId)
          .eq('credit_card_id', creditCardId)
          .order('reference_month', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to),
      'getCreditCardInvoicesAndItems.invoices'
    ),
    fetchAllPaginated<CreditCardTransaction>(
      (from, to) =>
        supabase
          .from('credit_card_transactions')
          .select('*')
          .eq('user_id', userId)
          .eq('credit_card_id', creditCardId)
          .order('purchase_date', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to),
      'getCreditCardInvoicesAndItems.tx'
    ),
    getAllCategoriesByUser(userId),
  ]);

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const itemsByInvoice = new Map<string, EnrichedCreditCardTransaction[]>();

  for (const raw of cardTransactions) {
    const cat = raw.category_id ? catMap.get(raw.category_id) : undefined;
    const enriched: EnrichedCreditCardTransaction = {
      ...raw,
      category_name: cat?.name ?? null,
      category_color: cat?.color ?? null,
      category_icon: cat?.icon ?? null,
    };
    const list = itemsByInvoice.get(raw.invoice_id) ?? [];
    list.push(enriched);
    itemsByInvoice.set(raw.invoice_id, list);
  }

  return invoices.map((invoice) => ({
    invoice,
    items: itemsByInvoice.get(invoice.id) ?? [],
  }));
};

export const getCreditCardTransactionsByMonth = async (
  userId: string,
  monthKey: string
): Promise<EnrichedCreditCardTransaction[]> => {
  const { start, end } = buildMonthBounds(monthKey);

  const [txRes, cards, categories] = await Promise.all([
    supabase
      .from('credit_card_transactions')
      .select('*')
      .eq('user_id', userId)
      .gte('purchase_date', start)
      .lte('purchase_date', end)
      .order('purchase_date', { ascending: false }),
    getAllCreditCardsByUser(userId),
    getAllCategoriesByUser(userId),
  ]);

  throwIfSupabaseError(txRes.error, 'getCreditCardTransactionsByMonth');

  // Busca apenas as faturas referenciadas pelos lançamentos do mês (não o histórico inteiro).
  const invoiceIds = Array.from(
    new Set(
      ((txRes.data ?? []) as CreditCardTransaction[])
        .map((tx) => tx.invoice_id)
        .filter((id): id is string => Boolean(id))
    )
  );
  let invoiceRows: Array<{ id: string; reference_month: string }> = [];
  if (invoiceIds.length > 0) {
    const { data: invData, error: invError } = await supabase
      .from('credit_card_invoices')
      .select('id, reference_month')
      .eq('user_id', userId)
      .in('id', invoiceIds);
    throwIfSupabaseError(invError, 'getCreditCardTransactionsByMonth.inv');
    invoiceRows = (invData ?? []) as Array<{ id: string; reference_month: string }>;
  }

  const cardMap = new Map(cards.map((c) => [c.id, c]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const invMap = new Map<string, string>(
    invoiceRows.map((inv) => [inv.id, inv.reference_month] as [string, string])
  );

  return ((txRes.data ?? []) as CreditCardTransaction[]).map((tx) => {
    const card = cardMap.get(tx.credit_card_id);
    const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
    return {
      ...tx,
      card_name: card?.name ?? null,
      card_color: card?.color ?? null,
      category_name: cat?.name ?? null,
      category_color: cat?.color ?? null,
      category_icon: cat?.icon ?? null,
      invoice_reference_month: invMap.get(tx.invoice_id) ?? null,
    };
  });
};

export const findCreditCardTransactionForTransaction = async (
  userId: string,
  creditCardTransactionId: string
): Promise<EnrichedCreditCardTransaction | null> => {
  const { data: tx, error } = await supabase
    .from('credit_card_transactions')
    .select('*')
    .eq('id', creditCardTransactionId)
    .eq('user_id', userId)
    .maybeSingle();

  throwIfSupabaseError(error, 'findCreditCardTransactionForTransaction');
  if (!tx) return null;

  const [cards, categories, invRes] = await Promise.all([
    getAllCreditCardsByUser(userId),
    getAllCategoriesByUser(userId),
    supabase
      .from('credit_card_invoices')
      .select('reference_month')
      .eq('id', tx.invoice_id)
      .maybeSingle(),
  ]);

  const card = cards.find((c) => c.id === tx.credit_card_id);
  const cat = categories.find((c) => c.id === tx.category_id);

  return {
    ...(tx as CreditCardTransaction),
    card_name: card?.name ?? null,
    card_color: card?.color ?? null,
    category_name: cat?.name ?? null,
    category_color: cat?.color ?? null,
    category_icon: cat?.icon ?? null,
    invoice_reference_month: invRes.data?.reference_month ?? null,
  };
};

export interface CreditCardHomeSummaryItem {
  card: CreditCard;
  currentInvoice: CreditCardInvoice | null;
  currentInvoiceAmount: number;
  usedLimit: number;
  availableLimit: number;
}

export const getCreditCardHomeSummaryByUser = async (
  userId: string,
  monthKey?: string
): Promise<CreditCardHomeSummaryItem[]> => {
  const targetRefMonth = toReferenceMonth(
    monthKey ?? localIsoDate().slice(0, 7)
  );

  const [cards, invRes] = await Promise.all([
    getCreditCardsByUser(userId),
    // Limite usado = faturas não pagas; fatura atual = a do mês alvo. Não carrega o histórico pago.
    supabase
      .from('credit_card_invoices')
      .select('*')
      .eq('user_id', userId)
      .or(`status.neq.paid,reference_month.eq.${targetRefMonth}`),
  ]);

  throwIfSupabaseError(invRes.error, 'getCreditCardHomeSummaryByUser');
  const invoices = (invRes.data ?? []) as CreditCardInvoice[];

  return cards.map((card) => {
    const cardInvoices = invoices.filter(
      (inv) => inv.credit_card_id === card.id
    );
    const currentInvoice =
      cardInvoices.find((inv) => inv.reference_month === targetRefMonth) ??
      null;

    const currentInvoiceAmount = currentInvoice
      ? Math.max(
          0,
          Number(currentInvoice.total_amount ?? 0) -
            Number(currentInvoice.paid_amount ?? 0)
        )
      : 0;

    const usedLimit = cardInvoices
      .filter((inv) => inv.status !== 'paid')
      .reduce(
        (sum, inv) =>
          sum +
          Math.max(
            0,
            Number(inv.total_amount ?? 0) - Number(inv.paid_amount ?? 0)
          ),
        0
      );

    const availableLimit = Math.max(
      0,
      Number(card.credit_limit ?? 0) - usedLimit
    );

    return {
      card,
      currentInvoice,
      currentInvoiceAmount,
      usedLimit,
      availableLimit,
    };
  });
};

export const createCardExpense = async (input: {
  userId: string;
  creditCardId: string;
  categoryId?: string | null;
  amount: number;
  description: string;
  notes?: string | null;
  purchaseDate: string;
  installments?: number;
  isFixed?: boolean;
  fixedMonthsCount?: number;
  firstInvoiceMonth?: string;
}): Promise<CreditCardTransaction[]> => {
  const { data: card, error: cardError } = await supabase
    .from('credit_cards')
    .select('*')
    .eq('id', input.creditCardId)
    .eq('user_id', input.userId)
    .single();

  throwIfSupabaseError(cardError, 'createCardExpense.fetchCard');

  const isFixed = Boolean(input.isFixed);
  const totalOccurrences = isFixed
    ? Math.max(1, Math.min(36, input.fixedMonthsCount ?? 12))
    : Math.max(1, Math.min(48, input.installments ?? 1));

  const baseReferenceMonth = input.firstInvoiceMonth
    ? toReferenceMonth(input.firstInvoiceMonth)
    : resolveInvoiceMonthForPurchase(
        input.purchaseDate,
        Number(card.closing_day)
      );

  const groupId = totalOccurrences > 1 ? generateUUID() : null;
  const timestamp = nowIso();

  const totalAmount = Number(input.amount);
  const perInstallmentBase = !isFixed
    ? Math.floor((totalAmount / totalOccurrences) * 100) / 100
    : totalAmount;
  const remainder = !isFixed
    ? Number((totalAmount - perInstallmentBase * totalOccurrences).toFixed(2))
    : 0;

  const affectedInvoiceIds = new Set<string>();
  const rows: CreditCardTransaction[] = [];

  for (let i = 0; i < totalOccurrences; i++) {
    const targetMonthKey = addMonthsToMonthKey(baseReferenceMonth, i);
    const invoice = await getOrCreateCreditCardInvoice(
      input.userId,
      input.creditCardId,
      targetMonthKey
    );
    affectedInvoiceIds.add(invoice.id);

    const installmentAmount = isFixed
      ? totalAmount
      : i === 0
        ? Number((perInstallmentBase + remainder).toFixed(2))
        : perInstallmentBase;

    rows.push({
      id: generateUUID(),
      user_id: input.userId,
      credit_card_id: input.creditCardId,
      invoice_id: invoice.id,
      category_id: input.categoryId ?? null,
      amount: installmentAmount,
      description: input.description.trim(),
      notes: input.notes?.trim() || null,
      purchase_date: input.purchaseDate,
      is_fixed: isFixed,
      installment_group_id: groupId,
      installment_number: isFixed ? 1 : i + 1,
      installment_total: isFixed ? 1 : totalOccurrences,
      created_at: timestamp,
      updated_at: timestamp,
    });
  }

  const { error: insertError } = await supabase
    .from('credit_card_transactions')
    .insert(rows);

  throwIfSupabaseError(insertError, 'createCardExpense.insert');

  for (const invoiceId of affectedInvoiceIds) {
    await recalculateInvoiceTotal(input.userId, invoiceId);
  }

  return rows;
};

export const updateCardExpense = async (input: {
  id: string;
  userId: string;
  creditCardId: string;
  categoryId?: string | null;
  amount: number;
  description: string;
  notes?: string | null;
  purchaseDate: string;
  invoiceReferenceMonth?: string;
}): Promise<void> => {
  const { data: existing, error: fetchError } = await supabase
    .from('credit_card_transactions')
    .select('*')
    .eq('id', input.id)
    .eq('user_id', input.userId)
    .single();

  throwIfSupabaseError(fetchError, 'updateCardExpense.fetch');

  const oldInvoiceId = existing.invoice_id;
  let targetInvoiceId = oldInvoiceId;

  if (
    input.creditCardId !== existing.credit_card_id ||
    input.purchaseDate !== existing.purchase_date ||
    input.invoiceReferenceMonth
  ) {
    const { data: card, error: cardErr } = await supabase
      .from('credit_cards')
      .select('closing_day')
      .eq('id', input.creditCardId)
      .eq('user_id', input.userId)
      .single();

    throwIfSupabaseError(cardErr, 'updateCardExpense.card');
    if (!card) throw new Error('[updateCardExpense] Cartão não encontrado.');

    const refMonth = input.invoiceReferenceMonth
      ? toReferenceMonth(input.invoiceReferenceMonth)
      : resolveInvoiceMonthForPurchase(
          input.purchaseDate,
          Number(card.closing_day)
        );

    const invoice = await getOrCreateCreditCardInvoice(
      input.userId,
      input.creditCardId,
      refMonth
    );
    targetInvoiceId = invoice.id;
  }

  const { error: updateError } = await supabase
    .from('credit_card_transactions')
    .update({
      credit_card_id: input.creditCardId,
      invoice_id: targetInvoiceId,
      category_id: input.categoryId ?? null,
      amount: Number(input.amount),
      description: input.description.trim(),
      notes: input.notes?.trim() || null,
      purchase_date: input.purchaseDate,
      updated_at: nowIso(),
    })
    .eq('id', input.id)
    .eq('user_id', input.userId);

  throwIfSupabaseError(updateError, 'updateCardExpense.update');

  await recalculateInvoiceTotal(input.userId, oldInvoiceId);
  if (targetInvoiceId !== oldInvoiceId) {
    await recalculateInvoiceTotal(input.userId, targetInvoiceId);
  }
};

export const deleteCardExpense = async (
  expenseId: string,
  userId: string,
  deleteAllInstallments: boolean = false
): Promise<void> => {
  const { data: existing, error: fetchError } = await supabase
    .from('credit_card_transactions')
    .select('*')
    .eq('id', expenseId)
    .eq('user_id', userId)
    .maybeSingle();

  throwIfSupabaseError(fetchError, 'deleteCardExpense.fetch');
  if (!existing) return;

  const affectedInvoiceIds = new Set<string>([existing.invoice_id]);

  if (deleteAllInstallments && existing.installment_group_id) {
    const { data: siblings, error: sibErr } = await supabase
      .from('credit_card_transactions')
      .select('invoice_id')
      .eq('user_id', userId)
      .eq('installment_group_id', existing.installment_group_id);

    throwIfSupabaseError(sibErr, 'deleteCardExpense.siblings');
    for (const s of siblings ?? []) {
      affectedInvoiceIds.add(s.invoice_id);
    }

    const { error: delGroupErr } = await supabase
      .from('credit_card_transactions')
      .delete()
      .eq('user_id', userId)
      .eq('installment_group_id', existing.installment_group_id);

    throwIfSupabaseError(delGroupErr, 'deleteCardExpense.deleteGroup');
  } else {
    const { error: delErr } = await supabase
      .from('credit_card_transactions')
      .delete()
      .eq('id', expenseId)
      .eq('user_id', userId);

    throwIfSupabaseError(delErr, 'deleteCardExpense.deleteSingle');
  }

  for (const invoiceId of affectedInvoiceIds) {
    await recalculateInvoiceTotal(userId, invoiceId);
  }
};

export const createCardRefund = async (input: {
  userId: string;
  creditCardId: string;
  categoryId?: string | null;
  amount: number;
  description: string;
  notes?: string | null;
  purchaseDate: string;
  invoiceReferenceMonth?: string;
}): Promise<CreditCardTransaction> => {
  const refundAmount = -Math.abs(Number(input.amount));
  const created = await createCardExpense({
    userId: input.userId,
    creditCardId: input.creditCardId,
    categoryId: input.categoryId,
    amount: refundAmount,
    description: input.description.trim() || 'Estorno no cartão',
    notes: input.notes,
    purchaseDate: input.purchaseDate,
    installments: 1,
    isFixed: false,
    firstInvoiceMonth: input.invoiceReferenceMonth,
  });

  return created[0];
};

export const payCreditCardInvoice = async (input: {
  userId: string;
  invoiceId: string;
  accountId: string;
  amount: number;
  paymentDate: string;
  categoryId?: string | null;
}): Promise<void> => {
  // Despesa na conta + saldo + atualização da fatura numa única transação SQL.
  const { error } = await supabase.rpc('pay_credit_card_invoice_atomic', {
    p_invoice_id: input.invoiceId,
    p_account_id: input.accountId,
    p_amount: Math.max(0, Number(input.amount)),
    p_payment_date: input.paymentDate,
    p_category_id: input.categoryId ?? null,
  });

  throwIfSupabaseError(error, 'payCreditCardInvoice');
};

// -----------------------------------------------------------------------------
// Planejamento e Orçamentos Mensais (monthly_budgets)
// -----------------------------------------------------------------------------

export interface MonthlyBudgetWithProgress extends MonthlyBudget {
  category_name: string;
  category_color: string;
  category_icon: string;
  spent_amount: number;
  remaining_amount: number;
  percentage: number;
}

export const getCreditCardTransactionsForPlanningMonth = async (
  userId: string,
  monthKey: string,
  ccMode: PlanningCreditCardMode = 'invoice_date'
): Promise<EnrichedCreditCardTransaction[]> => {
  const normalizedMonth = normalizeMonthKey(monthKey);
  const referenceMonth = toReferenceMonth(normalizedMonth);

  if (ccMode === 'invoice_date') {
    const rows = await fetchAllPaginated<{
      id: string;
      user_id: string;
      credit_card_id: string;
      invoice_id: string;
      category_id: string | null;
      amount: number;
      description: string;
      notes: string | null;
      purchase_date: string;
      is_fixed: boolean;
      installment_group_id: string | null;
      installment_number: number;
      installment_total: number;
      created_at: string;
      updated_at: string;
    }>(
      (from, to) =>
        supabase
          .from('credit_card_transactions')
          .select(
            'id, user_id, credit_card_id, invoice_id, category_id, amount, description, notes, purchase_date, is_fixed, installment_group_id, installment_number, installment_total, created_at, updated_at, credit_card_invoices!inner(reference_month)'
          )
          .eq('user_id', userId)
          .eq('credit_card_invoices.reference_month', referenceMonth)
          .order('id', { ascending: true })
          .range(from, to),
      'getCreditCardTransactionsForPlanningMonth.invoice'
    );

    return rows.map((row) => ({
      ...row,
      invoice_reference_month: referenceMonth,
    }));
  }

  // No modo purchase_date, compras parceladas mantêm purchase_date da 1ª parcela em todas as linhas;
  // buscamos a janela máxima de 48 meses e filtramos pelo mês efetivo de cada parcela.
  const lookbackStart = `${addMonthsToMonthKey(normalizedMonth, -48)}-01`;
  const { end } = buildMonthBounds(normalizedMonth);

  const [cards, rows] = await Promise.all([
    getAllCreditCardsByUser(userId),
    fetchAllPaginated<{
      id: string;
      user_id: string;
      credit_card_id: string;
      invoice_id: string;
      category_id: string | null;
      amount: number;
      description: string;
      notes: string | null;
      purchase_date: string;
      is_fixed: boolean;
      installment_group_id: string | null;
      installment_number: number;
      installment_total: number;
      created_at: string;
      updated_at: string;
      credit_card_invoices?: { reference_month?: string | null } | Array<{ reference_month?: string | null }> | null;
    }>(
      (from, to) =>
        supabase
          .from('credit_card_transactions')
          .select(
            'id, user_id, credit_card_id, invoice_id, category_id, amount, description, notes, purchase_date, is_fixed, installment_group_id, installment_number, installment_total, created_at, updated_at, credit_card_invoices(reference_month)'
          )
          .eq('user_id', userId)
          .gte('purchase_date', lookbackStart)
          .lte('purchase_date', end)
          .order('id', { ascending: true })
          .range(from, to),
      'getCreditCardTransactionsForPlanningMonth.purchase'
    ),
  ]);

  const cardClosingMap = new Map(cards.map((c) => [c.id, Number(c.closing_day)]));

  return rows
    .map((row) => {
      const invJoined = Array.isArray(row.credit_card_invoices)
        ? row.credit_card_invoices[0]
        : row.credit_card_invoices;
      const invoiceRefMonth = invJoined?.reference_month ?? null;
      const { credit_card_invoices: _ignored, ...cleanRow } = row;
      return {
        ...cleanRow,
        invoice_reference_month: invoiceRefMonth,
      };
    })
    .filter(
      (row) =>
        resolveCardTransactionEffectiveMonthKey(
          row,
          cardClosingMap.get(row.credit_card_id)
        ) === normalizedMonth
    );
};

export const getMonthlyBudgetsWithProgress = async (
  userId: string,
  monthKey: string,
  ccMode: PlanningCreditCardMode = 'invoice_date'
): Promise<MonthlyBudgetWithProgress[]> => {
  const referenceMonth = toReferenceMonth(monthKey);
  const { start, end } = buildMonthBounds(monthKey);

  const [budgetsRes, categories, txRes, ccItems] = await Promise.all([
    supabase
      .from('monthly_budgets')
      .select('*')
      .eq('user_id', userId)
      .eq('reference_month', referenceMonth),
    getAllCategoriesByUser(userId),
    supabase
      .from('transactions')
      .select('category_id, amount, installment_total, installment_group_id')
      .eq('user_id', userId)
      .eq('type', 'expense')
      .gte('transaction_date', start)
      .lte('transaction_date', end),
    getCreditCardTransactionsForPlanningMonth(userId, monthKey, ccMode),
  ]);

  throwIfSupabaseError(budgetsRes.error, 'getMonthlyBudgetsWithProgress.budgets');
  throwIfSupabaseError(txRes.error, 'getMonthlyBudgetsWithProgress.tx');

  const spentByCategory = new Map<string, number>();

  for (const tx of txRes.data ?? []) {
    if (!tx.category_id) continue;
    spentByCategory.set(
      tx.category_id,
      (spentByCategory.get(tx.category_id) ?? 0) + getEffectiveInstallmentAmount(tx)
    );
  }

  for (const cc of ccItems) {
    if (!cc.category_id) continue;
    spentByCategory.set(
      cc.category_id,
      (spentByCategory.get(cc.category_id) ?? 0) + getEffectiveInstallmentAmount(cc)
    );
  }

  const catMap = new Map(categories.map((c) => [c.id, c]));

  return ((budgetsRes.data ?? []) as MonthlyBudget[])
    .map((budget) => {
      const cat = catMap.get(budget.category_id);
      const spent = spentByCategory.get(budget.category_id) ?? 0;
      const planned = Number(budget.planned_amount ?? 0);
      const remaining = planned - spent;
      const percentage = planned > 0 ? (spent / planned) * 100 : 0;

      return {
        ...budget,
        category_name: cat?.name ?? 'Categoria removida',
        category_color: cat?.color ?? '#6366F1',
        category_icon: cat?.icon ?? 'pie-chart',
        spent_amount: spent,
        remaining_amount: remaining,
        percentage,
      };
    })
    .sort((a, b) => b.percentage - a.percentage);
};

export const upsertBudget = async (input: {
  userId: string;
  categoryId: string;
  referenceMonth: string;
  plannedAmount: number;
  alertThreshold?: number;
  preventDuplicate?: boolean;
}): Promise<MonthlyBudget> => {
  const referenceMonth = toReferenceMonth(input.referenceMonth);
  const timestamp = nowIso();

  const { data: existing, error: fetchError } = await supabase
    .from('monthly_budgets')
    .select('id')
    .eq('user_id', input.userId)
    .eq('category_id', input.categoryId)
    .eq('reference_month', referenceMonth)
    .maybeSingle();

  throwIfSupabaseError(fetchError, 'upsertBudget.fetch');

  if (existing?.id) {
    if (input.preventDuplicate) {
      throw new Error('Esta categoria já possui um orçamento definido para este mês.');
    }

    const { data, error } = await supabase
      .from('monthly_budgets')
      .update({
        planned_amount: Number(input.plannedAmount),
        alert_threshold: input.alertThreshold ?? 80,
        updated_at: timestamp,
      })
      .eq('id', existing.id)
      .eq('user_id', input.userId)
      .select('*')
      .single();

    throwIfSupabaseError(error, 'upsertBudget.update');
    return data as MonthlyBudget;
  }

  const { data, error } = await supabase
    .from('monthly_budgets')
    .insert({
      id: generateUUID(),
      user_id: input.userId,
      category_id: input.categoryId,
      reference_month: referenceMonth,
      planned_amount: Number(input.plannedAmount),
      alert_threshold: input.alertThreshold ?? 80,
      created_at: timestamp,
      updated_at: timestamp,
    })
    .select('*')
    .single();

  if (error?.code === '23505') {
    if (input.preventDuplicate) {
      throw new Error('Esta categoria já possui um orçamento definido para este mês.');
    }

    // Clique duplo/corrida: outro insert venceu (UNIQUE user+categoria+mês). Atualiza o existente.
    const { data: raced, error: racedError } = await supabase
      .from('monthly_budgets')
      .update({
        planned_amount: Number(input.plannedAmount),
        alert_threshold: input.alertThreshold ?? 80,
        updated_at: nowIso(),
      })
      .eq('user_id', input.userId)
      .eq('category_id', input.categoryId)
      .eq('reference_month', referenceMonth)
      .select('*')
      .single();

    throwIfSupabaseError(racedError, 'upsertBudget.raceUpdate');
    return raced as MonthlyBudget;
  }

  throwIfSupabaseError(error, 'upsertBudget.insert');
  return data as MonthlyBudget;
};

export const getBudgetMonthsByUser = async (
  userId: string
): Promise<string[]> => {
  const { data, error } = await supabase
    .from('monthly_budgets')
    .select('reference_month')
    .eq('user_id', userId)
    .order('reference_month', { ascending: false });

  throwIfSupabaseError(error, 'getBudgetMonthsByUser');

  const unique = new Set<string>();
  for (const row of data ?? []) {
    if (row.reference_month) {
      unique.add(normalizeMonthKey(row.reference_month));
    }
  }
  return Array.from(unique);
};

export const getMonthlyBudgetTotal = async (
  userId: string,
  monthKey: string
): Promise<number> => {
  const referenceMonth = toReferenceMonth(monthKey);
  const { data, error } = await supabase
    .from('monthly_budgets')
    .select('planned_amount')
    .eq('user_id', userId)
    .eq('reference_month', referenceMonth);

  throwIfSupabaseError(error, 'getMonthlyBudgetTotal');

  return (data ?? []).reduce(
    (sum, item) => sum + Number(item.planned_amount ?? 0),
    0
  );
};

export const copyBudgetMonth = async (
  userId: string,
  sourceMonthKey: string,
  targetMonthKey: string
): Promise<number> => {
  const sourceRef = toReferenceMonth(sourceMonthKey);
  const targetRef = toReferenceMonth(targetMonthKey);

  if (sourceRef === targetRef) return 0;

  const { data: sourceItems, error: fetchError } = await supabase
    .from('monthly_budgets')
    .select('*')
    .eq('user_id', userId)
    .eq('reference_month', sourceRef);

  throwIfSupabaseError(fetchError, 'copyBudgetMonth.fetch');
  if (!sourceItems || sourceItems.length === 0) return 0;

  for (const item of sourceItems) {
    await upsertBudget({
      userId,
      categoryId: item.category_id,
      referenceMonth: targetRef,
      plannedAmount: Number(item.planned_amount),
      alertThreshold: Number(item.alert_threshold ?? 80),
    });
  }

  return sourceItems.length;
};

export const copyPreviousMonthBudgets = async (
  userId: string,
  targetMonthKey: string
): Promise<number> => {
  const previousMonthKey = addMonthsToMonthKey(targetMonthKey, -1);
  return copyBudgetMonth(userId, previousMonthKey, targetMonthKey);
};

export const deleteBudget = async (
  budgetId: string,
  userId: string
): Promise<void> => {
  const { error } = await supabase
    .from('monthly_budgets')
    .delete()
    .eq('id', budgetId)
    .eq('user_id', userId);

  throwIfSupabaseError(error, 'deleteBudget');
};

export const deleteBudgetMonth = async (
  userId: string,
  monthKey: string
): Promise<void> => {
  const referenceMonth = toReferenceMonth(monthKey);
  const { error } = await supabase
    .from('monthly_budgets')
    .delete()
    .eq('user_id', userId)
    .eq('reference_month', referenceMonth);

  throwIfSupabaseError(error, 'deleteBudgetMonth');
};

// -----------------------------------------------------------------------------
// Metas (goals)
// -----------------------------------------------------------------------------

export const getGoalsByUser = async (userId: string): Promise<Goal[]> => {
  const { data, error } = await supabase
    .from('goals')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  throwIfSupabaseError(error, 'getGoalsByUser');

  return ((data ?? []) as Goal[]).filter(
    (g) => !isPlanningSpendingGoalRecord(g) && g.icon !== DEFAULT_PAYMENT_PREFS_ICON
  );
};

export const createGoal = async (input: {
  userId: string;
  accountId?: string | null;
  name: string;
  description?: string | null;
  targetAmount: number;
  currentAmount?: number;
  deadline?: string | null;
  color: string;
  icon: string;
}): Promise<Goal> => {
  const timestamp = nowIso();
  const target = Number(input.targetAmount || 0);
  const current = Number(input.currentAmount || 0);

  const { data, error } = await supabase
    .from('goals')
    .insert({
      id: generateUUID(),
      user_id: input.userId,
      account_id: input.accountId ?? null,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      target_amount: target,
      current_amount: current,
      deadline: input.deadline || null,
      color: input.color,
      icon: input.icon,
      status: target > 0 && current >= target ? 'completed' : 'active',
      created_at: timestamp,
      updated_at: timestamp,
    })
    .select('*')
    .single();

  throwIfSupabaseError(error, 'createGoal');
  return data as Goal;
};

export const updateGoal = async (input: {
  id: string;
  userId: string;
  accountId?: string | null;
  name: string;
  description?: string | null;
  targetAmount: number;
  deadline?: string | null;
  color: string;
  icon: string;
  status?: 'active' | 'completed' | 'paused';
}): Promise<void> => {
  const { error } = await supabase
    .from('goals')
    .update({
      account_id: input.accountId ?? null,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      target_amount: Number(input.targetAmount),
      deadline: input.deadline || null,
      color: input.color,
      icon: input.icon,
      ...(input.status ? { status: input.status } : {}),
      updated_at: nowIso(),
    })
    .eq('id', input.id)
    .eq('user_id', input.userId);

  throwIfSupabaseError(error, 'updateGoal');
};

export const adjustGoalAmount = async (input: {
  goalId: string;
  userId: string;
  delta: number;
}): Promise<void> => {
  const { error } = await supabase.rpc('adjust_goal_amount_atomic', {
    p_goal_id: input.goalId,
    p_delta: Number(input.delta),
    p_account_id: null,
    p_date: null,
  });

  throwIfSupabaseError(error, 'adjustGoalAmount');
};

export const adjustGoalAmountWithAccount = async (input: {
  goalId: string;
  userId: string;
  accountId: string;
  delta: number;
  transactionDate?: string;
}): Promise<void> => {
  // Meta (FOR UPDATE) + movimentação na conta + saldo: tudo ou nada, no servidor.
  const { error } = await supabase.rpc('adjust_goal_amount_atomic', {
    p_goal_id: input.goalId,
    p_delta: Number(input.delta),
    p_account_id: input.accountId,
    p_date: input.transactionDate ?? localIsoDate(),
  });

  throwIfSupabaseError(error, 'adjustGoalAmountWithAccount');
};

export const deleteGoal = async (
  goalId: string,
  userId: string
): Promise<void> => {
  const { error } = await supabase
    .from('goals')
    .delete()
    .eq('id', goalId)
    .eq('user_id', userId);

  throwIfSupabaseError(error, 'deleteGoal');
};

// -----------------------------------------------------------------------------
// Limpeza Global e Exclusão em Cascata
// -----------------------------------------------------------------------------

export const clearAllUserRecords = async (userId: string): Promise<void> => {
  const orderedDeletes = [
    'credit_card_transactions',
    'credit_card_invoices',
    'transactions',
    'monthly_budgets',
    'goals',
    'credit_cards',
    'tags',
    'categories',
    'accounts',
  ] as const;

  for (const table of orderedDeletes) {
    const { error } = await supabase
      .from(table)
      .delete()
      .eq('user_id', userId);
    throwIfSupabaseError(error, `clearAllUserRecords.${table}`);
  }
};

export const deleteUserAccountCascade = async (
  _userId?: string
): Promise<void> => {
  // Remove public.* + profiles + auth.users em uma única transação (sem conta órfã).
  const { error } = await supabase.rpc('delete_own_user');

  throwIfSupabaseError(error, 'deleteUserAccountCascade');
};

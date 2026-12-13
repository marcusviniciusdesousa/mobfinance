import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOnDataChangedWhenFocused } from '@/services/dataRefresh';
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Clock3,
  Columns2,
  CreditCard,
  Eye,
  EyeOff,
  Landmark,
  Plus,
  Receipt,
  Scale,
  Sparkles,
  Target,
  Wallet,
} from 'lucide-react-native';
import { BankBadge } from '@/components/accounts/BankBadge';
import { MobillsHeader } from '@/components/home/MobillsHeader';
import { useTransactionModal } from '@/components/transactions/TransactionModalProvider';
import { supabase } from '@/services/supabase';
import {
  fetchAllPaginated,
  getAccountsByUser,
  getCategoryBreakdownByMonth,
  getCreditCardHomeSummaryByUser,
  getCreditCardTransactionsByMonth,
  getGoalsByUser,
  getMonthlyBudgetsWithProgress,
  getMonthlyTotals,
  getPlanningSpendingGoal,
  getProfile,
  getTransactionsByMonth,
  saveHomeCardsConfig,
  type EnrichedCreditCardTransaction,
} from '@/services/supabaseRepository';
import { useAuth } from '@/services/auth/AuthProvider';
import {
  getHideBalancesPreference,
  setHideBalancesPreference,
} from '@/services/security/appLockStorage';
import { useAppTheme } from '@/theme/ThemeProvider';
import { getCategoryIcon } from '@/constants/categoryIcons';
import {
  DEFAULT_HOME_CARDS_CONFIG,
  type Account,
  type AccountType,
  type CreditCard as CreditCardRecord,
  type Goal,
  type HomeCardConfigItem,
  type HomeCardKey,
  type HomeCardViewMode,
  type PlanningCreditCardMode,
  type Transaction,
  HOME_CARD_VIEW_MODES,
} from '@/types/database';
import {
  buildMonthlyCalendarWeeks,
  calculateSpendingGoalAllowance,
  type SpendingGoalFrequency,
} from '@/utils/planningSpendingGoal';
import {
  buildBudgetProgress,
  type MonthlyBudgetsWithProgress,
} from '@/utils/budgetProgress';

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Conta Corrente',
  savings: 'Poupança',
  wallet: 'Carteira',
  investment: 'Investimento',
  other: 'Outra',
};

type InvoiceTab = 'open' | 'closed';

interface HomeCreditCardSummary {
  card: CreditCardRecord;
  invoiceAmount: number;
  closingDate: string | null;
  invoiceStatus: 'open' | 'closed' | 'paid' | 'overdue' | 'partial' | null;
}

interface CategoryBreakdownView {
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string;
  totalAmount: number;
  percentage: number;
}

interface SpendingGoalView {
  frequency: SpendingGoalFrequency;
  target_category_id: string | null;
}

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

function formatCurrencyBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function getInitials(fullName: string | null | undefined, email: string | null | undefined): string {
  const source = (fullName ?? '').trim();
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }
  const emailPrefix = (email ?? 'MF').split('@')[0];
  return emailPrefix.slice(0, 2).toUpperCase();
}

function formatYearMonthKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function formatShortDate(isoDate: string): string {
  // Datas YYYY-MM-DD são locais: new Date('YYYY-MM-DD') é UTC e volta 1 dia em UTC-3.
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return isoDate.slice(0, 10);
  return new Date(year, month - 1, day).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
  });
}

function getDefaultHomeCardsConfig(): HomeCardConfigItem[] {
  return DEFAULT_HOME_CARDS_CONFIG.map((item) => ({ ...item }));
}

function getHomeCardViewModeLabel(viewMode: HomeCardViewMode): string {
  const labels: Record<HomeCardViewMode, string> = {
    detailed: 'Padrão',
    compact: 'Compacto',
    floating: 'Flutuantes',
    carousel: 'Carrossel',
    consolidated: 'Consolidado',
    summary: 'Resumo',
    grid: 'Grade',
    top3: 'Top 3',
    savings: 'Economia',
  };
  return labels[viewMode];
}

function HomeCardHeader({
  title,
  subtitle,
  Icon,
  iconColor,
  viewMode,
  onToggleViewMode,
  onPressTitle,
}: {
  title: string;
  subtitle?: string;
  Icon: typeof Wallet;
  iconColor: string;
  viewMode: HomeCardViewMode;
  onToggleViewMode: () => void;
  onPressTitle?: () => void;
}) {
  const titleContent = (
    <>
      <View className="h-[42px] w-[42px] items-center justify-center rounded-full bg-primary/10">
        <Icon size={22} color={iconColor} />
      </View>
      <View className="flex-1">
        <Text className="text-lg font-bold text-slate-900 dark:text-slate-100">
          {title}
        </Text>
        {subtitle ? (
          <Text className="mt-0.5 text-[13px] font-medium capitalize text-slate-500 dark:text-slate-400">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {onPressTitle ? <ChevronRight size={17} color="#94A3B8" /> : null}
    </>
  );

  return (
    <View className="mb-4 flex-row items-center justify-between">
      {onPressTitle ? (
        <Pressable
          onPress={onPressTitle}
          className="flex-1 flex-row items-center gap-3 pr-2 active:opacity-70"
        >
          {titleContent}
        </Pressable>
      ) : (
        <View className="flex-1 flex-row items-center gap-3 pr-2">{titleContent}</View>
      )}
      <Pressable
        onPress={onToggleViewMode}
        accessibilityRole="button"
        accessibilityLabel={`Alternar visualização de ${title}`}
        accessibilityHint={`Modo atual: ${getHomeCardViewModeLabel(viewMode)}`}
        className="h-10 flex-row items-center justify-center gap-1.5 rounded-full bg-background-light px-2.5 active:scale-95 dark:bg-background-dark"
      >
        <Text className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
          {getHomeCardViewModeLabel(viewMode)}
        </Text>
        <Columns2 size={19} color={iconColor} />
      </Pressable>
    </View>
  );
}

function AnimatedProgressBar({
  percentage,
  color,
  className = 'h-full rounded-full',
}: {
  percentage: number;
  color: string;
  className?: string;
}) {
  const widthProgress = useSharedValue(0);
  const animatedStyle = useAnimatedStyle(() => ({
    width: `${widthProgress.value}%`,
  }));

  useEffect(() => {
    widthProgress.value = withTiming(Math.min(Math.max(percentage, 0), 100), {
      duration: 450,
    });
  }, [percentage, widthProgress]);

  return (
    <Animated.View
      className={className}
      style={[{ backgroundColor: color }, animatedStyle]}
    />
  );
}

function HomeSkeletonCards({ colors }: { colors: ReturnType<typeof useAppTheme>['colors'] }) {
  const pulse = useSharedValue(0.85);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  useEffect(() => {
    pulse.value = withRepeat(withTiming(0.4, { duration: 750 }), -1, true);
  }, [pulse]);

  return (
    <View className="gap-5 pb-4">
      {[0, 1, 2].map((index) => (
        <Animated.View
          key={index}
          style={[
            animatedStyle,
            { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
          ]}
          className="rounded-3xl p-5"
        >
          <View className="mb-4 flex-row items-center gap-3">
            <View
              className="h-10 w-10 rounded-full"
              style={{ backgroundColor: colors.border }}
            />
            <View className="flex-1 gap-2">
              <View
                className="h-4 w-36 rounded-lg"
                style={{ backgroundColor: colors.border }}
              />
              <View
                className="h-3 w-24 rounded-lg"
                style={{ backgroundColor: colors.border }}
              />
            </View>
          </View>
          <View className="gap-2.5">
            <View
              className="h-3.5 w-full rounded-lg"
              style={{ backgroundColor: colors.border }}
            />
            <View
              className="h-3.5 w-4/5 rounded-lg"
              style={{ backgroundColor: colors.border }}
            />
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

export default function HomeScreen() {
  const { user, profile } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { openTransactionModal } = useTransactionModal();

  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [hideBalances, setHideBalances] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [planningMode, setPlanningMode] = useState<PlanningCreditCardMode>('invoice_date');
  const loadSeqRef = useRef(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [homeCardsConfig, setHomeCardsConfig] =
    useState<HomeCardConfigItem[]>(getDefaultHomeCardsConfig);
  const [creditCardSummaries, setCreditCardSummaries] = useState<HomeCreditCardSummary[]>([]);
  const [creditLimitSummaries, setCreditLimitSummaries] = useState<
    { card: CreditCardRecord; availableLimit: number }[]
  >([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [cardTransactions, setCardTransactions] = useState<EnrichedCreditCardTransaction[]>([]);
  const [expenseCategoryBreakdown, setExpenseCategoryBreakdown] = useState<
    CategoryBreakdownView[]
  >([]);
  const [monthlyBudgetProgress, setMonthlyBudgetProgress] =
    useState<MonthlyBudgetsWithProgress | null>(null);
  const [spendingGoal, setSpendingGoal] = useState<SpendingGoalView | null>(null);
  const [invoiceTab, setInvoiceTab] = useState<InvoiceTab>('open');
  const [monthlyTotals, setMonthlyTotals] = useState<{ income: number; expense: number }>({
    income: 0,
    expense: 0,
  });

  const yearMonthKey = useMemo(() => formatYearMonthKey(selectedDate), [selectedDate]);
  const monthLabel = useMemo(
    () => `${MONTH_NAMES_PT[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`,
    [selectedDate]
  );

  const userName =
    profile?.full_name ??
    (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null);
  const initials = useMemo(() => getInitials(userName, user?.email), [userName, user?.email]);

  const loadHomeData = useCallback(async (options?: { silent?: boolean }) => {
    const seq = ++loadSeqRef.current;
    if (!userId) {
      setAccounts([]);
      setGoals([]);
      setHomeCardsConfig(getDefaultHomeCardsConfig());
      setCreditCardSummaries([]);
      setCreditLimitSummaries([]);
      setTransactions([]);
      setCardTransactions([]);
      setExpenseCategoryBreakdown([]);
      setMonthlyBudgetProgress(null);
      setSpendingGoal(null);
      setMonthlyTotals({ income: 0, expense: 0 });
      setIsLoading(false);
      return;
    }

    if (!options?.silent) setIsLoading(true);
    try {
      const profileData = await getProfile(userId);
      const nextPlanningMode: PlanningCreditCardMode =
        profileData?.planning_cc_mode === 'purchase_date' ? 'purchase_date' : 'invoice_date';
      const referenceMonth = `${yearMonthKey}-01`;

      const fetchCardTransactionsForSpendingGoal = async (): Promise<
        EnrichedCreditCardTransaction[]
      > => {
        if (nextPlanningMode === 'purchase_date') {
          return getCreditCardTransactionsByMonth(userId, yearMonthKey);
        }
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
          'loadHomeData.invoiceCardTransactions'
        );
        return rows.map((row) => ({
          ...row,
          invoice_reference_month: referenceMonth,
        }));
      };

      const [
        accountsData,
        goalsData,
        cardSummaries,
        monthTransactions,
        monthCardTransactions,
        breakdown,
        totals,
        budgetItems,
        goalConfig,
      ] = await Promise.all([
        getAccountsByUser(userId),
        getGoalsByUser(userId),
        getCreditCardHomeSummaryByUser(userId, yearMonthKey),
        getTransactionsByMonth(userId, yearMonthKey),
        fetchCardTransactionsForSpendingGoal(),
        getCategoryBreakdownByMonth(userId, yearMonthKey, 'expense', nextPlanningMode),
        getMonthlyTotals(userId, yearMonthKey),
        getMonthlyBudgetsWithProgress(userId, yearMonthKey, nextPlanningMode),
        getPlanningSpendingGoal(userId),
      ]);

      if (seq !== loadSeqRef.current) return;

      setPlanningMode(nextPlanningMode);

      setAccounts(accountsData);
      setGoals(goalsData.filter((goal) => goal.status !== 'completed'));
      setCreditCardSummaries(
        cardSummaries.map((item) => {
          const invoice = item.currentInvoice;
          let invoiceStatus: HomeCreditCardSummary['invoiceStatus'] = null;
          if (invoice) {
            invoiceStatus =
              invoice.status !== 'paid' && Number(invoice.paid_amount ?? 0) > 0
                ? 'partial'
                : invoice.status;
          }
          return {
            card: item.card,
            invoiceAmount: item.currentInvoiceAmount,
            closingDate: invoice?.closing_date ? formatShortDate(invoice.closing_date) : null,
            invoiceStatus,
          };
        })
      );
      setCreditLimitSummaries(
        cardSummaries.map((item) => ({ card: item.card, availableLimit: item.availableLimit }))
      );
      setTransactions(monthTransactions);
      setCardTransactions(monthCardTransactions);
      setExpenseCategoryBreakdown(
        breakdown.map((item) => ({
          categoryId: item.category_id,
          categoryName: item.category_name,
          categoryColor: item.category_color,
          categoryIcon: item.category_icon,
          totalAmount: item.total,
          percentage: item.percentage,
        }))
      );
      setMonthlyTotals({ income: totals.income, expense: totals.expense });
      setHomeCardsConfig(
        profileData?.home_cards_config && profileData.home_cards_config.length > 0
          ? profileData.home_cards_config
          : getDefaultHomeCardsConfig()
      );
      setMonthlyBudgetProgress(buildBudgetProgress(budgetItems, monthTransactions, yearMonthKey));
      setSpendingGoal({
        frequency: goalConfig.frequency,
        target_category_id: goalConfig.targetCategoryId,
      });
    } catch (error) {
      if (seq !== loadSeqRef.current) return;
      Alert.alert(
        'Não foi possível carregar a tela inicial',
        error instanceof Error ? error.message : 'Verifique sua conexão e tente novamente.'
      );
    } finally {
      if (seq === loadSeqRef.current) setIsLoading(false);
    }
  }, [userId, yearMonthKey]);

  useEffect(() => {
    void getHideBalancesPreference(userId).then(setHideBalances);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void loadHomeData();
    }, [loadHomeData])
  );

  useOnDataChangedWhenFocused(() => {
    void loadHomeData({ silent: true });
  });

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadHomeData({ silent: true });
    } finally {
      setIsRefreshing(false);
    }
  }, [loadHomeData]);

  const totalBalance = useMemo(
    () =>
      accounts
        .filter((account) => account.include_in_total)
        .reduce((sum, account) => sum + account.current_balance, 0),
    [accounts]
  );
  const visibleCardSummaries = useMemo(
    () =>
      creditCardSummaries.filter((summary) =>
        invoiceTab === 'open'
          ? summary.invoiceStatus === null ||
            summary.invoiceStatus === 'open' ||
            summary.invoiceStatus === 'partial'
          : summary.invoiceStatus !== null &&
            summary.invoiceStatus !== 'open' &&
            summary.invoiceStatus !== 'partial'
      ),
    [creditCardSummaries, invoiceTab]
  );
  const visibleInvoicesTotal = useMemo(
    () => visibleCardSummaries.reduce((total, summary) => total + summary.invoiceAmount, 0),
    [visibleCardSummaries]
  );
  const orderedHomeCards = useMemo(
    () =>
      homeCardsConfig
        .filter((item) => item.visible),
    [homeCardsConfig]
  );
  const pendingBills = useMemo(
    () =>
      transactions.filter(
        (transaction) =>
          transaction.type === 'expense' &&
          !transaction.is_paid
      ),
    [transactions]
  );
  const daysInMonth = new Date(
    selectedDate.getFullYear(),
    selectedDate.getMonth() + 1,
    0
  ).getDate();
  const dailyAverage = daysInMonth > 0 ? monthlyTotals.expense / daysInMonth : 0;
  const spendingGoalTarget = spendingGoal?.target_category_id
    ? monthlyBudgetProgress?.budgets.find(
        (item) => item.category.id === spendingGoal.target_category_id
      )
    : null;
  const spendingGoalBudget = spendingGoal?.target_category_id
    ? spendingGoalTarget?.limitAmount ?? 0
    : monthlyBudgetProgress?.totalLimit ?? 0;
  const spendingGoalSpent = spendingGoal?.target_category_id
    ? spendingGoalTarget?.totalSpent ?? 0
    : monthlyBudgetProgress?.totalSpent ?? 0;
  const spendingGoalAllowance = calculateSpendingGoalAllowance(
    yearMonthKey,
    spendingGoalBudget,
    spendingGoalSpent,
    spendingGoal?.frequency ?? 'weekly'
  );

  function getCardViewMode(cardId: HomeCardKey): HomeCardViewMode {
    return homeCardsConfig.find((item) => item.key === cardId)?.viewMode ?? 'detailed';
  }

  async function toggleCardViewMode(cardId: HomeCardKey) {
    if (!userId) return;
    const modes = HOME_CARD_VIEW_MODES[cardId];
    const currentMode = getCardViewMode(cardId);
    const currentIndex = modes.indexOf(currentMode);
    const nextMode = modes[(currentIndex + 1) % modes.length] ?? modes[0];
    const previousConfig = homeCardsConfig;
    const nextConfig: HomeCardConfigItem[] = homeCardsConfig.map((item) =>
      item.key === cardId
        ? { ...item, viewMode: nextMode, mode: nextMode === 'compact' ? 'compact' : 'expanded' }
        : { ...item }
    );
    setHomeCardsConfig(nextConfig);
    try {
      const saved = await saveHomeCardsConfig(userId, nextConfig);
      setHomeCardsConfig(saved);
    } catch (error) {
      setHomeCardsConfig(previousConfig);
      Alert.alert(
        'Não foi possível salvar',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
    }
  }

  async function handleToggleHideBalances() {
    const next = !hideBalances;
    setHideBalances(next);
    await setHideBalancesPreference(next, userId);
  }

  function handlePrevMonth() {
    setSelectedDate((previous) => new Date(previous.getFullYear(), previous.getMonth() - 1, 1));
  }

  function handleNextMonth() {
    setSelectedDate((previous) => new Date(previous.getFullYear(), previous.getMonth() + 1, 1));
  }

  const displayMoney = (value: number) => (hideBalances ? 'R$ •••••' : formatCurrencyBRL(value));

  function renderHomeCard(cardId: HomeCardKey): React.ReactNode {
    const viewMode = getCardViewMode(cardId);
    const compact = viewMode === 'compact';
    const onToggleViewMode = () => void toggleCardViewMode(cardId);
    switch (cardId) {
      case 'accounts':
        return (
          <Animated.View
            entering={FadeInDown.duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Contas"
              Icon={Wallet}
              iconColor={colors.primary}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() => router.push('/(app)/accounts')}
            />
            {viewMode === 'consolidated' ? (
              <View className="items-center rounded-2xl bg-background-light px-4 py-6 dark:bg-background-dark">
                <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Saldo geral total
                </Text>
                <Text className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-slate-100">
                  {displayMoney(totalBalance)}
                </Text>
                <Text className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {accounts.length} {accounts.length === 1 ? 'conta ativa' : 'contas ativas'}
                </Text>
              </View>
            ) : viewMode === 'carousel' ? (
              accounts.length === 0 ? (
                <Text className="py-5 text-center text-sm text-slate-500 dark:text-slate-400">
                  Cadastre uma conta para ver seus cartões de saldo.
                </Text>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={220}
                  decelerationRate="fast"
                  contentContainerStyle={{ gap: 12, paddingRight: 4 }}
                >
                  {accounts.map((account) => (
                    <Pressable
                      key={account.id}
                      onPress={() =>
                        router.push(`/(app)/accounts?accountId=${encodeURIComponent(account.id)}`)
                      }
                      className="w-[208px] rounded-2xl p-4"
                      style={{ backgroundColor: account.color }}
                    >
                      <View className="flex-row items-center justify-between">
                        <Text numberOfLines={1} className="flex-1 pr-2 text-sm font-bold text-white">
                          {account.name}
                        </Text>
                        <Landmark size={17} color="#FFFFFF" />
                      </View>
                      <Text className="mt-1 text-[10px] text-white/75">
                        {ACCOUNT_TYPE_LABELS[account.type]}
                      </Text>
                      <Text numberOfLines={1} className="mt-5 text-xl font-extrabold text-white">
                        {displayMoney(account.current_balance)}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )
            ) : accounts.length === 0 ? (
              <Pressable
                onPress={() => router.push('/(app)/accounts')}
                className="items-center rounded-2xl border border-dashed border-slate-300 px-4 py-6 active:opacity-80 dark:border-slate-700"
              >
                <Landmark size={21} color={colors.primary} />
                <Text className="mt-2 text-sm font-bold text-slate-800 dark:text-slate-200">
                  Cadastre sua primeira conta
                </Text>
                <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
                  Acompanhe seus saldos e movimentações.
                </Text>
              </Pressable>
            ) : (
              <View>
                {accounts.slice(0, compact ? 3 : accounts.length).map((account) => (
                  <Pressable
                    key={account.id}
                    onPress={() =>
                      router.push(
                        `/(app)/accounts?accountId=${encodeURIComponent(account.id)}`
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Abrir conta ${account.name}`}
                    className="min-h-[60px] flex-row items-center justify-between border-b border-slate-100 py-3 last:border-b-0 active:opacity-75 dark:border-slate-800"
                  >
                    <View className="flex-1 flex-row items-center gap-3 pr-2">
                      <View className="h-[42px] w-[42px] items-center justify-center">
                        <BankBadge
                          bankPreset={account.bank_code}
                          fallbackColor={account.color}
                          size="md"
                        />
                      </View>
                      <View className="flex-1">
                        <Text
                          numberOfLines={1}
                          className="text-[15px] font-semibold text-slate-900 dark:text-slate-100"
                        >
                          {account.name}
                        </Text>
                        <Text className="text-xs text-slate-500 dark:text-slate-400">
                          {ACCOUNT_TYPE_LABELS[account.type]}
                        </Text>
                      </View>
                    </View>
                    <View className="flex-row items-center gap-2">
                      <Text
                        className={`text-base font-bold ${
                          account.current_balance >= 0 ? 'text-income' : 'text-expense'
                        }`}
                      >
                        {displayMoney(account.current_balance)}
                      </Text>
                      <Pressable
                        onPress={(event) => {
                          event.stopPropagation();
                          openTransactionModal({
                            type: 'expense',
                            accountId: account.id,
                          });
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Novo lançamento em ${account.name}`}
                        className="h-8 w-8 items-center justify-center rounded-full bg-primary/10"
                      >
                        <Plus size={16} color={colors.primary} />
                      </Pressable>
                    </View>
                  </Pressable>
                ))}
                <View className="mt-2 flex-row items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                  <Text className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                    Total
                  </Text>
                  <Text className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {displayMoney(totalBalance)}
                  </Text>
                </View>
              </View>
            )}
          </Animated.View>
        );
      case 'credit_cards':
        return (
          <Animated.View
            entering={FadeInDown.delay(40).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Cartões de crédito"
              Icon={CreditCard}
              iconColor={colors.primary}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() => router.push('/(app)/cards')}
            />
            {viewMode === 'detailed' ? (
              <View className="mb-4 flex-row rounded-full bg-background-light p-1 dark:bg-background-dark">
                {([
                  ['open', 'Faturas abertas'],
                  ['closed', 'Faturas fechadas'],
                ] as const).map(([tab, label]) => {
                  const selected = invoiceTab === tab;
                  return (
                    <Pressable
                      key={tab}
                      onPress={() => setInvoiceTab(tab)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      className={`flex-1 items-center rounded-full px-3 py-2 ${
                        selected ? 'bg-primary' : ''
                      }`}
                    >
                      <Text
                        className={`text-xs font-bold ${
                          selected ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {viewMode === 'summary' ? (
              <View className="rounded-2xl bg-background-light p-4 dark:bg-background-dark">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Faturas do mês
                  </Text>
                  <Text className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {displayMoney(
                      creditCardSummaries.reduce((sum, item) => sum + item.invoiceAmount, 0)
                    )}
                  </Text>
                </View>
                <View className="mt-3 flex-row items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-700">
                  <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Limite global disponível
                  </Text>
                  <Text className="text-sm font-extrabold text-income">
                    {displayMoney(
                      creditLimitSummaries.reduce((sum, item) => sum + item.availableLimit, 0)
                    )}
                  </Text>
                </View>
              </View>
            ) : viewMode === 'carousel' ? (
              creditCardSummaries.length === 0 ? (
                <Text className="py-5 text-center text-sm text-slate-500 dark:text-slate-400">
                  Cadastre um cartão para ver suas faturas.
                </Text>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={240}
                  decelerationRate="fast"
                  contentContainerStyle={{ gap: 12, paddingRight: 4 }}
                >
                  {creditCardSummaries.map(({ card, invoiceAmount, closingDate }) => {
                    const available =
                      creditLimitSummaries.find((item) => item.card.id === card.id)?.availableLimit ??
                      card.credit_limit;
                    return (
                      <Pressable
                        key={card.id}
                        onPress={() =>
                          router.push({
                            pathname: '/(app)/cards',
                            params: { cardId: card.id, openInvoices: '1' },
                          })
                        }
                        className="w-[228px] rounded-2xl p-4"
                        style={{ backgroundColor: card.color }}
                      >
                        <View className="flex-row items-center justify-between">
                          <Text numberOfLines={1} className="flex-1 pr-2 text-sm font-bold text-white">
                            {card.name}
                          </Text>
                          <CreditCard size={18} color="#FFFFFF" />
                        </View>
                        <Text className="mt-1 text-[10px] text-white/75">
                          {card.brand || 'Cartão'}
                        </Text>
                        <Text className="mt-4 text-[10px] font-semibold text-white/75">
                          Fatura atual
                        </Text>
                        <Text className="text-lg font-extrabold text-white">
                          {displayMoney(invoiceAmount)}
                        </Text>
                        <Text className="mt-3 text-[10px] text-white/75">
                          Fecha {closingDate ?? `dia ${card.closing_day}`} · Vence dia {card.due_day}
                        </Text>
                        <Text className="mt-1 text-xs font-bold text-white">
                          {displayMoney(available)} livre
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )
            ) : creditCardSummaries.length === 0 ? (
              <Pressable
                onPress={() => router.push('/(app)/cards')}
                className="items-center rounded-2xl border border-dashed border-slate-300 px-4 py-5 active:opacity-80 dark:border-slate-700"
              >
                <CreditCard size={22} color={colors.primaryLight} />
                <Text className="mt-2 text-sm font-bold text-slate-800 dark:text-slate-200">
                  Cadastre seu primeiro cartão
                </Text>
                <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
                  Acompanhe limites e faturas nesta tela.
                </Text>
              </Pressable>
            ) : visibleCardSummaries.length === 0 ? (
              <Text className="py-4 text-center text-sm text-slate-500 dark:text-slate-400">
                Nenhuma fatura {invoiceTab === 'open' ? 'aberta' : 'fechada'} para {monthLabel}.
              </Text>
            ) : (
              <View>
                {visibleCardSummaries
                  .slice(0, compact ? 2 : visibleCardSummaries.length)
                  .map(({ card, invoiceAmount, closingDate }) => {
                    const available =
                      creditLimitSummaries.find((item) => item.card.id === card.id)?.availableLimit ??
                      card.credit_limit;
                    const used = Math.max(0, card.credit_limit - available);
                    const usedPercentage =
                      card.credit_limit > 0 ? Math.min((used / card.credit_limit) * 100, 100) : 0;
                    return (
                      <Pressable
                        key={card.id}
                        onPress={() =>
                          router.push({
                            pathname: '/(app)/cards',
                            params: { cardId: card.id, openInvoices: '1' },
                          })
                        }
                        className="border-b border-slate-100 py-3 last:border-b-0 dark:border-slate-800"
                      >
                        <View className="flex-row items-center justify-between">
                          <View className="flex-1 flex-row items-center gap-3 pr-3">
                            <View
                              className="h-10 w-10 items-center justify-center rounded-full"
                              style={{ backgroundColor: `${card.color}20` }}
                            >
                              <CreditCard size={18} color={card.color} />
                            </View>
                            <View className="flex-1">
                              <Text
                                numberOfLines={1}
                                className="text-sm font-bold text-slate-900 dark:text-slate-100"
                              >
                                {card.name}
                              </Text>
                              <Text className="text-xs text-slate-500 dark:text-slate-400">
                                {closingDate
                                  ? `Fechamento ${closingDate}`
                                  : `Fecha dia ${card.closing_day}`}
                              </Text>
                            </View>
                          </View>
                          <View className="items-end">
                            <View className="flex-row items-center gap-2">
                              <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {displayMoney(invoiceAmount)}
                              </Text>
                              {available > 0 ? (
                                <Pressable
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    openTransactionModal({
                                      type: 'card_expense',
                                      cardId: card.id,
                                    });
                                  }}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Adicionar despesa no cartão ${card.name}`}
                                  className="h-10 w-10 items-center justify-center rounded-full bg-primary/10"
                                >
                                  <Plus size={18} color={colors.primary} />
                                </Pressable>
                              ) : null}
                            </View>
                            <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                              Fatura
                            </Text>
                          </View>
                        </View>
                        <View className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                          <AnimatedProgressBar percentage={usedPercentage} color="#8B5CF6" />
                        </View>
                        <Text className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                          {displayMoney(used)} usado · {displayMoney(available)} disponível
                        </Text>
                      </Pressable>
                    );
                  })}
                <View className="mt-2 flex-row items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                  <Text className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                    Total
                  </Text>
                  <Text className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {displayMoney(visibleInvoicesTotal)}
                  </Text>
                </View>
              </View>
            )}
          </Animated.View>
        );
      case 'monthly_balance':
        return (
          <Animated.View
            entering={FadeInDown.delay(60).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Balanço mensal"
              subtitle={monthLabel}
              Icon={Scale}
              iconColor={colors.primary}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() => router.push('/(app)/monthly-balance')}
            />
            {viewMode === 'savings' ? (
              <View className="rounded-2xl bg-background-light p-4 dark:bg-background-dark">
                <View className="flex-row items-end justify-between">
                  <View>
                    <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Economia da receita
                    </Text>
                    <Text
                      className="mt-1 text-3xl font-extrabold"
                      style={{
                        color:
                          monthlyTotals.income - monthlyTotals.expense >= 0
                            ? colors.income
                            : colors.expense,
                      }}
                    >
                      {monthlyTotals.income > 0
                        ? `${(
                            ((monthlyTotals.income - monthlyTotals.expense) /
                              monthlyTotals.income) *
                            100
                          ).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
                        : '0%'}
                    </Text>
                  </View>
                  <Text
                    className="text-sm font-bold"
                    style={{
                      color:
                        monthlyTotals.income - monthlyTotals.expense >= 0
                          ? colors.income
                          : colors.expense,
                    }}
                  >
                    {displayMoney(monthlyTotals.income - monthlyTotals.expense)}
                  </Text>
                </View>
                <View className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <AnimatedProgressBar
                    percentage={
                      monthlyTotals.income > 0
                        ? Math.max(
                            0,
                            Math.min(
                              ((monthlyTotals.income - monthlyTotals.expense) /
                                monthlyTotals.income) *
                                100,
                              100
                            )
                          )
                        : 0
                    }
                    color={
                      monthlyTotals.income >= monthlyTotals.expense
                        ? colors.income
                        : colors.expense
                    }
                  />
                </View>
                <Text className="mt-2 text-[10px] text-slate-500 dark:text-slate-400">
                  {displayMoney(monthlyTotals.income)} de receitas · {displayMoney(monthlyTotals.expense)} de despesas
                </Text>
              </View>
            ) : (
              <>
                <View className="mt-1 h-24 flex-row items-end justify-center gap-10 rounded-2xl bg-background-light px-6 pb-3 pt-2 dark:bg-background-dark">
                  {[
                    {
                      label: 'Receitas',
                      amount: monthlyTotals.income,
                      color: colors.income,
                    },
                    {
                      label: 'Despesas',
                      amount: monthlyTotals.expense,
                      color: colors.expense,
                    },
                  ].map((item) => {
                    const maxAmount = Math.max(
                      monthlyTotals.income,
                      monthlyTotals.expense,
                      1
                    );
                    const height = Math.max((item.amount / maxAmount) * 100, item.amount > 0 ? 6 : 0);
                    return (
                      <View key={item.label} className="h-full items-center justify-end">
                        <View className="h-14 w-9 items-center justify-end">
                          <View
                            className="w-full rounded-t-lg"
                            style={{ height: `${height}%`, backgroundColor: item.color }}
                          />
                        </View>
                        <Text className="mt-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          {item.label}
                        </Text>
                      </View>
                    );
                  })}
                </View>
                <Text
                  className="mb-3 text-2xl font-extrabold"
                  style={{
                    color:
                      monthlyTotals.income - monthlyTotals.expense >= 0
                        ? colors.income
                        : colors.expense,
                  }}
                >
                  {displayMoney(monthlyTotals.income - monthlyTotals.expense)}
                </Text>
                <View className="flex-row gap-3">
                  <View className="flex-1 rounded-2xl bg-income/10 p-3">
                    <Text className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                      Receitas
                    </Text>
                    <Text className="mt-1 text-base font-bold text-income">
                      {displayMoney(monthlyTotals.income)}
                    </Text>
                  </View>
                  <View className="flex-1 rounded-2xl bg-expense/10 p-3">
                    <Text className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                      Despesas
                    </Text>
                    <Text className="mt-1 text-base font-bold text-expense">
                      {displayMoney(monthlyTotals.expense)}
                    </Text>
                  </View>
                </View>
              </>
            )}
            {viewMode === 'detailed' ? (
              <Text className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Resultado líquido entre receitas e despesas do mês.
              </Text>
            ) : null}
          </Animated.View>
        );
      case 'expenses_by_category':
        return (
          <Animated.View
            entering={FadeInDown.delay(80).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Despesas por categoria"
              subtitle={monthLabel}
              Icon={Receipt}
              iconColor={colors.expense}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() => router.push('/(app)/charts')}
            />
            {expenseCategoryBreakdown.length === 0 ? (
              <Text className="py-2 text-sm text-slate-500 dark:text-slate-400">
                Nenhuma despesa neste mês.
              </Text>
            ) : viewMode === 'grid' ? (
              <View className="flex-row flex-wrap justify-between gap-y-3">
                {expenseCategoryBreakdown.slice(0, 4).map((item) => {
                  const CategoryIcon = getCategoryIcon(item.categoryIcon);
                  return (
                    <View
                      key={item.categoryId ?? 'uncategorized'}
                      className="w-[48%] rounded-2xl bg-background-light p-3 dark:bg-background-dark"
                    >
                      <View
                        className="h-9 w-9 items-center justify-center rounded-full"
                        style={{ backgroundColor: `${item.categoryColor}20` }}
                      >
                        {React.createElement(CategoryIcon, { size: 17, color: item.categoryColor })}
                      </View>
                      <Text
                        numberOfLines={1}
                        className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-300"
                      >
                        {item.categoryName}
                      </Text>
                      <Text className="mt-1 text-sm font-extrabold text-slate-900 dark:text-slate-100">
                        {displayMoney(item.totalAmount)}
                      </Text>
                      <Text className="text-[10px] text-slate-500 dark:text-slate-400">
                        {item.percentage.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View className="gap-3">
                {expenseCategoryBreakdown.slice(0, viewMode === 'top3' ? 3 : 5).map((item, index) => {
                  const CategoryIcon = getCategoryIcon(item.categoryIcon);
                  const largestAmount = expenseCategoryBreakdown[0]?.totalAmount ?? 0;
                  const barWidth =
                    largestAmount > 0 ? Math.min((item.totalAmount / largestAmount) * 100, 100) : 0;
                  return (
                    <View key={item.categoryId ?? 'uncategorized'}>
                      <View className="flex-row items-center">
                        {viewMode === 'top3' ? (
                          <Text className="mr-2 w-5 text-xs font-extrabold text-slate-400">
                            {index + 1}
                          </Text>
                        ) : null}
                        <View
                          style={{ backgroundColor: `${item.categoryColor}20` }}
                          className="mr-3 h-9 w-9 items-center justify-center rounded-full"
                        >
                          {React.createElement(CategoryIcon, { size: 17, color: item.categoryColor })}
                        </View>
                        <Text
                          numberOfLines={1}
                          className="flex-1 text-sm font-semibold text-slate-800 dark:text-slate-200"
                        >
                          {item.categoryName}
                        </Text>
                        <View className="items-end">
                          <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {displayMoney(item.totalAmount)}
                          </Text>
                          <Text className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.percentage.toLocaleString('pt-BR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                            %
                          </Text>
                        </View>
                      </View>
                      {viewMode === 'detailed' ? (
                        <View className="ml-12 mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                          <AnimatedProgressBar percentage={barWidth} color={colors.expense} />
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </Animated.View>
        );
      case 'planning':
        return (
          <Animated.View
            entering={FadeInDown.delay(100).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Planejamento mensal"
              subtitle={monthLabel}
              Icon={Target}
              iconColor={colors.income}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() => router.push('/(app)/(tabs)/planning')}
            />
              {monthlyBudgetProgress && monthlyBudgetProgress.budgets.length > 0 ? (
                viewMode === 'floating' ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    snapToInterval={244}
                    decelerationRate="fast"
                    contentContainerStyle={{ gap: 12, paddingRight: 4 }}
                  >
                    {monthlyBudgetProgress.budgets.map((item) => {
                      const CategoryIcon = getCategoryIcon(item.category.icon);
                      const paidWidth =
                        item.limitAmount > 0
                          ? Math.min((item.paidAmount / item.limitAmount) * 100, 100)
                          : 0;
                      const pendingWidth =
                        item.limitAmount > 0
                          ? Math.max(
                              0,
                              Math.min(
                                (item.plannedOrPendingAmount / item.limitAmount) * 100,
                                100 - paidWidth
                              )
                            )
                          : 0;
                      const allowance = calculateSpendingGoalAllowance(
                        yearMonthKey,
                        item.limitAmount,
                        item.totalSpent,
                        spendingGoal?.frequency ?? 'weekly'
                      );
                      return (
                        <View
                          key={item.budget.id}
                          className="w-[232px] rounded-2xl bg-background-light p-4 dark:bg-background-dark"
                        >
                          <View className="flex-row items-center">
                            <View
                              className="mr-2 h-9 w-9 items-center justify-center rounded-full"
                              style={{ backgroundColor: `${item.category.color}20` }}
                            >
                              {React.createElement(CategoryIcon, {
                                size: 17,
                                color: item.category.color,
                              })}
                            </View>
                            <Text
                              numberOfLines={1}
                              className="flex-1 text-sm font-bold text-slate-900 dark:text-slate-100"
                            >
                              {item.category.name}
                            </Text>
                          </View>
                          <Text className="mt-4 text-[10px] text-slate-500 dark:text-slate-400">
                            Gasto vs. planejado
                          </Text>
                          <Text className="mt-0.5 text-sm font-extrabold text-slate-900 dark:text-slate-100">
                            {displayMoney(item.totalSpent)} / {displayMoney(item.limitAmount)}
                          </Text>
                          <View className="mt-2 h-2 flex-row overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                            <AnimatedProgressBar
                              percentage={paidWidth}
                              color="#047857"
                              className="h-full"
                            />
                            <AnimatedProgressBar
                              percentage={pendingWidth}
                              color="#6EE7B7"
                              className="h-full"
                            />
                          </View>
                          <View className="mt-3 flex-row items-center justify-between">
                            <Text className="text-[10px] text-slate-500 dark:text-slate-400">
                              Restante
                            </Text>
                            <Text
                              className="text-xs font-bold"
                              style={{ color: item.remaining < 0 ? colors.expense : colors.income }}
                            >
                              {displayMoney(item.remaining)}
                            </Text>
                          </View>
                          <Text className="mt-2 text-[10px] font-semibold text-primary">
                            {spendingGoal?.frequency === 'daily'
                              ? `${displayMoney(allowance.availablePerDay)} disponível/dia`
                              : `${displayMoney(allowance.availablePerWeek)} disponível/semana`}
                          </Text>
                        </View>
                      );
                    })}
                  </ScrollView>
                ) : viewMode === 'consolidated' ? (
                  <View className="rounded-2xl bg-background-light p-4 dark:bg-background-dark">
                    <View className="flex-row items-end justify-between">
                      <View>
                        <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Restante no mês
                        </Text>
                        <Text
                          className="mt-1 text-2xl font-extrabold"
                          style={{
                            color:
                              monthlyBudgetProgress.totalRemaining < 0
                                ? colors.expense
                                : colors.income,
                          }}
                        >
                          {displayMoney(monthlyBudgetProgress.totalRemaining)}
                        </Text>
                      </View>
                      <Text className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
                        {Math.round(monthlyBudgetProgress.percentage)}% comprometido
                      </Text>
                    </View>
                    <View className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <AnimatedProgressBar
                        percentage={monthlyBudgetProgress.percentage}
                        color={monthlyBudgetProgress.percentage > 100 ? colors.expense : '#16A34A'}
                      />
                    </View>
                    <View className="mt-4 rounded-xl bg-card-light p-3 dark:bg-card-dark">
                      <Text className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        Meta {spendingGoal?.frequency === 'daily' ? 'diária' : 'semanal'} ·{' '}
                        {spendingGoalTarget?.category.name ?? 'Orçamento total'}
                      </Text>
                      <Text className="mt-1 text-base font-extrabold text-primary">
                        {displayMoney(spendingGoalAllowance.availableAmount)}
                        {spendingGoal?.frequency === 'daily' ? ' / dia' : ' / semana'}
                      </Text>
                      <Text className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        Base planejada{' '}
                        {displayMoney(
                          spendingGoal?.frequency === 'daily'
                            ? spendingGoalBudget /
                                Math.max(1, spendingGoalAllowance.daysInMonth)
                            : spendingGoalAllowance.plannedPerWeek
                        )}
                        {spendingGoal?.frequency === 'daily' ? ' / dia' : ' / semana'}
                      </Text>
                    </View>
                  </View>
                ) : compact ? (
                  <>
                    <View className="mb-2 flex-row items-center justify-between">
                      <Text className="text-[13px] text-slate-500 dark:text-slate-400">
                        Restam
                      </Text>
                      <Text
                        className="text-xs font-bold"
                        style={{
                          color:
                            monthlyBudgetProgress.totalRemaining < 0
                              ? colors.expense
                              : colors.textMuted,
                        }}
                      >
                        {Math.round(monthlyBudgetProgress.percentage)}%
                      </Text>
                    </View>
                    <View className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                      <AnimatedProgressBar
                        percentage={monthlyBudgetProgress.percentage}
                        color={monthlyBudgetProgress.percentage > 100 ? colors.expense : '#16A34A'}
                      />
                    </View>
                    <Text
                      className="mt-2 text-xl font-extrabold"
                      style={{
                        color:
                          monthlyBudgetProgress.totalRemaining < 0 ? colors.expense : colors.text,
                      }}
                    >
                      {displayMoney(monthlyBudgetProgress.totalRemaining)}
                    </Text>
                  </>
                ) : (
                  <View className="flex-row gap-4">
                    <View className="flex-1">
                      <Text className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
                        Planejado
                      </Text>
                      <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                        {displayMoney(monthlyBudgetProgress.totalLimit)}
                      </Text>
                      <Text className="mt-2 text-[13px] font-medium text-slate-500 dark:text-slate-400">
                        Utilizado
                      </Text>
                      <Text className="text-base font-bold text-slate-900 dark:text-slate-100">
                        {displayMoney(monthlyBudgetProgress.totalSpent)}
                      </Text>
                      <View className="mt-3 h-2 flex-row overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                        <AnimatedProgressBar
                          percentage={
                            monthlyBudgetProgress.totalLimit > 0
                              ? Math.min(
                                  (monthlyBudgetProgress.totalPaid /
                                    monthlyBudgetProgress.totalLimit) *
                                    100,
                                  100
                                )
                              : 0
                          }
                          color="#16A34A"
                          className="h-full"
                        />
                        <AnimatedProgressBar
                          percentage={
                            monthlyBudgetProgress.totalLimit > 0
                              ? Math.min(
                                  (monthlyBudgetProgress.totalPending /
                                    monthlyBudgetProgress.totalLimit) *
                                    100,
                                  Math.max(
                                    100 -
                                      (monthlyBudgetProgress.totalPaid /
                                        monthlyBudgetProgress.totalLimit) *
                                        100,
                                    0
                                  )
                                )
                              : 0
                          }
                          color="#86EFAC"
                          className="h-full"
                        />
                      </View>
                      <Text className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        Restam{' '}
                        <Text
                          className="font-bold"
                          style={{
                            color:
                              monthlyBudgetProgress.totalRemaining < 0
                                ? colors.expense
                                : colors.text,
                          }}
                        >
                          {displayMoney(monthlyBudgetProgress.totalRemaining)}
                        </Text>
                      </Text>
                    </View>
                    <View className="flex-1 border-l border-slate-100 pl-4 dark:border-slate-700">
                      <Text className="mb-1 text-[13px] font-bold text-slate-600 dark:text-slate-300">
                        Por categoria
                      </Text>
                      {monthlyBudgetProgress.budgets.slice(0, 4).map((item) => (
                        <View
                          key={item.budget.id}
                          className="flex-row items-center justify-between gap-2 py-1.5"
                        >
                          <Text
                            numberOfLines={1}
                            className="flex-1 text-xs text-slate-600 dark:text-slate-300"
                          >
                            {item.category.name}
                          </Text>
                          <Text className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {displayMoney(item.totalSpent)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                )
              ) : (
                <Text className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                  Defina orçamentos por categoria e acompanhe quanto ainda pode gastar.
                </Text>
              )}
          </Animated.View>
        );
      case 'goals':
        return (
          <Animated.View
            entering={FadeInDown.delay(110).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Objetivos"
              Icon={Target}
              iconColor={colors.primary}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() => router.push('/(app)/goals')}
            />
              {goals.length === 0 ? (
                <Text className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                  Crie um objetivo e acompanhe seu progresso nesta tela.
                </Text>
              ) : viewMode === 'carousel' ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={244}
                  decelerationRate="fast"
                  contentContainerStyle={{ gap: 12, paddingRight: 4 }}
                >
                  {goals.filter((goal) => goal.status !== 'completed').slice(0, 6).map((goal) => {
                    const percentage =
                      goal.target_amount > 0
                        ? Math.min((goal.current_amount / goal.target_amount) * 100, 100)
                        : 0;
                    const GoalIcon = getCategoryIcon(goal.icon);
                    const openGoal = () =>
                      router.push({
                        pathname: '/(app)/goals',
                        params: { goalId: goal.id },
                      });
                    const openGoalDeposit = () =>
                      router.push({
                        pathname: '/(app)/goals',
                        params: { goalId: goal.id, initialAction: 'deposit' },
                      });
                    return (
                      <View
                        key={goal.id}
                        className="w-[232px] rounded-2xl bg-background-light p-4 dark:bg-background-dark"
                      >
                        <View className="flex-row items-center">
                          <View
                            className="mr-2 h-9 w-9 items-center justify-center rounded-full"
                            style={{ backgroundColor: `${goal.color}20` }}
                          >
                            {React.createElement(GoalIcon, { size: 17, color: goal.color })}
                          </View>
                          <Text
                            numberOfLines={1}
                            className="flex-1 text-sm font-bold text-slate-900 dark:text-slate-100"
                          >
                            {goal.name}
                          </Text>
                        </View>
                        <View className="mt-4 flex-row items-center justify-between">
                          <Text className="text-[10px] text-slate-500 dark:text-slate-400">
                            {displayMoney(goal.current_amount)} guardados
                          </Text>
                          <Text className="text-xs font-extrabold" style={{ color: goal.color }}>
                            {Math.round(percentage)}%
                          </Text>
                        </View>
                        <View className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <AnimatedProgressBar percentage={percentage} color={goal.color} />
                        </View>
                        <Text className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                          Meta {displayMoney(goal.target_amount)}
                        </Text>
                        <View className="mt-3 flex-row gap-2">
                          <Pressable
                            onPress={openGoalDeposit}
                            className="h-10 flex-1 items-center justify-center rounded-xl bg-primary px-2 py-2"
                          >
                            <Text className="text-[10px] font-bold text-white">+ Guardar</Text>
                          </Pressable>
                          <Pressable
                            onPress={openGoal}
                            className="flex-1 items-center rounded-xl bg-slate-200 px-2 py-2 dark:bg-slate-700"
                          >
                            <Text className="text-[10px] font-bold text-slate-700 dark:text-slate-200">
                              Ajustar
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </ScrollView>
              ) : (
                <View className="gap-4">
                  {goals.slice(0, compact ? 1 : 2).map((goal) => {
                    const percentage =
                      goal.target_amount > 0
                        ? Math.min((goal.current_amount / goal.target_amount) * 100, 100)
                        : 0;
                    return (
                      <View key={goal.id}>
                        <View className="mb-2 flex-row items-center justify-between">
                          <Text
                            numberOfLines={1}
                            className="flex-1 pr-3 text-sm font-semibold text-slate-800 dark:text-slate-200"
                          >
                            {goal.name}
                          </Text>
                          <Text className="text-xs font-bold" style={{ color: goal.color }}>
                            {Math.round(percentage)}%
                          </Text>
                        </View>
                        <View className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                          <AnimatedProgressBar percentage={percentage} color={goal.color} />
                        </View>
                        <Text className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                          {displayMoney(goal.current_amount)} de {displayMoney(goal.target_amount)}
                        </Text>
                        <Pressable
                          onPress={() =>
                            router.push({
                              pathname: '/(app)/goals',
                              params: { goalId: goal.id, initialAction: 'deposit' },
                            })
                          }
                          className="mt-3 h-10 items-center justify-center rounded-xl bg-primary/10"
                          accessibilityRole="button"
                          accessibilityLabel={`Guardar dinheiro no objetivo ${goal.name}`}
                        >
                          <Text className="text-xs font-extrabold text-primary">+ Guardar</Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              )}
          </Animated.View>
        );
      case 'spending_goal': {
        const targetBudget = spendingGoal?.target_category_id
          ? monthlyBudgetProgress?.budgets.find(
              (item) => item.category.id === spendingGoal.target_category_id
            ) ?? null
          : null;
        const targetLimit = spendingGoal?.target_category_id
          ? targetBudget?.limitAmount ?? 0
          : monthlyBudgetProgress?.totalLimit ?? 0;
        const targetSpent = spendingGoal?.target_category_id
          ? targetBudget?.totalSpent ?? 0
          : monthlyBudgetProgress?.totalSpent ?? 0;
        const dailyMap: Record<string, number> = {};
        for (const transaction of transactions) {
          if (
            transaction.type !== 'expense'
          ) continue;
          if (
            spendingGoal?.target_category_id &&
            transaction.category_id !== spendingGoal.target_category_id
          ) continue;
          const day = transaction.transaction_date.slice(8, 10);
          dailyMap[day] = (dailyMap[day] ?? 0) + Math.abs(transaction.amount);
        }
        // Compras no cartão seguem o mesmo critério do planejamento (fatura vs compra).
        for (const item of cardTransactions) {
          if (
            spendingGoal?.target_category_id &&
            item.category_id !== spendingGoal.target_category_id
          ) continue;
          if (planningMode === 'invoice_date') {
            if (
              item.invoice_reference_month &&
              item.invoice_reference_month.slice(0, 7) !== yearMonthKey
            ) continue;
          } else if (item.purchase_date.slice(0, 7) !== yearMonthKey) {
            continue;
          }
          const rawDay = Number(item.purchase_date.slice(8, 10)) || 1;
          const day = String(Math.min(Math.max(rawDay, 1), daysInMonth)).padStart(2, '0');
          dailyMap[day] = (dailyMap[day] ?? 0) + Number(item.amount ?? 0);
        }
        const weeks = buildMonthlyCalendarWeeks(
          yearMonthKey,
          targetLimit,
          dailyMap
        );
        const currentWeek =
          weeks.find((week) => week.isCurrentWeek) ?? weeks[0] ?? null;
        return (
          <Animated.View
            entering={FadeInDown.delay(115).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Meta de gastos"
              subtitle={targetBudget?.category.name}
              Icon={Target}
              iconColor={colors.primary}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() => router.push('/(app)/(tabs)/planning')}
            />
            <Text className="mb-3 rounded-full bg-primary/10 px-2.5 py-1 text-center text-xs font-extrabold text-primary">
              {spendingGoal?.frequency === 'daily'
                ? 'Diária'
                : `Semanal (${weeks.length} sem. no mês)`}
            </Text>
            <View className="rounded-2xl bg-background-light p-4 dark:bg-background-dark">
              <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {spendingGoal?.frequency === 'daily'
                  ? 'Disponível por dia'
                  : 'Disponível nesta semana'}
              </Text>
              <Text className="mt-1 text-2xl font-extrabold text-primary">
                {displayMoney(
                  spendingGoal?.frequency === 'daily'
                    ? calculateSpendingGoalAllowance(
                        yearMonthKey,
                        targetLimit,
                        targetSpent,
                        'daily'
                      ).availableAmount
                    : currentWeek?.availableAmount ?? 0
                )}
              </Text>
              {spendingGoal?.frequency === 'weekly' ? (
                <Text className="mt-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Base desta semana: {displayMoney(currentWeek?.plannedAmount ?? 0)}
                </Text>
              ) : null}
            </View>
            {spendingGoal?.frequency === 'weekly' ? (
              <View className="mt-3 gap-2">
                {weeks.map((week) => (
                  <View
                    key={week.weekNumber}
                    className={`flex-row items-center rounded-xl px-3 py-2.5 ${
                      week.isCurrentWeek
                        ? 'bg-primary/10'
                        : 'bg-background-light dark:bg-background-dark'
                    }`}
                  >
                    <Text
                      className="flex-1 pr-2 text-xs font-semibold text-slate-600 dark:text-slate-300"
                    >
                      Semana {week.weekNumber} · {week.rangeLabel}
                    </Text>
                    <Text
                      className={`text-xs font-extrabold ${
                        week.availableAmount < 0
                          ? 'text-expense'
                          : week.isCurrentWeek
                            ? 'text-primary'
                            : 'text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {displayMoney(week.availableAmount)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Animated.View>
        );
      }
      case 'recent_transactions':
        return (
          <Animated.View
            entering={FadeInDown.delay(120).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Últimas movimentações"
              subtitle={monthLabel}
              Icon={Receipt}
              iconColor={colors.primary}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() => router.push('/(app)/(tabs)/transactions')}
            />
            {transactions.length === 0 ? (
              <View className="items-center rounded-2xl bg-background-light px-4 py-6 dark:bg-background-dark">
                <View className="mb-2 h-11 w-11 items-center justify-center rounded-full bg-primary/10">
                  <Sparkles size={20} color={colors.primaryLight} />
                </View>
                <Text className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Sem lançamentos neste mês
                </Text>
                <Text className="mt-1 text-center text-xs leading-4 text-slate-500 dark:text-slate-400">
                  Suas movimentações de {monthLabel.toLowerCase()} aparecerão aqui.
                </Text>
              </View>
            ) : (
              <View className="gap-3">
                {transactions.slice(0, compact ? 3 : 6).map((transaction) => {
                  const isIncome = transaction.type === 'income';
                  const isExpense = transaction.type === 'expense';
                  const amountColor = isIncome
                    ? 'text-income'
                    : isExpense
                      ? 'text-expense'
                      : 'text-slate-700 dark:text-slate-300';
                  return (
                    <View
                      key={transaction.id}
                      className="flex-row items-center justify-between rounded-2xl bg-background-light p-3.5 dark:bg-background-dark"
                    >
                      <View className="flex-1 pr-3">
                        <Text
                          numberOfLines={1}
                          className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                        >
                          {transaction.description}
                        </Text>
                        <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {formatShortDate(transaction.transaction_date)} •{' '}
                          {transaction.is_paid ? 'Efetivado' : 'Previsto'}
                        </Text>
                      </View>
                      <Text className={`text-sm font-bold ${amountColor}`}>
                        {hideBalances
                          ? 'R$ •••••'
                          : `${isIncome ? '+' : isExpense ? '-' : ''}${formatCurrencyBRL(
                              Math.abs(transaction.amount)
                            )}`}
                      </Text>
                    </View>
                  );
                })}
              </View>
            )}
          </Animated.View>
        );
      case 'pending_bills':
        return (
          <Animated.View
            entering={FadeInDown.delay(140).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Contas pendentes"
              subtitle={monthLabel}
              Icon={Clock3}
              iconColor={colors.expense}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() =>
                router.push(`/(app)/(tabs)/transactions?type=expense&month=${yearMonthKey}`)
              }
            />
            {pendingBills.length === 0 ? (
              <Text className="text-[13px] text-slate-500 dark:text-slate-400">
                Nenhuma despesa pendente neste mês.
              </Text>
            ) : (
              <>
                <Text className="mb-2 text-xl font-extrabold text-expense">
                  {displayMoney(
                    pendingBills.reduce((total, transaction) => total + Math.abs(transaction.amount), 0)
                  )}
                </Text>
                {pendingBills.slice(0, compact ? 2 : 4).map((transaction) => (
                  <View
                    key={transaction.id}
                    className="min-h-[52px] flex-row items-center justify-between border-t border-slate-100 py-2 dark:border-slate-700"
                  >
                    <View className="flex-1 pr-3">
                      <Text
                        numberOfLines={1}
                        className="text-[15px] font-semibold text-slate-900 dark:text-slate-100"
                      >
                        {transaction.description}
                      </Text>
                      <Text className="text-[13px] text-slate-500 dark:text-slate-400">
                        {formatShortDate(transaction.transaction_date)}
                      </Text>
                    </View>
                    <Text className="text-sm font-bold text-expense">
                      {displayMoney(Math.abs(transaction.amount))}
                    </Text>
                  </View>
                ))}
              </>
            )}
          </Animated.View>
        );
      case 'credit_limit_overview':
        return (
          <Animated.View
            entering={FadeInDown.delay(160).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Limite disponível"
              subtitle="Cartões de crédito"
              Icon={CreditCard}
              iconColor="#7C3AED"
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() => router.push('/(app)/cards')}
            />
            {creditLimitSummaries.length === 0 ? (
              <Text className="text-[13px] text-slate-500 dark:text-slate-400">
                Cadastre um cartão para acompanhar seu limite disponível.
              </Text>
            ) : (
              <View className="gap-4">
                {creditLimitSummaries.slice(0, compact ? 2 : 5).map(({ card, availableLimit }) => {
                  const usedLimit = Math.max(card.credit_limit - availableLimit, 0);
                  const usedPercentage =
                    card.credit_limit > 0
                      ? Math.min((usedLimit / card.credit_limit) * 100, 100)
                      : 0;
                  return (
                    <View key={card.id}>
                      <View className="mb-1.5 flex-row items-center justify-between">
                        <Text
                          numberOfLines={1}
                          className="flex-1 pr-2 text-[15px] font-semibold text-slate-900 dark:text-slate-100"
                        >
                          {card.name}
                        </Text>
                        <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {displayMoney(availableLimit)}
                        </Text>
                      </View>
                      <View className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                        <AnimatedProgressBar percentage={usedPercentage} color="#8B5CF6" />
                      </View>
                      {!compact ? (
                        <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Disponível de {displayMoney(card.credit_limit)}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </Animated.View>
        );
      case 'daily_average':
        return (
          <Animated.View
            entering={FadeInDown.delay(180).duration(260)}
            className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
            style={{ borderWidth: 1, borderColor: colors.border }}
          >
            <HomeCardHeader
              title="Média diária"
              subtitle={monthLabel}
              Icon={Activity}
              iconColor={colors.primary}
              viewMode={viewMode}
              onToggleViewMode={onToggleViewMode}
              onPressTitle={() =>
                router.push(`/(app)/(tabs)/transactions?type=expense&month=${yearMonthKey}`)
              }
            />
            <Text className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              {displayMoney(dailyAverage)}
            </Text>
            {!compact ? (
              <Text className="mt-1 text-[13px] text-slate-500 dark:text-slate-400">
                Média das despesas distribuídas pelos {daysInMonth} dias de {monthLabel}.
              </Text>
            ) : null}
          </Animated.View>
        );
    }
  }

  return (
    <View className="flex-1 bg-primary">
      <Animated.ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 108 }}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void handleRefresh()}
            tintColor="#FFFFFF"
            colors={[colors.primary]}
          />
        }
      >
        <View
          className="rounded-b-[28px] bg-primary pb-14 shadow-md"
        >
          <MobillsHeader
            initials={initials}
            monthLabel={monthLabel}
            topPadding={Math.max(insets.top, 24) + 12}
            hideBalances={hideBalances}
            showBalanceToggle={false}
            onPressAvatar={() => router.push('/(app)/profile')}
            onPrevMonth={handlePrevMonth}
            onNextMonth={handleNextMonth}
            onToggleHideBalances={() => void handleToggleHideBalances()}
            onPressSettingsIcon={() => router.push('/(app)/settings')}
          />
          <View className="items-center px-5 pt-1">
            <View className="flex-row items-center gap-1">
              <Text className="text-xs font-semibold uppercase tracking-wider text-white/75">
                Saldo em contas
              </Text>
              <Pressable
                onPress={() => void handleToggleHideBalances()}
                accessibilityLabel={hideBalances ? 'Exibir saldos' : 'Ocultar saldos'}
                className="h-7 w-7 items-center justify-center rounded-full active:opacity-70"
              >
                {hideBalances ? (
                  <EyeOff size={16} color="#FFFFFF" />
                ) : (
                  <Eye size={16} color="#FFFFFF" />
                )}
              </Pressable>
            </View>
            <Animated.Text
              key={`home-balance-${hideBalances}-${totalBalance}`}
              entering={FadeIn.duration(180)}
              className="mt-1 text-center text-3xl font-extrabold text-white"
            >
              {displayMoney(totalBalance)}
            </Animated.Text>
            <View className="mt-4 w-full flex-row items-stretch">
              <Pressable
                onPress={() =>
                  router.push(
                    `/(app)/(tabs)/transactions?type=income&month=${yearMonthKey}`
                  )
                }
                accessibilityRole="button"
                accessibilityLabel={`Ver receitas de ${monthLabel}`}
                className="flex-1 items-center justify-center rounded-2xl py-2 active:scale-95"
              >
                <View className="mb-1 h-9 w-9 items-center justify-center rounded-full bg-income">
                  <ArrowUp size={18} color="#FFFFFF" strokeWidth={2.5} />
                </View>
                <Text className="text-[13px] font-medium text-white/75">Receitas</Text>
                <Text className="mt-0.5 text-base font-bold text-white" numberOfLines={1}>
                  {displayMoney(monthlyTotals.income)}
                </Text>
              </Pressable>
              <View className="my-2 w-px bg-white/20" />
              <Pressable
                onPress={() =>
                  router.push(
                    `/(app)/(tabs)/transactions?type=expense&month=${yearMonthKey}`
                  )
                }
                accessibilityRole="button"
                accessibilityLabel={`Ver despesas de ${monthLabel}`}
                className="flex-1 items-center justify-center rounded-2xl py-2 active:scale-95"
              >
                <View className="mb-1 h-9 w-9 items-center justify-center rounded-full bg-expense">
                  <ArrowDown size={18} color="#FFFFFF" strokeWidth={2.5} />
                </View>
                <Text className="text-[13px] font-medium text-white/75">Despesas</Text>
                <Text className="mt-0.5 text-base font-bold text-white" numberOfLines={1}>
                  {displayMoney(monthlyTotals.expense)}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>

        <View className="-mt-9 rounded-t-[28px] bg-background-light px-5 pt-5 dark:bg-background-dark">
          {isLoading && accounts.length === 0 && transactions.length === 0 ? (
            <HomeSkeletonCards colors={colors} />
          ) : (
            orderedHomeCards.map((item) => (
              <React.Fragment key={item.key}>{renderHomeCard(item.key)}</React.Fragment>
            ))
          )}
          <Pressable
            onPress={() => router.push('/(app)/home-cards')}
            accessibilityRole="button"
            accessibilityLabel="Gerenciar tela inicial"
            className="mb-5 items-center rounded-2xl py-3 active:opacity-70"
          >
            <Text className="text-xs font-extrabold tracking-wider text-primary">
              GERENCIAR TELA INICIAL
            </Text>
          </Pressable>
        </View>
      </Animated.ScrollView>
    </View>
  );
}

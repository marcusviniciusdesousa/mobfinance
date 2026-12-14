import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOnDataChangedWhenFocused } from '@/services/dataRefresh';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, {
  FadeInDown,
  SlideInDown,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  Plus,
  Target,
  Trash2,
} from 'lucide-react-native';
import { supabase } from '@/services/supabase';
import {
  copyBudgetMonth,
  copyPreviousMonthBudgets,
  createCategory,
  deleteBudget,
  deleteBudgetMonth,
  fetchAllPaginated,
  getBudgetMonthsByUser,
  getCategoriesByUser,
  getCreditCardTransactionsByMonth,
  getMonthlyBudgetTotal,
  getMonthlyBudgetsWithProgress,
  getPlanningSpendingGoal,
  getProfile,
  getTransactionsByMonth,
  updatePlanningCreditCardMode,
  updatePlanningSpendingGoal,
  upsertBudget,
  type EnrichedCreditCardTransaction,
} from '@/services/supabaseRepository';
import {
  CalculatorAmountField,
  CalculatorScrollView,
  CustomCalculatorKeyboard,
} from '@/components/common/CustomCalculatorKeyboard';
import { useConfirm, useToast } from '@/components/common/FeedbackProvider';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type {
  Category,
  PlanningCreditCardMode,
  Transaction,
} from '@/types/database';
import { getCategoryIcon } from '@/constants/categoryIcons';
import {
  buildBudgetProgress,
  type BudgetCategoryProgress,
  type MonthlyBudgetsWithProgress,
} from '@/utils/budgetProgress';
import {
  buildMonthlyCalendarWeeks,
  calculateSpendingGoalAllowance,
  type CalendarWeekBreakdown,
  type SpendingGoalDeficitStrategy,
  type SpendingGoalFrequency,
  type SpendingGoalSurplusStrategy,
} from '@/utils/planningSpendingGoal';
import {
  numberToCurrencyMaskBRL,
  parseCurrencyMaskBRL,
} from '@/utils/currencyMask';

type BudgetCreditCardMode = PlanningCreditCardMode;

interface BudgetMonthSummary {
  referenceMonth: string;
}

interface PlanningSpendingGoalView {
  frequency: SpendingGoalFrequency;
  target_category_id: string | null;
  surplus_strategy: SpendingGoalSurplusStrategy;
  deficit_strategy: SpendingGoalDeficitStrategy;
}

const EMPTY_PROGRESS: MonthlyBudgetsWithProgress = {
  budgets: [],
  totalLimit: 0,
  totalPaid: 0,
  totalPending: 0,
  totalSpent: 0,
  totalRemaining: 0,
  percentage: 0,
  dailyAvailable: 0,
};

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

function getYearMonth(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatCurrencyBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatTargetWeeksLabel(weeks: number[], withPreposition: 'a' | 'na'): string {
  if (weeks.length === 0) return '';
  if (weeks.length === 1) {
    return `${withPreposition === 'a' ? 'a ' : 'na '}Semana ${weeks[0]}`;
  }
  const rangeText =
    weeks.length === 2
      ? `Semanas ${weeks[0]} e ${weeks[1]}`
      : `Semanas ${weeks[0]} a ${weeks[weeks.length - 1]}`;
  return `${withPreposition === 'a' ? 'as ' : 'nas '}${rangeText}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export default function PlanningScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { showToast } = useToast();
  const confirm = useConfirm();

  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [progress, setProgress] = useState(EMPTY_PROGRESS);
  const [categories, setCategories] = useState<Category[]>([]);
  const [plannedMonths, setPlannedMonths] = useState<BudgetMonthSummary[]>([]);
  const [monthlyTotal, setMonthlyTotal] = useState<number | null>(null);
  const [ccMode, setCcMode] = useState<BudgetCreditCardMode>('invoice_date');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetCategoryProgress | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [copyPickerVisible, setCopyPickerVisible] = useState(false);
  const [spendingGoal, setSpendingGoal] = useState<PlanningSpendingGoalView | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const loadSeqRef = useRef(0);
  const [monthlyTransactions, setMonthlyTransactions] = useState<Transaction[]>([]);
  const [monthlyCardTransactions, setMonthlyCardTransactions] = useState<
    EnrichedCreditCardTransaction[]
  >([]);

  const yearMonth = useMemo(() => getYearMonth(selectedDate), [selectedDate]);

  const loadPlanning = useCallback(
    async (options?: { silent?: boolean }) => {
      const seq = ++loadSeqRef.current;
      if (!userId) {
        setProgress(EMPTY_PROGRESS);
        setCategories([]);
        setPlannedMonths([]);
        setMonthlyTotal(null);
        setSpendingGoal(null);
        setMonthlyTransactions([]);
        setMonthlyCardTransactions([]);
        setIsLoading(false);
        return;
      }
      if (!options?.silent) setIsLoading(true);
      setLoadError(null);
      try {
        const profile = await getProfile(userId);
        const mode: BudgetCreditCardMode =
          profile?.planning_cc_mode === 'purchase_date' ? 'purchase_date' : 'invoice_date';
        const referenceMonth = `${yearMonth}-01`;

        const fetchCardTransactionsForMode = async (): Promise<
          EnrichedCreditCardTransaction[]
        > => {
          if (mode === 'purchase_date') {
            return getCreditCardTransactionsByMonth(userId, yearMonth);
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
            'loadPlanning.invoiceCardTransactions'
          );
          return rows.map((row) => ({
            ...row,
            invoice_reference_month: referenceMonth,
          }));
        };

        const [
          expenseCategories,
          budgetMonths,
          budgetTotal,
          budgetItems,
          goalConfig,
          monthTransactions,
          monthCardTransactions,
        ] = await Promise.all([
          getCategoriesByUser(userId, 'expense'),
          getBudgetMonthsByUser(userId),
          getMonthlyBudgetTotal(userId, yearMonth),
          getMonthlyBudgetsWithProgress(userId, yearMonth, mode),
          getPlanningSpendingGoal(userId),
          getTransactionsByMonth(userId, yearMonth),
          fetchCardTransactionsForMode(),
        ]);

        if (seq !== loadSeqRef.current) return;

        const sortedCategories = [...expenseCategories].sort((a, b) =>
          a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
        );

        setCcMode(mode);
        setCategories(sortedCategories);
        setPlannedMonths(budgetMonths.map((refMonth) => ({ referenceMonth: refMonth })));
        setMonthlyTotal(budgetTotal > 0 ? budgetTotal : null);
        setMonthlyTransactions(monthTransactions);
        setMonthlyCardTransactions(monthCardTransactions);
        setProgress(buildBudgetProgress(budgetItems, monthTransactions, yearMonth));
        setSpendingGoal({
          frequency: goalConfig.frequency,
          target_category_id: goalConfig.targetCategoryId,
          surplus_strategy: goalConfig.surplusStrategy,
          deficit_strategy: goalConfig.deficitStrategy,
        });
      } catch (error) {
        if (seq !== loadSeqRef.current) return;
        const message = errorMessage(error, 'Não foi possível carregar o planejamento.');
        setLoadError(message);
        setProgress(EMPTY_PROGRESS);
        showToast({ type: 'error', title: 'Erro ao carregar planejamento', message });
      } finally {
        if (seq === loadSeqRef.current) setIsLoading(false);
      }
    },
    [showToast, userId, yearMonth]
  );

  useFocusEffect(
    useCallback(() => {
      void loadPlanning();
    }, [loadPlanning])
  );

  useOnDataChangedWhenFocused(() => {
    void loadPlanning();
  });

  useEffect(() => {
    if (!menuVisible && !editorVisible && !copyPickerVisible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSubmitting) return true;
      if (copyPickerVisible) {
        setCopyPickerVisible(false);
      } else if (editorVisible) {
        setEditorVisible(false);
      } else {
        setMenuVisible(false);
      }
      return true;
    });
    return () => subscription.remove();
  }, [copyPickerVisible, editorVisible, isSubmitting, menuVisible]);

  const existingBudgetCategoryIds = useMemo(
    () => new Set(progress.budgets.map((item) => item.category.id)),
    [progress.budgets]
  );

  const monthTitle = `${MONTH_NAMES_PT[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
  const progressWidth = Math.min(Math.max(progress.percentage, 0), 100);
  const paidWidth =
    progress.totalLimit > 0
      ? Math.min((progress.totalPaid / progress.totalLimit) * 100, progressWidth)
      : 0;
  const pendingWidth =
    progress.totalLimit > 0
      ? Math.max(
          0,
          Math.min((progress.totalPending / progress.totalLimit) * 100, progressWidth - paidWidth)
        )
      : 0;
  const hasPlanning = progress.budgets.length > 0 || monthlyTotal !== null;
  const selectedGoalCategory = spendingGoal?.target_category_id
    ? categories.find((category) => category.id === spendingGoal.target_category_id) ?? null
    : null;
  const spendingGoalTarget = spendingGoal?.target_category_id
    ? progress.budgets.find((item) => item.category.id === spendingGoal.target_category_id)
    : null;
  const spendingGoalBudget = spendingGoal?.target_category_id
    ? spendingGoalTarget?.limitAmount ?? 0
    : progress.totalLimit;
  const spendingGoalSpent = spendingGoal?.target_category_id
    ? spendingGoalTarget?.totalSpent ?? 0
    : progress.totalSpent;
  const spendingGoalFrequency = spendingGoal?.frequency ?? 'weekly';
  const surplusStrategy: SpendingGoalSurplusStrategy =
    spendingGoal?.surplus_strategy ?? 'next_week';
  const deficitStrategy: SpendingGoalDeficitStrategy =
    spendingGoal?.deficit_strategy ?? 'next_week';

  const spendingGoalAllowance = calculateSpendingGoalAllowance(
    yearMonth,
    spendingGoalBudget,
    spendingGoalSpent,
    spendingGoalFrequency
  );
  const daysInSelectedMonth = useMemo(() => {
    const [y, m] = yearMonth.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  }, [yearMonth]);
  const dailyExpensesMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const transaction of monthlyTransactions) {
      if (transaction.type !== 'expense') continue;
      if (
        spendingGoal?.target_category_id &&
        transaction.category_id !== spendingGoal.target_category_id
      ) {
        continue;
      }
      const day = transaction.transaction_date.slice(8, 10);
      map[day] = (map[day] ?? 0) + Math.abs(transaction.amount);
    }
    for (const item of monthlyCardTransactions) {
      if (
        spendingGoal?.target_category_id &&
        item.category_id !== spendingGoal.target_category_id
      ) {
        continue;
      }
      if (ccMode === 'invoice_date') {
        if (
          item.invoice_reference_month &&
          item.invoice_reference_month.slice(0, 7) !== yearMonth
        ) {
          continue;
        }
      } else if (item.purchase_date.slice(0, 7) !== yearMonth) {
        continue;
      }
      const rawDay = Number(item.purchase_date.slice(8, 10)) || 1;
      const day = String(Math.min(Math.max(rawDay, 1), daysInSelectedMonth)).padStart(2, '0');
      map[day] = (map[day] ?? 0) + Number(item.amount ?? 0);
    }
    return map;
  }, [
    ccMode,
    daysInSelectedMonth,
    monthlyCardTransactions,
    monthlyTransactions,
    spendingGoal?.target_category_id,
    yearMonth,
  ]);
  const calendarWeeks = useMemo(
    () =>
      buildMonthlyCalendarWeeks(yearMonth, spendingGoalBudget, dailyExpensesMap, {
        surplusStrategy,
        deficitStrategy,
      }),
    [dailyExpensesMap, deficitStrategy, spendingGoalBudget, surplusStrategy, yearMonth]
  );
  const currentCalendarWeek =
    calendarWeeks.find((week) => week.isCurrentWeek) ?? calendarWeeks[0] ?? null;

  function changeMonth(offset: number) {
    setSelectedDate((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
  }

  async function handleCopyMonth(sourceMonth: string) {
    if (!userId || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const copiedCount = await copyBudgetMonth(userId, sourceMonth, yearMonth);
      setCopyPickerVisible(false);
      await loadPlanning({ silent: true });
      showToast({
        type: copiedCount > 0 ? 'success' : 'info',
        title: copiedCount > 0 ? 'Planejamento copiado' : 'Planejamento atualizado',
        message:
          copiedCount > 0
            ? `${copiedCount} ${copiedCount === 1 ? 'orçamento foi copiado' : 'orçamentos foram copiados'} para ${monthTitle}.`
            : `Não havia limites de categoria novos para copiar para ${monthTitle}.`,
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível copiar o planejamento',
        message: errorMessage(error, 'Tente novamente.'),
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCompleteWizard(
    totalAmount: number,
    allocations: Record<string, number>
  ): Promise<boolean> {
    if (!userId || isSubmitting) return false;
    const allocatedEntries = Object.entries(allocations).filter(([, amount]) => amount > 0);
    const allocated = allocatedEntries.reduce((total, [, amount]) => total + amount, 0);
    if (allocated > totalAmount) {
      showToast({
        type: 'error',
        title: 'Distribuição acima do total',
        message: 'Reduza os valores distribuídos ou aumente o orçamento total.',
      });
      return false;
    }

    setIsSubmitting(true);
    try {
      const mergedAllocations = new Map<string, number>(allocatedEntries);
      const remainder = Number((totalAmount - allocated).toFixed(2));

      if (remainder > 0) {
        const existingOther = categories.find((cat) => {
          const normalized = cat.name.trim().toLowerCase();
          return (
            normalized === 'outros' ||
            normalized === 'geral' ||
            normalized === 'outros / geral' ||
            normalized === 'outras despesas'
          );
        });
        const otherCategory =
          existingOther ??
          (await createCategory({
            userId,
            name: 'Outros',
            type: 'expense',
            color: '#64748B',
            icon: 'Tag',
          }));
        mergedAllocations.set(
          otherCategory.id,
          Number(((mergedAllocations.get(otherCategory.id) ?? 0) + remainder).toFixed(2))
        );
      }

      if (mergedAllocations.size === 0) {
        showToast({
          type: 'error',
          title: 'Distribua o orçamento',
          message: 'Defina um limite para pelo menos uma categoria para concluir o planejamento.',
        });
        return false;
      }

      for (const [categoryId, amount] of mergedAllocations.entries()) {
        await upsertBudget({
          userId,
          categoryId,
          referenceMonth: yearMonth,
          plannedAmount: amount,
        });
      }
      await loadPlanning({ silent: true });
      showToast({
        type: 'success',
        title: 'Planejamento criado',
        message: `Limites definidos para ${monthTitle}.`,
      });
      return true;
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível concluir o planejamento',
        message: errorMessage(error, 'Tente novamente.'),
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  function openNewBudget() {
    setEditingBudget(null);
    setMenuVisible(false);
    setEditorVisible(true);
  }

  function openBudget(item: BudgetCategoryProgress) {
    setEditingBudget(item);
    setEditorVisible(true);
  }

  async function handleModeChange(mode: BudgetCreditCardMode) {
    if (!userId || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await updatePlanningCreditCardMode(userId, mode);
      setCcMode(mode);
      setMenuVisible(false);
      await loadPlanning({ silent: true });
      showToast({
        type: 'success',
        title: 'Critério atualizado',
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível atualizar a configuração',
        message: errorMessage(error, 'Tente novamente.'),
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSpendingGoalChange(
    next: Partial<{
      frequency: SpendingGoalFrequency;
      targetCategoryId: string | null;
      surplusStrategy: SpendingGoalSurplusStrategy;
      deficitStrategy: SpendingGoalDeficitStrategy;
    }>
  ) {
    if (!userId || isSubmitting) return;
    const previous = spendingGoal;
    const frequency = next.frequency ?? spendingGoal?.frequency ?? 'weekly';
    const targetCategoryId =
      next.targetCategoryId !== undefined
        ? next.targetCategoryId
        : (spendingGoal?.target_category_id ?? null);
    const nextSurplus =
      next.surplusStrategy ?? spendingGoal?.surplus_strategy ?? 'next_week';
    const nextDeficit =
      next.deficitStrategy ?? spendingGoal?.deficit_strategy ?? 'next_week';

    setSpendingGoal({
      frequency,
      target_category_id: targetCategoryId,
      surplus_strategy: nextSurplus,
      deficit_strategy: nextDeficit,
    });
    setIsSubmitting(true);
    try {
      const saved = await updatePlanningSpendingGoal({
        userId,
        frequency,
        targetCategoryId,
        surplusStrategy: nextSurplus,
        deficitStrategy: nextDeficit,
      });
      setSpendingGoal({
        frequency: saved.frequency,
        target_category_id: saved.targetCategoryId,
        surplus_strategy: saved.surplusStrategy,
        deficit_strategy: saved.deficitStrategy,
      });
    } catch (error) {
      setSpendingGoal(previous);
      showToast({
        type: 'error',
        title: 'Não foi possível salvar a meta de gastos',
        message: errorMessage(error, 'Tente novamente.'),
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteMonthPlanning(targetMonth = yearMonth) {
    if (!userId) return;
    const [year, month] = targetMonth.split('-').map(Number);
    const title = `${MONTH_NAMES_PT[month - 1]} ${year}`;
    const confirmed = await confirm({
      title: 'Excluir planejamento mensal?',
      message: `Todos os orçamentos e metas planejadas para ${title} serão excluídos.`,
      confirmText: 'Excluir',
      destructive: true,
    });
    if (!confirmed) return;

    setIsSubmitting(true);
    try {
      await deleteBudgetMonth(userId, targetMonth);
      setMenuVisible(false);
      await loadPlanning({ silent: true });
      showToast({
        type: 'success',
        title: 'Planejamento excluído',
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível excluir o planejamento',
        message: errorMessage(error, 'Tente novamente.'),
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCopyPreviousMonth() {
    if (!userId || isSubmitting) return;
    const prevDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 1, 1);
    const prevTitle = `${MONTH_NAMES_PT[prevDate.getMonth()]} ${prevDate.getFullYear()}`;
    setMenuVisible(false);

    const confirmed = await confirm({
      title: 'Copiar planejamento?',
      message: `Deseja copiar os orçamentos de ${prevTitle} para ${monthTitle}?`,
      confirmText: 'Copiar',
    });
    if (!confirmed) return;

    setIsSubmitting(true);
    try {
      const copiedCount = await copyPreviousMonthBudgets(userId, yearMonth);
      await loadPlanning({ silent: true });
      showToast({
        type: copiedCount > 0 ? 'success' : 'info',
        title: copiedCount > 0 ? 'Planejamento copiado' : 'Nada para copiar',
        message:
          copiedCount > 0
            ? `${copiedCount} ${copiedCount === 1 ? 'orçamento foi copiado' : 'orçamentos foram copiados'} para ${monthTitle}.`
            : 'O mês anterior não tem orçamentos novos para este mês.',
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível copiar o planejamento',
        message: errorMessage(error, 'Tente novamente.'),
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSaveBudget(categoryId: string, limitAmount: number) {
    if (!userId) throw new Error('Usuário não identificado.');
    if (!editingBudget && existingBudgetCategoryIds.has(categoryId)) {
      throw new Error('Esta categoria já possui um orçamento definido para este mês.');
    }
    await upsertBudget({
      userId,
      categoryId,
      referenceMonth: yearMonth,
      plannedAmount: limitAmount,
      preventDuplicate: !editingBudget,
    });
    setEditorVisible(false);
    await loadPlanning({ silent: true });
    showToast({
      type: 'success',
      title: editingBudget ? 'Orçamento atualizado' : 'Orçamento definido',
    });
  }

  async function handleDeleteBudget() {
    if (!editingBudget || !userId) return;
    const target = editingBudget;
    setEditorVisible(false);
    const confirmed = await confirm({
      title: 'Remover orçamento?',
      message: `O orçamento de ${target.category.name} será removido deste mês.`,
      confirmText: 'Remover',
      destructive: true,
    });
    if (!confirmed) return;

    setIsSubmitting(true);
    try {
      await deleteBudget(target.budget.id, userId);
      await loadPlanning({ silent: true });
      showToast({
        type: 'success',
        title: 'Orçamento removido',
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível remover o orçamento',
        message: errorMessage(error, 'Tente novamente.'),
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  const currentWeekExceeded =
    spendingGoalFrequency === 'weekly' &&
    currentCalendarWeek !== null &&
    !currentCalendarWeek.isFutureMonth &&
    currentCalendarWeek.availableAmount < 0;
  const currentWeekHasRollover =
    spendingGoalFrequency === 'weekly' &&
    currentCalendarWeek !== null &&
    Math.abs(currentCalendarWeek.rolloverAmount) >= 0.01;

  return (
    <View className="flex-1" style={{ backgroundColor: colors.background }}>
      <SafeAreaView className="flex-1" edges={[]}>
        {/* Cabeçalho neutro integrado ao fundo */}
        <View
          className="px-5 pb-4"
          style={{ paddingTop: Math.max(insets.top, 20) + 8 }}
        >
          <View className="flex-row items-center justify-between">
            <View>
              <Text className="text-2xl font-extrabold" style={{ color: colors.text }}>
                Planejamento
              </Text>
              <Text className="mt-0.5 text-sm" style={{ color: colors.textMuted }}>
                Limites mensais e metas de gastos
              </Text>
            </View>
            <Pressable
              onPress={() => setMenuVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Opções do planejamento"
              className="h-11 w-11 items-center justify-center rounded-full active:opacity-70"
              style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
            >
              <MoreVertical size={21} color={colors.text} />
            </Pressable>
          </View>
          <View className="mt-4 flex-row items-center justify-between">
            <Pressable
              onPress={() => changeMonth(-1)}
              accessibilityRole="button"
              accessibilityLabel="Mês anterior"
              className="h-11 w-11 items-center justify-center rounded-full active:opacity-70"
              style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
            >
              <ChevronLeft size={22} color={colors.text} />
            </Pressable>
            <Text
              className="text-lg font-bold capitalize"
              style={{ color: colors.text }}
            >
              {monthTitle}
            </Text>
            <Pressable
              onPress={() => changeMonth(1)}
              accessibilityRole="button"
              accessibilityLabel="Próximo mês"
              className="h-11 w-11 items-center justify-center rounded-full active:opacity-70"
              style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
            >
              <ChevronRight size={22} color={colors.text} />
            </Pressable>
          </View>
        </View>

        <View className="flex-1">
          {isLoading ? (
            <View className="items-center py-12">
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : loadError ? (
            <View
              className="mx-5 items-center rounded-3xl px-5 py-9"
              style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
            >
              <Text className="text-center text-base font-medium text-expense">{loadError}</Text>
              <Pressable
                onPress={() => void loadPlanning()}
                className="mt-4 rounded-full bg-primary/10 px-5 py-2.5"
              >
                <Text className="text-sm font-bold text-primary dark:text-primary-light">
                  Tentar novamente
                </Text>
              </Pressable>
            </View>
          ) : !hasPlanning ? (
            <PlanningWizard
              key={yearMonth}
              categories={categories}
              monthTitle={monthTitle}
              plannedMonths={plannedMonths.filter((item) => item.referenceMonth !== yearMonth)}
              colors={colors}
              onOpenCopyMonthPicker={() => setCopyPickerVisible(true)}
              onComplete={handleCompleteWizard}
            />
          ) : (
            <ScrollView
              className="flex-1"
              contentContainerStyle={{ padding: 18, paddingBottom: 116 }}
              showsVerticalScrollIndicator={false}
            >
              <>
                <View
                  className="mb-5 rounded-3xl p-5"
                  style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                >
                  <View className="mb-4 flex-row items-center gap-3">
                    <View
                      className="h-12 w-12 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: colors.primarySoft }}
                    >
                      <CalendarDays size={24} color={colors.primary} />
                    </View>
                    <View className="flex-1">
                      <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                        Planejamento total
                      </Text>
                      <Text className="text-sm capitalize text-slate-500 dark:text-slate-400">
                        {monthTitle}
                      </Text>
                    </View>
                    <View className="flex-row items-center gap-2">
                      <Text className="text-base font-extrabold text-slate-700 dark:text-slate-200">
                        {Math.round(progress.percentage)}%
                      </Text>
                      <Pressable
                        onPress={() => void handleDeleteMonthPlanning(yearMonth)}
                        accessibilityRole="button"
                        accessibilityLabel="Excluir planejamento deste mês"
                        className="h-11 w-11 items-center justify-center rounded-full bg-expense/10"
                      >
                        <Trash2 size={19} color={colors.expense} />
                      </Pressable>
                    </View>
                  </View>

                  <View className="flex-row justify-between">
                    <View>
                      <Text className="text-sm text-slate-500 dark:text-slate-400">Restam</Text>
                      <Text
                        className="mt-1 text-2xl font-extrabold"
                        style={{ color: progress.totalRemaining < 0 ? colors.expense : colors.text }}
                      >
                        {formatCurrencyBRL(progress.totalRemaining)}
                      </Text>
                    </View>
                    <View className="items-end">
                      <Text className="text-sm text-slate-500 dark:text-slate-400">
                        Disponível por dia
                      </Text>
                      <Text
                        className="mt-1 text-2xl font-extrabold"
                        style={{ color: progress.dailyAvailable < 0 ? colors.expense : colors.text }}
                      >
                        {formatCurrencyBRL(progress.dailyAvailable)}
                      </Text>
                    </View>
                  </View>

                  <View
                    className="mt-5 h-3 flex-row overflow-hidden rounded-full"
                    style={{
                      backgroundColor:
                        progress.percentage > 100 ? `${colors.expense}22` : colors.border,
                    }}
                  >
                    <AnimatedAmountBar width={paidWidth} color="#087F5B" />
                    <AnimatedAmountBar width={pendingWidth} color="#8DD8B8" />
                  </View>
                  <View className="mt-3 flex-row flex-wrap gap-x-4 gap-y-2">
                    <LegendItem
                      color="#087F5B"
                      label={`${Math.round(progress.totalLimit > 0 ? (progress.totalPaid / progress.totalLimit) * 100 : 0)}% Despesas pagas`}
                      textColor={colors.textMuted}
                    />
                    <LegendItem
                      color="#8DD8B8"
                      label={`${Math.round(progress.totalLimit > 0 ? (progress.totalPending / progress.totalLimit) * 100 : 0)}% Despesas previstas`}
                      textColor={colors.textMuted}
                    />
                  </View>
                </View>

                <View
                  className="mb-5 rounded-3xl p-5"
                  style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                >
                  <View className="flex-row items-start justify-between">
                    <View className="flex-1 pr-3">
                      <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                        Meta de controle de gastos
                      </Text>
                      {selectedGoalCategory ? (
                        <Text className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                          {selectedGoalCategory.name}
                        </Text>
                      ) : null}
                    </View>
                    <Text
                      className="rounded-full px-3 py-1 text-xs font-extrabold text-primary"
                      style={{ backgroundColor: colors.primarySoft }}
                    >
                      {spendingGoalFrequency === 'weekly'
                        ? `Semanal (${calendarWeeks.length} sem.)`
                        : 'Diária'}
                    </Text>
                  </View>

                  <View
                    className="mt-4 flex-row rounded-xl p-1"
                    style={{ backgroundColor: colors.background }}
                  >
                    {(
                      [
                        { value: 'weekly', label: 'Semanal' },
                        { value: 'daily', label: 'Diária' },
                      ] as const
                    ).map((option) => {
                      const selected = spendingGoalFrequency === option.value;
                      return (
                        <Pressable
                          key={option.value}
                          onPress={() => void handleSpendingGoalChange({ frequency: option.value })}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          className={`min-h-[44px] flex-1 items-center justify-center rounded-lg px-3 py-2.5 ${
                            selected ? 'bg-primary' : ''
                          }`}
                        >
                          <Text
                            className={`text-sm font-bold ${
                              selected ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {option.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text className="mb-2 mt-4 text-sm font-bold text-slate-700 dark:text-slate-200">
                    Alvo da meta
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingRight: 4 }}
                  >
                    <Pressable
                      onPress={() => void handleSpendingGoalChange({ targetCategoryId: null })}
                      accessibilityRole="button"
                      accessibilityState={{ selected: !spendingGoal?.target_category_id }}
                      className={`min-h-[42px] items-center justify-center rounded-full border px-4 ${
                        !spendingGoal?.target_category_id
                          ? 'border-primary bg-primary/10'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Text
                        className={`text-sm font-bold ${
                          !spendingGoal?.target_category_id
                            ? 'text-primary'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Orçamento total
                      </Text>
                    </Pressable>
                    {categories.map((category) => {
                      const selected = spendingGoal?.target_category_id === category.id;
                      return (
                        <Pressable
                          key={category.id}
                          onPress={() =>
                            void handleSpendingGoalChange({ targetCategoryId: category.id })
                          }
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          className={`min-h-[42px] items-center justify-center rounded-full border px-4 ${
                            selected
                              ? 'border-primary bg-primary/10'
                              : 'border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <Text
                            className={`text-sm font-bold ${
                              selected
                                ? 'text-primary'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {category.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {spendingGoalFrequency === 'weekly' ? (
                    <View className="mt-4 gap-3">
                      <View>
                        <Text className="mb-1.5 text-sm font-bold text-slate-700 dark:text-slate-200">
                          Se sobrar na semana
                        </Text>
                        <View
                          className="flex-row rounded-xl p-1"
                          style={{ backgroundColor: colors.background }}
                        >
                          {(
                            [
                              { value: 'next_week', label: 'Somar na próxima' },
                              { value: 'distribute_remaining', label: 'Dividir nas restantes' },
                            ] as const
                          ).map((option) => {
                            const selected = surplusStrategy === option.value;
                            return (
                              <Pressable
                                key={option.value}
                                onPress={() =>
                                  void handleSpendingGoalChange({ surplusStrategy: option.value })
                                }
                                accessibilityRole="button"
                                accessibilityState={{ selected }}
                                className={`min-h-[42px] flex-1 items-center justify-center rounded-lg px-2 py-2 ${
                                  selected ? 'bg-primary' : ''
                                }`}
                              >
                                <Text
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  className={`text-xs font-bold ${
                                    selected ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {option.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>

                      <View>
                        <Text className="mb-1.5 text-sm font-bold text-slate-700 dark:text-slate-200">
                          Se faltar (gasto em excesso)
                        </Text>
                        <View
                          className="flex-row rounded-xl p-1"
                          style={{ backgroundColor: colors.background }}
                        >
                          {(
                            [
                              { value: 'next_week', label: 'Descontar da próxima' },
                              { value: 'distribute_remaining', label: 'Diluir nas restantes' },
                            ] as const
                          ).map((option) => {
                            const selected = deficitStrategy === option.value;
                            return (
                              <Pressable
                                key={option.value}
                                onPress={() =>
                                  void handleSpendingGoalChange({ deficitStrategy: option.value })
                                }
                                accessibilityRole="button"
                                accessibilityState={{ selected }}
                                className={`min-h-[42px] flex-1 items-center justify-center rounded-lg px-2 py-2 ${
                                  selected ? 'bg-primary' : ''
                                }`}
                              >
                                <Text
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  className={`text-xs font-bold ${
                                    selected ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {option.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    </View>
                  ) : null}

                  <View
                    className="mt-4 flex-row items-end justify-between rounded-2xl p-4"
                    style={{ backgroundColor: colors.background }}
                  >
                    <View className="flex-1 pr-3">
                      <Text className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                        {spendingGoalFrequency === 'weekly'
                          ? currentCalendarWeek?.isFutureMonth
                            ? 'Previsto na 1ª semana'
                            : currentWeekExceeded
                              ? 'Excesso nesta semana'
                              : 'Disponível nesta semana'
                          : 'Disponível por dia'}
                      </Text>
                      <Text
                        className="mt-1 text-2xl font-extrabold"
                        style={{
                          color: currentWeekExceeded ? colors.expense : colors.primary,
                        }}
                      >
                        {spendingGoalFrequency === 'weekly'
                          ? currentWeekExceeded && currentCalendarWeek
                            ? `Passou ${formatCurrencyBRL(Math.abs(currentCalendarWeek.availableAmount))}`
                            : formatCurrencyBRL(currentCalendarWeek?.availableAmount ?? 0)
                          : formatCurrencyBRL(spendingGoalAllowance.availableAmount)}
                      </Text>
                    </View>
                    <View className="items-end">
                      <Text className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                        {spendingGoalFrequency === 'weekly' ? 'Meta da semana' : 'Meta diária'}
                      </Text>
                      {spendingGoalFrequency === 'weekly' &&
                      currentWeekHasRollover &&
                      currentCalendarWeek ? (
                        <View className="mt-1 flex-row items-baseline gap-1.5">
                          <Text
                            className="text-xs font-medium line-through"
                            style={{ color: colors.textMuted }}
                          >
                            {formatCurrencyBRL(currentCalendarWeek.basePlannedAmount)}
                          </Text>
                          <Text className="text-xs font-bold" style={{ color: colors.textMuted }}>
                            →
                          </Text>
                          <Text
                            className="text-base font-extrabold"
                            style={{ color: colors.text }}
                          >
                            {formatCurrencyBRL(currentCalendarWeek.plannedAmount)}
                          </Text>
                        </View>
                      ) : (
                        <Text className="mt-1 text-base font-extrabold text-slate-800 dark:text-slate-100">
                          {formatCurrencyBRL(
                            spendingGoalFrequency === 'weekly'
                              ? currentCalendarWeek?.plannedAmount ??
                                  spendingGoalAllowance.plannedPerWeek
                              : spendingGoalBudget / Math.max(1, spendingGoalAllowance.daysInMonth)
                          )}
                          {spendingGoalFrequency === 'weekly' ? ' / sem.' : ' / dia'}
                        </Text>
                      )}
                    </View>
                  </View>

                  {spendingGoalFrequency === 'weekly' ? (
                    <View className="mt-3 gap-2.5">
                      {calendarWeeks.map((week) => (
                        <WeeklyGoalCard key={week.weekNumber} week={week} colors={colors} />
                      ))}
                    </View>
                  ) : null}

                  {spendingGoal?.target_category_id && !spendingGoalTarget ? (
                    <Text className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                      Defina um orçamento para esta categoria para calcular sua meta.
                    </Text>
                  ) : null}
                </View>

                <View className="mb-3 flex-row items-center justify-between">
                  <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                    Orçamentos por categoria
                  </Text>
                  <Text className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                    {progress.budgets.length}
                  </Text>
                </View>

                {progress.budgets.length === 0 ? (
                  <View
                    className="mb-4 items-center rounded-3xl border border-dashed px-6 py-8"
                    style={{ backgroundColor: colors.card, borderColor: colors.border }}
                  >
                    <View className="mb-3 h-12 w-12 items-center justify-center rounded-full bg-income/10">
                      <Target size={24} color={colors.income} />
                    </View>
                    <Text className="text-center text-base font-bold text-slate-900 dark:text-slate-100">
                      Seu planejamento começa aqui
                    </Text>
                    <Text className="mt-1 text-center text-sm leading-5 text-slate-500 dark:text-slate-400">
                      Defina um limite para cada categoria e acompanhe o que já gastou e o que está
                      previsto.
                    </Text>
                  </View>
                ) : (
                  progress.budgets.map((item) => (
                    <BudgetRow
                      key={item.budget.id}
                      item={item}
                      colors={colors}
                      onPress={() => openBudget(item)}
                    />
                  ))
                )}

                <Pressable
                  onPress={openNewBudget}
                  className="mt-1 flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-4 active:opacity-80"
                >
                  <Plus size={20} color="#FFFFFF" />
                  <Text className="text-sm font-extrabold text-white">DEFINIR NOVO ORÇAMENTO</Text>
                </Pressable>
              </>
            </ScrollView>
          )}
        </View>

        <Modal
          visible={menuVisible}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => {
            if (!isSubmitting) setMenuVisible(false);
          }}
        >
          <View style={StyleSheet.absoluteFill}>
            <Pressable
              onPress={() => {
                if (!isSubmitting) setMenuVisible(false);
              }}
              disabled={isSubmitting}
              accessibilityLabel="Fechar opções"
              style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)' }]}
            />
            <View
              className="absolute rounded-2xl p-3 shadow-lg"
              style={{
                top: Math.max(insets.top, 20) + 54,
                right: 16,
                width: 300,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Pressable
                onPress={() => void handleCopyPreviousMonth()}
                disabled={isSubmitting}
                className="flex-row items-center justify-between rounded-xl px-3 py-3.5 active:bg-primary/10"
                style={{ opacity: isSubmitting ? 0.65 : 1 }}
              >
                <Text className="flex-1 text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {isSubmitting
                    ? 'Copiando planejamento...'
                    : 'Copiar planejamento do mês anterior'}
                </Text>
                {isSubmitting ? <ActivityIndicator size="small" color={colors.primary} /> : null}
              </Pressable>
              {hasPlanning ? (
                <Pressable
                  onPress={() => void handleDeleteMonthPlanning(yearMonth)}
                  disabled={isSubmitting}
                  className="mt-1 flex-row items-center gap-2 rounded-xl px-3 py-3.5 active:bg-expense/10"
                  style={{ opacity: isSubmitting ? 0.5 : 1 }}
                >
                  <Trash2 size={18} color={colors.expense} />
                  <Text className="text-sm font-semibold text-expense">
                    Excluir planejamento deste mês
                  </Text>
                </Pressable>
              ) : null}
              <View className="my-1 border-t" style={{ borderColor: colors.border }} />
              <Text className="px-3 pb-2 pt-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Despesas no cartão
              </Text>
              <ModeOption
                label="Pela data da compra"
                selected={ccMode === 'purchase_date'}
                disabled={isSubmitting}
                colors={colors}
                onPress={() => void handleModeChange('purchase_date')}
              />
              <ModeOption
                label="Pela data da fatura"
                selected={ccMode === 'invoice_date'}
                disabled={isSubmitting}
                colors={colors}
                onPress={() => void handleModeChange('invoice_date')}
              />
            </View>
          </View>
        </Modal>
      </SafeAreaView>

      {editorVisible ? (
        <BudgetEditorSheet
          categories={categories}
          existingCategoryIds={existingBudgetCategoryIds}
          budget={editingBudget}
          colors={colors}
          onClose={() => setEditorVisible(false)}
          onSave={handleSaveBudget}
          onDelete={editingBudget ? () => void handleDeleteBudget() : undefined}
          onManageCategories={() => {
            setEditorVisible(false);
            router.push('/(app)/categories');
          }}
        />
      ) : null}
      {copyPickerVisible ? (
        <CopyMonthSheet
          months={plannedMonths.filter((item) => item.referenceMonth !== yearMonth)}
          targetMonth={yearMonth}
          targetMonthTitle={monthTitle}
          isCopying={isSubmitting}
          colors={colors}
          onClose={() => setCopyPickerVisible(false)}
          onSelect={(month) => void handleCopyMonth(month)}
        />
      ) : null}
    </View>
  );
}

function WeeklyGoalCard({
  week,
  colors,
}: {
  week: CalendarWeekBreakdown;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const isCurrentActive = week.isCurrentWeek && !week.isFutureMonth && !week.isCompleted;
  const statusLabel = week.isCompleted ? 'Encerrada' : isCurrentActive ? 'Atual' : 'Futura';

  const hasRollover = Math.abs(week.rolloverAmount) >= 0.01;
  const hasSurplusIn = week.surplusIn >= 0.01;
  const hasDeficitIn = week.deficitIn >= 0.01;
  const hasIncomingBadge = hasSurplusIn || hasDeficitIn;

  let adjustmentBadgeText = '';
  let adjustmentBadgeBg = colors.card;
  let adjustmentBadgeColor = colors.textMuted;

  if (hasSurplusIn && hasDeficitIn) {
    adjustmentBadgeText = `+${formatCurrencyBRL(week.surplusIn)} sobra · -${formatCurrencyBRL(week.deficitIn)} excesso`;
    adjustmentBadgeBg = colors.card;
    adjustmentBadgeColor = colors.textMuted;
  } else if (hasSurplusIn) {
    adjustmentBadgeText = `+${formatCurrencyBRL(week.surplusIn)} de sobra`;
    adjustmentBadgeBg = `${colors.income}18`;
    adjustmentBadgeColor = colors.income;
  } else if (hasDeficitIn) {
    adjustmentBadgeText = `-${formatCurrencyBRL(week.deficitIn)} de excesso`;
    adjustmentBadgeBg = `${colors.expense}18`;
    adjustmentBadgeColor = colors.expense;
  }

  const isExceeded = week.availableAmount < -0.005;
  const hasSurplusLeft = week.availableAmount > 0.005;

  return (
    <View
      className="rounded-2xl px-4 py-3.5"
      style={{
        backgroundColor: isCurrentActive ? colors.primarySoft : colors.background,
        borderWidth: isCurrentActive ? 1 : 0,
        borderColor: isCurrentActive ? `${colors.primary}35` : 'transparent',
      }}
    >
      {/* Linha 1: Título da semana + Etiqueta de status */}
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 flex-row flex-wrap items-baseline gap-1.5">
          <Text
            className="text-sm font-extrabold"
            style={{ color: isCurrentActive ? colors.primary : colors.text }}
          >
            Semana {week.weekNumber}
          </Text>
          <Text className="text-xs font-medium" style={{ color: colors.textMuted }}>
            · {week.rangeLabel}
          </Text>
        </View>

        <View
          className="rounded-full px-2.5 py-0.5"
          style={{
            backgroundColor: isCurrentActive
              ? colors.primary
              : week.isCompleted
                ? `${colors.textMuted}18`
                : colors.card,
            borderWidth: !isCurrentActive && !week.isCompleted ? 1 : 0,
            borderColor: colors.border,
          }}
        >
          <Text
            className="text-[11px] font-bold"
            style={{
              color: isCurrentActive ? '#FFFFFF' : colors.textMuted,
            }}
          >
            {statusLabel}
          </Text>
        </View>
      </View>

      {/* Linha 2: Fluxo "De → Para" com contraste de peso */}
      <View className="mt-2 flex-row flex-wrap items-center justify-between gap-2">
        <View className="flex-row flex-wrap items-baseline gap-1.5">
          <Text className="text-xs font-semibold" style={{ color: colors.textMuted }}>
            Meta:
          </Text>
          {hasRollover ? (
            <>
              <Text
                className="text-xs font-medium line-through"
                style={{ color: colors.textMuted }}
              >
                {formatCurrencyBRL(week.basePlannedAmount)}
              </Text>
              <Text className="text-xs font-bold" style={{ color: colors.textMuted }}>
                →
              </Text>
              <Text
                className="text-lg font-extrabold"
                style={{ color: isCurrentActive ? colors.primary : colors.text }}
              >
                {formatCurrencyBRL(week.plannedAmount)}
              </Text>
            </>
          ) : (
            <Text
              className="text-lg font-extrabold"
              style={{ color: isCurrentActive ? colors.primary : colors.text }}
            >
              {formatCurrencyBRL(week.plannedAmount)}
            </Text>
          )}
        </View>

        {hasIncomingBadge ? (
          <View
            className="rounded-lg px-2 py-0.5"
            style={{ backgroundColor: adjustmentBadgeBg }}
          >
            <Text
              className="text-[11px] font-bold"
              style={{ color: adjustmentBadgeColor }}
            >
              {adjustmentBadgeText}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Linha 3: Gasto, disponibilidade e destino da diferença */}
      {week.isCompleted ? (
        <View className="mt-2 border-t pt-2" style={{ borderColor: `${colors.border}80` }}>
          <Text className="text-xs font-semibold" style={{ color: colors.textMuted }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>
              {formatCurrencyBRL(week.spentAmount)}
            </Text>{' '}
            gastos de {formatCurrencyBRL(week.plannedAmount)}
          </Text>

          {hasSurplusLeft ? (
            <Text
              className="mt-1 text-xs font-bold"
              style={{ color: colors.income }}
            >
              ↳{' '}
              {week.outgoingTargetWeekNumbers.length > 0
                ? `${formatCurrencyBRL(week.availableAmount)} ${
                    week.outgoingStrategy === 'next_week'
                      ? `transferidos para ${formatTargetWeeksLabel(week.outgoingTargetWeekNumbers, 'a')}`
                      : `diluídos ${formatTargetWeeksLabel(week.outgoingTargetWeekNumbers, 'na')}`
                  }`
                : `${formatCurrencyBRL(week.availableAmount)} economizados no fechamento`}
            </Text>
          ) : isExceeded ? (
            <Text className="mt-1 text-xs">
              <Text className="font-extrabold" style={{ color: colors.expense }}>
                ↳ Passou {formatCurrencyBRL(Math.abs(week.availableAmount))}
              </Text>
              {week.outgoingTargetWeekNumbers.length > 0 ? (
                <Text className="font-medium" style={{ color: colors.textMuted }}>
                  {' '}
                  (
                  {week.outgoingStrategy === 'next_week'
                    ? `descontado ${formatTargetWeeksLabel(week.outgoingTargetWeekNumbers, 'na')}`
                    : `diluído ${formatTargetWeeksLabel(week.outgoingTargetWeekNumbers, 'na')}`}
                  )
                </Text>
              ) : null}
            </Text>
          ) : (
            <Text className="mt-1 text-xs font-semibold" style={{ color: colors.textMuted }}>
              ↳ Meta cumprida exatamente no limite
            </Text>
          )}
        </View>
      ) : isCurrentActive ? (
        <View className="mt-2 border-t pt-2" style={{ borderColor: `${colors.primary}25` }}>
          <View className="flex-row items-center justify-between gap-2">
            <Text className="text-xs font-semibold" style={{ color: colors.textMuted }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>
                {formatCurrencyBRL(week.spentAmount)}
              </Text>{' '}
              gastos de {formatCurrencyBRL(week.plannedAmount)}
            </Text>

            {isExceeded ? (
              <Text className="text-xs font-extrabold" style={{ color: colors.expense }}>
                Passou {formatCurrencyBRL(Math.abs(week.availableAmount))}
              </Text>
            ) : (
              <Text className="text-xs font-extrabold" style={{ color: colors.primary }}>
                Disponível: {formatCurrencyBRL(week.availableAmount)}
              </Text>
            )}
          </View>

          {isExceeded && week.outgoingTargetWeekNumbers.length > 0 ? (
            <Text className="mt-1 text-xs font-medium" style={{ color: colors.textMuted }}>
              ↳{' '}
              {week.outgoingStrategy === 'next_week'
                ? `Será descontado ${formatTargetWeeksLabel(week.outgoingTargetWeekNumbers, 'na')}`
                : `Será diluído ${formatTargetWeeksLabel(week.outgoingTargetWeekNumbers, 'na')}`}
            </Text>
          ) : null}
        </View>
      ) : (
        <View
          className="mt-2 flex-row items-center justify-between border-t pt-2"
          style={{ borderColor: `${colors.border}80` }}
        >
          <Text className="text-xs font-semibold" style={{ color: colors.textMuted }}>
            Disponível previsto
          </Text>
          <Text
            className="text-xs font-extrabold"
            style={{ color: isExceeded ? colors.expense : colors.text }}
          >
            {formatCurrencyBRL(week.availableAmount)}
          </Text>
        </View>
      )}
    </View>
  );
}

function PlanningWizard({
  categories,
  monthTitle,
  plannedMonths,
  colors,
  onOpenCopyMonthPicker,
  onComplete,
}: {
  categories: Category[];
  monthTitle: string;
  plannedMonths: BudgetMonthSummary[];
  colors: ReturnType<typeof useAppTheme>['colors'];
  onOpenCopyMonthPicker: () => void;
  onComplete: (totalAmount: number, allocations: Record<string, number>) => Promise<boolean>;
}) {
  const { showToast } = useToast();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [isFinishing, setIsFinishing] = useState(false);
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');
  const [total, setTotal] = useState(numberToCurrencyMaskBRL(0));
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [allocations, setAllocations] = useState<Record<string, string>>(() =>
    Object.fromEntries(categories.map((category) => [category.id, numberToCurrencyMaskBRL(0)]))
  );
  const numericTotal = parseCurrencyMaskBRL(total);
  const selectedCategories = categories.filter((category) =>
    selectedCategoryIds.includes(category.id)
  );
  const numericAllocations = useMemo(
    () =>
      Object.fromEntries(
        selectedCategoryIds.map((categoryId) => [
          categoryId,
          parseCurrencyMaskBRL(allocations[categoryId] ?? '0'),
        ])
      ),
    [allocations, selectedCategoryIds]
  );
  const allocatedTotal = Object.values(numericAllocations).reduce((sum, value) => sum + value, 0);
  const remaining = numericTotal - allocatedTotal;
  const distributedPercentage =
    numericTotal > 0 ? Math.min((allocatedTotal / numericTotal) * 100, 100) : 0;

  function moveTo(nextStep: 1 | 2 | 3 | 4) {
    setDirection(nextStep > step ? 'forward' : 'backward');
    setStep(nextStep);
  }

  function toggleCategory(categoryId: string) {
    setSelectedCategoryIds((current) =>
      current.includes(categoryId)
        ? current.filter((id) => id !== categoryId)
        : [...current, categoryId]
    );
  }

  function updateAllocation(categoryId: string, value: number) {
    setAllocations((current) => ({
      ...current,
      [categoryId]: numberToCurrencyMaskBRL(value),
    }));
  }

  function adjustAllocation(categoryId: string, delta: number) {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => undefined);
    }
    const currentValue = numericAllocations[categoryId] ?? 0;
    setAllocations((current) => ({
      ...current,
      [categoryId]: numberToCurrencyMaskBRL(Math.max(0, currentValue + delta)),
    }));
  }

  async function finish() {
    if (isFinishing) return;
    if (numericTotal <= 0) {
      showToast({
        type: 'error',
        title: 'Orçamento inválido',
        message: 'Informe um valor total maior que zero.',
      });
      return;
    }
    if (allocatedTotal > numericTotal) {
      showToast({
        type: 'error',
        title: 'Distribuição acima do total',
        message: 'Reduza os valores distribuídos antes de concluir.',
      });
      return;
    }
    const values = Object.fromEntries(
      Object.entries(numericAllocations).filter(([, amount]) => amount > 0)
    );
    setIsFinishing(true);
    try {
      if (await onComplete(numericTotal, values)) moveTo(1);
    } finally {
      setIsFinishing(false);
    }
  }

  return (
    <View className="flex-1">
      <View className="px-[18px] pb-3 pt-2">
        <Text className="mb-2 text-xs font-extrabold uppercase tracking-wider text-primary">
          Passo {step} de 4
        </Text>
        <View className="h-2 flex-row gap-1 overflow-hidden rounded-full">
          {[1, 2, 3, 4].map((item) => (
            <View
              key={item}
              className="flex-1 rounded-full"
              style={{ backgroundColor: item <= step ? colors.primary : colors.border }}
            />
          ))}
        </View>
      </View>

      <CalculatorScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: 18 }}
      >
        <Animated.View
          key={step}
          entering={(direction === 'forward' ? SlideInRight : SlideInLeft).duration(260)}
          exiting={(direction === 'forward' ? SlideOutLeft : SlideOutRight).duration(220)}
          className="rounded-3xl p-5"
          style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
        >
          {step === 1 ? (
            <>
              <StepHeading
                step="ETAPA 1 DE 4"
                title={`Vamos planejar ${monthTitle}`}
                subtitle="Comece um novo planejamento ou copie os limites de outro mês."
                colors={colors}
              />
              <Pressable
                onPress={() => moveTo(2)}
                className="mt-6 min-h-16 flex-row items-center justify-center rounded-2xl bg-primary px-5"
              >
                <Plus size={20} color="#FFFFFF" />
                <Text className="ml-2 text-sm font-extrabold text-white">
                  GERAR NOVO PLANEJAMENTO
                </Text>
              </Pressable>
              <Pressable
                onPress={onOpenCopyMonthPicker}
                disabled={plannedMonths.length === 0}
                className="mt-3 min-h-16 flex-row items-center justify-center rounded-2xl border px-5"
                style={{ borderColor: colors.border, opacity: plannedMonths.length ? 1 : 0.55 }}
              >
                <CalendarDays size={19} color={colors.primary} />
                <Text className="ml-2 text-sm font-bold text-slate-800 dark:text-slate-100">
                  COPIAR PLANEJAMENTO DE OUTRO MÊS
                </Text>
              </Pressable>
            </>
          ) : step === 2 ? (
            <>
              <StepHeading
                step="ETAPA 2 DE 4"
                title="Quanto você pretende gastar?"
                subtitle={`Defina o orçamento total para ${monthTitle}.`}
                colors={colors}
              />
              <CalculatorAmountField
                label="Orçamento total mensal"
                value={numericTotal}
                onChangeValue={(value) => setTotal(numberToCurrencyMaskBRL(value))}
                className="mt-6 rounded-2xl border px-4 py-4"
                labelClassName="text-center text-xs font-semibold text-slate-500 dark:text-slate-400"
                valueContainerClassName="mt-1 min-h-14 flex-row items-center justify-center"
                valueClassName="text-center text-3xl font-extrabold text-slate-900 dark:text-slate-100"
              />
              <View className="mt-4 flex-row gap-2">
                {[
                  { label: 'R$ 2.000', amount: 2000 },
                  { label: 'R$ 3.500', amount: 3500 },
                  { label: 'R$ 5.000', amount: 5000 },
                ].map((suggestion) => (
                  <Pressable
                    key={suggestion.amount}
                    onPress={() => setTotal(numberToCurrencyMaskBRL(suggestion.amount))}
                    className="flex-1 items-center rounded-xl bg-primary/10 px-2 py-3"
                  >
                    <Text className="text-sm font-bold text-primary">{suggestion.label}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : step === 3 ? (
            <>
              <StepHeading
                step="ETAPA 3 DE 4"
                title="Escolha as categorias"
                subtitle="Inclua apenas as despesas que deseja acompanhar."
                colors={colors}
              />
              <View className="mt-5 flex-row gap-2">
                <Pressable
                  onPress={() => setSelectedCategoryIds(categories.map((category) => category.id))}
                  className="flex-1 items-center rounded-xl bg-primary/10 px-3 py-3"
                >
                  <Text className="text-sm font-bold text-primary">Selecionar todas</Text>
                </Pressable>
                <Pressable
                  onPress={() => setSelectedCategoryIds([])}
                  className="flex-1 items-center rounded-xl px-3 py-3"
                  style={{ backgroundColor: colors.background }}
                >
                  <Text className="text-sm font-bold text-slate-600 dark:text-slate-200">
                    Limpar seleção
                  </Text>
                </Pressable>
              </View>
              <View className="mt-3 gap-2">
                {categories.map((category) => {
                  const Icon = getCategoryIcon(category.icon);
                  const selected = selectedCategoryIds.includes(category.id);
                  return (
                    <Pressable
                      key={category.id}
                      onPress={() => toggleCategory(category.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      className="min-h-[60px] flex-row items-center rounded-2xl border px-3.5"
                      style={{
                        borderColor: selected ? category.color : colors.border,
                        backgroundColor: selected ? `${category.color}12` : colors.background,
                      }}
                    >
                      <View
                        className="mr-3 h-11 w-11 items-center justify-center rounded-full"
                        style={{ backgroundColor: `${category.color}20` }}
                      >
                        {React.createElement(Icon, { size: 21, color: category.color })}
                      </View>
                      <Text className="flex-1 text-base font-bold text-slate-900 dark:text-slate-100">
                        {category.name}
                      </Text>
                      {selected ? (
                        <Animated.View entering={FadeInDown.duration(140)}>
                          <Check size={20} color={category.color} />
                        </Animated.View>
                      ) : null}
                    </Pressable>
                  );
                })}
                {categories.length === 0 ? (
                  <Text className="py-6 text-center text-base text-slate-500 dark:text-slate-400">
                    Cadastre categorias de despesa para montar um planejamento.
                  </Text>
                ) : null}
              </View>
              <Text className="mt-3 text-center text-sm font-bold text-slate-500 dark:text-slate-400">
                {selectedCategoryIds.length} selecionadas
              </Text>
            </>
          ) : (
            <>
              <StepHeading
                step="ETAPA 4 DE 4"
                title="Distribua os valores"
                subtitle="A sobra do planejamento pode permanecer sem categoria."
                colors={colors}
              />
              <View className="mt-5 gap-2.5">
                {selectedCategories.map((category) => {
                  const Icon = getCategoryIcon(category.icon);
                  return (
                    <View
                      key={category.id}
                      className="flex-row items-center rounded-2xl border p-3.5"
                      style={{ borderColor: colors.border, backgroundColor: colors.background }}
                    >
                      <View
                        className="mr-3 h-11 w-11 items-center justify-center rounded-full"
                        style={{ backgroundColor: `${category.color}20` }}
                      >
                        {React.createElement(Icon, { size: 21, color: category.color })}
                      </View>
                      <View className="flex-1">
                        <Text className="mb-1 text-base font-bold text-slate-900 dark:text-slate-100">
                          {category.name}
                        </Text>
                        <CalculatorAmountField
                          label="Limite da categoria"
                          value={parseCurrencyMaskBRL(allocations[category.id] ?? '0')}
                          onChangeValue={(value) => updateAllocation(category.id, value)}
                          className="rounded-xl border px-3 py-2"
                          labelClassName="text-xs font-medium text-slate-500 dark:text-slate-400"
                          valueContainerClassName="mt-0.5 min-h-8 flex-row items-center"
                          valueClassName="text-base font-bold text-slate-900 dark:text-slate-100"
                        />
                      </View>
                      <View className="ml-2 gap-1.5">
                        <Pressable
                          onPress={() => adjustAllocation(category.id, 50)}
                          accessibilityLabel={`Adicionar R$ 50 ao limite de ${category.name}`}
                          className="h-8 w-12 items-center justify-center rounded-lg bg-primary/10"
                        >
                          <Text className="text-xs font-extrabold text-primary">+50</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => adjustAllocation(category.id, -50)}
                          accessibilityLabel={`Retirar R$ 50 do limite de ${category.name}`}
                          className="h-8 w-12 items-center justify-center rounded-lg"
                          style={{ backgroundColor: colors.card }}
                        >
                          <Text className="text-xs font-extrabold text-slate-600 dark:text-slate-200">
                            −50
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
              {remaining < 0 ? (
                <Text className="mt-3 text-sm font-semibold text-expense">
                  A distribuição ultrapassou o total planejado.
                </Text>
              ) : null}
            </>
          )}
        </Animated.View>
      </CalculatorScrollView>

      {step === 4 ? (
        <View
          className="mx-[18px] mb-3 rounded-2xl border p-4"
          style={{ borderColor: colors.border, backgroundColor: colors.card }}
        >
          <View className="flex-row items-center justify-between">
            <View>
              <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Distribuído
              </Text>
              <Text className="mt-1 text-base font-extrabold text-slate-900 dark:text-slate-100">
                {formatCurrencyBRL(allocatedTotal)} de {formatCurrencyBRL(numericTotal)}
              </Text>
            </View>
            <View className="items-end">
              <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">Sobra</Text>
              <Text
                className="mt-1 text-base font-extrabold"
                style={{ color: remaining < 0 ? colors.expense : colors.income }}
              >
                {formatCurrencyBRL(remaining)}
              </Text>
            </View>
          </View>
          <View
            className="mt-3 h-2.5 overflow-hidden rounded-full"
            style={{ backgroundColor: colors.border }}
          >
            <AnimatedAmountBar width={distributedPercentage} color={colors.primary} />
          </View>
        </View>
      ) : null}

      {step > 1 ? (
        <View className="flex-row gap-3 px-[18px] pb-3 pt-2">
          <Pressable
            onPress={() => moveTo((step - 1) as 1 | 2 | 3 | 4)}
            className="min-h-14 flex-1 flex-shrink items-center justify-center rounded-2xl border px-5 py-4"
            style={{ borderColor: colors.border, backgroundColor: colors.card }}
          >
            <Text className="text-sm font-bold text-slate-600 dark:text-slate-300">VOLTAR</Text>
          </Pressable>
          {step < 4 ? (
            <Pressable
              onPress={() => {
                if (step === 2) {
                  if (numericTotal <= 0) {
                    showToast({
                      type: 'error',
                      title: 'Valor inválido',
                      message: 'Informe um orçamento total maior que zero.',
                    });
                    return;
                  }
                  moveTo(3);
                } else {
                  if (selectedCategoryIds.length === 0) {
                    showToast({
                      type: 'error',
                      title: 'Categorias obrigatórias',
                      message: 'Selecione ao menos uma categoria.',
                    });
                    return;
                  }
                  moveTo(4);
                }
              }}
              className="min-h-14 flex-1 flex-shrink items-center justify-center rounded-2xl bg-primary px-5 py-4"
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                className="text-sm font-extrabold text-white"
              >
                {step === 3
                  ? `DISTRIBUIR VALORES (${selectedCategoryIds.length})`
                  : 'ESCOLHER CATEGORIAS'}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void finish()}
              disabled={remaining < 0 || numericTotal <= 0 || isFinishing}
              className="min-h-14 flex-1 flex-shrink items-center justify-center rounded-2xl bg-primary px-5 py-4"
              style={{ opacity: remaining < 0 || numericTotal <= 0 || isFinishing ? 0.55 : 1 }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                className="text-sm font-extrabold text-white"
              >
                {isFinishing ? 'SALVANDO...' : 'CONCLUIR'}
              </Text>
            </Pressable>
          )}
        </View>
      ) : null}
    </View>
  );
}

function StepHeading({
  step,
  title,
  subtitle,
  colors,
}: {
  step: string;
  title: string;
  subtitle: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <View>
      <Text
        className="text-xs font-extrabold uppercase tracking-wider"
        style={{ color: colors.primary }}
      >
        {step}
      </Text>
      <Text className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-slate-100">{title}</Text>
      <Text className="mt-1 text-base text-slate-500 dark:text-slate-400">{subtitle}</Text>
    </View>
  );
}

function CopyMonthSheet({
  months,
  targetMonth,
  targetMonthTitle,
  isCopying,
  colors,
  onClose,
  onSelect,
}: {
  months: BudgetMonthSummary[];
  targetMonth: string;
  targetMonthTitle: string;
  isCopying: boolean;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onClose: () => void;
  onSelect: (month: string) => void;
}) {
  const [selectedSourceMonth, setSelectedSourceMonth] = useState<string | null>(null);
  const [year, month] = targetMonth.split('-').map(Number);
  const previousMonth = getYearMonth(new Date(year, month - 2, 1));

  const formatMonthLabel = (refMonth: string) => {
    const [itemYear, itemMonth] = refMonth.split('-').map(Number);
    return `${MONTH_NAMES_PT[itemMonth - 1]} ${itemYear}`;
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!isCopying) onClose();
      }}
    >
      <View style={StyleSheet.absoluteFill}>
        <Pressable
          onPress={() => {
            if (!isCopying) onClose();
          }}
          disabled={isCopying}
          accessibilityLabel="Fechar seletor de mês"
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.65)' }]}
        />
        <View className="flex-1 justify-end">
          <Animated.View
            entering={SlideInDown.duration(220)}
            className="max-h-[78%] rounded-t-[28px] px-5 pb-6 pt-4"
            style={{ backgroundColor: colors.background }}
          >
            <View className="mb-4 flex-row items-center justify-between">
              <View>
                <Text className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  Copiar planejamento
                </Text>
                <Text className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Escolha um mês já planejado
                </Text>
              </View>
              <Pressable
                onPress={onClose}
                disabled={isCopying}
                className="px-2 py-2"
                style={{ opacity: isCopying ? 0.5 : 1 }}
              >
                <Text className="text-base font-bold" style={{ color: colors.primary }}>
                  Fechar
                </Text>
              </Pressable>
            </View>

            {isCopying ? (
              <View className="items-center justify-center py-10">
                <ActivityIndicator size="large" color={colors.primary} />
                <Text className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                  Copiando planejamento...
                </Text>
                <Text className="mt-1 text-center text-sm text-slate-500 dark:text-slate-400">
                  Aguarde enquanto aplicamos os limites em {targetMonthTitle}.
                </Text>
              </View>
            ) : selectedSourceMonth ? (
              <View
                className="rounded-2xl border p-4"
                style={{ borderColor: colors.primary, backgroundColor: colors.card }}
              >
                <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                  Confirmar cópia do planejamento?
                </Text>
                <Text className="mt-2 text-base leading-6 text-slate-600 dark:text-slate-300">
                  Deseja copiar os orçamentos de{' '}
                  <Text className="font-bold text-slate-900 dark:text-slate-100">
                    {formatMonthLabel(selectedSourceMonth)}
                  </Text>{' '}
                  para{' '}
                  <Text className="font-bold text-slate-900 dark:text-slate-100">
                    {targetMonthTitle}
                  </Text>
                  ?
                </Text>
                <View className="mt-5 flex-row gap-3">
                  <Pressable
                    onPress={() => setSelectedSourceMonth(null)}
                    className="flex-1 items-center rounded-xl border py-4"
                    style={{ borderColor: colors.border }}
                  >
                    <Text className="text-base font-bold text-slate-700 dark:text-slate-200">
                      Voltar
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => onSelect(selectedSourceMonth)}
                    className="flex-1 items-center rounded-xl bg-primary py-4"
                  >
                    <Text className="text-base font-extrabold text-white">Confirmar cópia</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                {months.map((item) => {
                  const label = formatMonthLabel(item.referenceMonth);
                  const isPrevious = item.referenceMonth === previousMonth;
                  return (
                    <Pressable
                      key={item.referenceMonth}
                      onPress={() => setSelectedSourceMonth(item.referenceMonth)}
                      accessibilityRole="button"
                      className="mb-2 min-h-[58px] flex-row items-center rounded-2xl border px-4"
                      style={{
                        borderColor: isPrevious ? colors.primary : colors.border,
                        backgroundColor: colors.card,
                      }}
                    >
                      <CalendarDays
                        size={20}
                        color={isPrevious ? colors.primary : colors.textMuted}
                      />
                      <Text className="ml-3 flex-1 text-base font-bold text-slate-900 dark:text-slate-100">
                        {label}
                      </Text>
                      {isPrevious ? (
                        <Text className="mr-2 text-xs font-extrabold text-primary">
                          MÊS ANTERIOR
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
                {months.length === 0 ? (
                  <Text className="py-8 text-center text-base text-slate-500 dark:text-slate-400">
                    Não há outros meses com planejamento salvo.
                  </Text>
                ) : null}
              </ScrollView>
            )}
          </Animated.View>
        </View>
      </View>
    </Modal>
  );
}

function AnimatedAmountBar({
  width,
  color,
  className = 'h-full',
}: {
  width: number;
  color: string;
  className?: string;
}) {
  const progress = useSharedValue(0);
  const animatedStyle = useAnimatedStyle(() => ({
    width: `${progress.value}%`,
  }));
  useEffect(() => {
    progress.value = withTiming(Math.min(Math.max(width, 0), 100), { duration: 450 });
  }, [progress, width]);
  return <Animated.View className={className} style={[{ backgroundColor: color }, animatedStyle]} />;
}

function LegendItem({
  color,
  label,
  textColor,
}: {
  color: string;
  label: string;
  textColor: string;
}) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
      <Text className="text-xs font-medium" style={{ color: textColor }}>
        {label}
      </Text>
    </View>
  );
}

function BudgetRow({
  item,
  colors,
  onPress,
}: {
  item: BudgetCategoryProgress;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onPress: () => void;
}) {
  const Icon = getCategoryIcon(item.category.icon);
  const exceeded = item.totalSpent > item.limitAmount;
  const paidPercentage =
    item.limitAmount > 0 ? Math.min((item.paidAmount / item.limitAmount) * 100, 100) : 0;
  const pendingPercentage =
    item.limitAmount > 0
      ? Math.max(
          0,
          Math.min((item.plannedOrPendingAmount / item.limitAmount) * 100, 100 - paidPercentage)
        )
      : 0;
  const paidColor = exceeded ? colors.expense : '#087F5B';
  const pendingColor = exceeded ? `${colors.expense}70` : '#8DD8B8';

  return (
    <Animated.View entering={FadeInDown.duration(180)}>
      <Pressable
        onPress={onPress}
        className="mb-3 rounded-2xl p-4 active:opacity-80"
        style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
      >
        <View className="flex-row items-center">
          <View
            className="mr-3 h-11 w-11 items-center justify-center rounded-full"
            style={{ backgroundColor: `${item.category.color}20` }}
          >
            {React.createElement(Icon, { size: 21, color: item.category.color })}
          </View>
          <View className="flex-1">
            <Text className="text-base font-bold text-slate-900 dark:text-slate-100" numberOfLines={1}>
              {item.category.name}
            </Text>
            <Text
              className="mt-0.5 text-sm font-semibold"
              style={{ color: exceeded ? colors.expense : colors.textMuted }}
            >
              {exceeded
                ? `Excedeu ${formatCurrencyBRL(Math.abs(item.remaining))}`
                : `Restam ${formatCurrencyBRL(item.remaining)}`}
            </Text>
          </View>
          <ChevronRight size={20} color={colors.textMuted} />
        </View>
        <View
          className="mt-3 h-2.5 flex-row overflow-hidden rounded-full"
          style={{ backgroundColor: colors.border }}
        >
          <AnimatedAmountBar width={paidPercentage} color={paidColor} className="h-full" />
          <AnimatedAmountBar width={pendingPercentage} color={pendingColor} className="h-full" />
        </View>
        <Text className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {formatCurrencyBRL(item.totalSpent)} gasto de {formatCurrencyBRL(item.limitAmount)}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

function ModeOption({
  label,
  selected,
  disabled,
  colors,
  onPress,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className="flex-row items-center justify-between rounded-xl px-3 py-3"
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      <Text className="text-sm font-medium text-slate-700 dark:text-slate-200">{label}</Text>
      {selected ? <Check size={18} color={colors.primary} /> : null}
    </Pressable>
  );
}

function BudgetEditorSheet({
  categories,
  existingCategoryIds,
  budget,
  colors,
  onClose,
  onSave,
  onDelete,
  onManageCategories,
}: {
  categories: Category[];
  existingCategoryIds: Set<string>;
  budget: BudgetCategoryProgress | null;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onClose: () => void;
  onSave: (categoryId: string, limitAmount: number) => void | Promise<void>;
  onDelete?: () => void;
  onManageCategories: () => void;
}) {
  const { showToast } = useToast();
  const availableCategories = useMemo(
    () =>
      budget
        ? categories
        : categories.filter((category) => !existingCategoryIds.has(category.id)),
    [budget, categories, existingCategoryIds]
  );

  const [categoryId, setCategoryId] = useState(
    budget?.category.id ?? availableCategories[0]?.id ?? ''
  );
  const [limit, setLimit] = useState(numberToCurrencyMaskBRL(budget?.limitAmount ?? 0));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (budget) return;
    if (availableCategories.length === 0) {
      if (categoryId !== '') setCategoryId('');
      return;
    }
    if (!availableCategories.some((c) => c.id === categoryId)) {
      setCategoryId(availableCategories[0].id);
    }
  }, [availableCategories, budget, categoryId]);

  const canSave = budget !== null || availableCategories.length > 0;

  async function handleSave() {
    if (isSaving || !canSave) return;
    const parsedLimit = parseCurrencyMaskBRL(limit);
    if (!categoryId) {
      setError('Selecione uma categoria.');
      return;
    }
    if (!budget && existingCategoryIds.has(categoryId)) {
      setError('Esta categoria já possui um orçamento definido para este mês.');
      return;
    }
    if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      setError('Informe um limite maior que zero.');
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      await onSave(categoryId, parsedLimit);
    } catch (saveError) {
      const message =
        saveError instanceof Error ? saveError.message : 'Não foi possível salvar o orçamento.';
      setError(message);
      showToast({
        type: 'error',
        title: 'Não foi possível salvar o orçamento',
        message,
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!isSaving) onClose();
      }}
    >
      <CustomCalculatorKeyboard>
        <View style={StyleSheet.absoluteFill}>
          <Pressable
            onPress={() => {
              if (!isSaving) onClose();
            }}
            disabled={isSaving}
            accessibilityLabel="Fechar orçamento"
            style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.65)' }]}
          />
          <KeyboardAvoidingView
            pointerEvents="box-none"
            style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end' }]}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <Animated.View
              entering={SlideInDown.duration(240)}
              style={{
                height: '88%',
                flexShrink: 1,
                overflow: 'hidden',
                borderTopLeftRadius: 28,
                borderTopRightRadius: 28,
                backgroundColor: colors.background,
              }}
            >
              <SafeAreaView className="flex-1 px-5 pt-5" edges={['bottom']}>
                <View className="mb-4 flex-row items-center justify-between">
                  <View className="flex-1 pr-3">
                    <Text className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                      {budget ? 'Editar orçamento' : 'Novo orçamento'}
                    </Text>
                    <Text className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                      Defina o limite para este mês
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      if (!isSaving) onClose();
                    }}
                    disabled={isSaving}
                    accessibilityLabel="Cancelar"
                    className="h-11 w-11 items-center justify-center rounded-full"
                    style={{ backgroundColor: colors.card }}
                  >
                    <Text className="text-2xl text-slate-500 dark:text-slate-300">×</Text>
                  </Pressable>
                </View>

                <CalculatorScrollView
                  className="flex-1"
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ paddingBottom: 20 }}
                >
                  <CalculatorAmountField
                    label="Limite mensal"
                    value={parseCurrencyMaskBRL(limit)}
                    onChangeValue={(value) => setLimit(numberToCurrencyMaskBRL(value))}
                    className="mb-4 h-16 justify-center rounded-2xl border px-4"
                    valueClassName="text-2xl font-extrabold text-slate-900 dark:text-slate-100"
                  />
                  <Text className="mb-2 text-sm font-semibold text-slate-500 dark:text-slate-400">
                    Categoria de despesa
                  </Text>
                  {budget ? (
                    <View
                      className="mb-5 flex-row items-center rounded-2xl p-3.5"
                      style={{ backgroundColor: colors.card }}
                    >
                      <CategoryBadge category={budget.category} />
                      <Text className="ml-3 text-base font-bold text-slate-900 dark:text-slate-100">
                        {budget.category.name}
                      </Text>
                    </View>
                  ) : availableCategories.length === 0 ? (
                    <View
                      className="mb-5 items-center rounded-2xl px-4 py-6"
                      style={{ backgroundColor: colors.card }}
                    >
                      <Text className="text-center text-base font-semibold text-slate-800 dark:text-slate-100">
                        {categories.length === 0
                          ? 'Nenhuma categoria de despesa disponível'
                          : 'Todas as categorias já possuem orçamento neste mês'}
                      </Text>
                      {categories.length > 0 ? (
                        <Text className="mt-1 text-center text-sm text-slate-500 dark:text-slate-400">
                          Toque em uma categoria na lista do planejamento para editar o limite dela.
                        </Text>
                      ) : null}
                      <Pressable
                        onPress={onManageCategories}
                        className="mt-3 rounded-full bg-primary/10 px-4 py-2.5"
                      >
                        <Text className="text-sm font-bold text-primary dark:text-primary-light">
                          Gerenciar categorias
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View className="mb-5 flex-row flex-wrap gap-2">
                      {availableCategories.map((category) => {
                        const selected = category.id === categoryId;
                        return (
                          <CategoryChoice
                            key={category.id}
                            category={category}
                            selected={selected}
                            colors={colors}
                            onPress={() => setCategoryId(category.id)}
                          />
                        );
                      })}
                    </View>
                  )}
                  {error ? <Text className="mt-2 text-sm text-expense">{error}</Text> : null}

                  {onDelete ? (
                    <Pressable
                      onPress={onDelete}
                      className="mt-5 flex-row items-center justify-center gap-2 rounded-2xl border border-expense/30 py-3.5"
                    >
                      <Trash2 size={18} color={colors.expense} />
                      <Text className="text-base font-bold text-expense">Remover orçamento</Text>
                    </Pressable>
                  ) : null}
                </CalculatorScrollView>
                <Pressable
                  onPress={() => void handleSave()}
                  disabled={isSaving || !canSave}
                  className="mb-3 items-center rounded-2xl bg-primary py-4 active:opacity-80"
                  style={{ opacity: isSaving || !canSave ? 0.6 : 1 }}
                >
                  <Text className="text-base font-extrabold text-white">
                    {isSaving ? 'SALVANDO...' : budget ? 'SALVAR ALTERAÇÕES' : 'DEFINIR ORÇAMENTO'}
                  </Text>
                </Pressable>
              </SafeAreaView>
            </Animated.View>
          </KeyboardAvoidingView>
        </View>
      </CustomCalculatorKeyboard>
    </Modal>
  );
}

function CategoryBadge({ category }: { category: Pick<Category, 'color' | 'icon'> }) {
  const Icon = getCategoryIcon(category.icon);
  return (
    <View
      className="h-10 w-10 items-center justify-center rounded-full"
      style={{ backgroundColor: `${category.color}20` }}
    >
      {React.createElement(Icon, { size: 19, color: category.color })}
    </View>
  );
}

function CategoryChoice({
  category,
  selected,
  colors,
  onPress,
}: {
  category: Category;
  selected: boolean;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className="flex-row items-center gap-2 rounded-full border px-3.5 py-2"
      style={{
        borderColor: selected ? category.color : colors.border,
        backgroundColor: selected ? `${category.color}16` : colors.card,
      }}
    >
      <CategoryBadge category={category} />
      <Text
        className="max-w-[150px] text-sm font-semibold"
        style={{ color: selected ? category.color : colors.text }}
        numberOfLines={1}
      >
        {category.name}
      </Text>
    </Pressable>
  );
}
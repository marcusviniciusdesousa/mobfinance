import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  FadeInDown,
  SlideInLeft,
  SlideInRight,
  SlideInDown,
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
import {
  copyPreviousMonthBudgetsOffline,
  copyBudgetMonthOffline,
  deleteBudgetOffline,
  deleteBudgetMonthOffline,
  getCategoriesByUser,
  getBudgetMonthsByUser,
  getLocalProfile,
  getMonthlyBudgetTotal,
  getMonthlyBudgetsWithProgress,
  getPlanningSpendingGoal,
  getTransactionsByMonth,
  updatePlanningCreditCardModeOffline,
  updatePlanningSpendingGoalOffline,
  upsertBudgetOffline,
  upsertMonthlyBudgetTotalOffline,
  type BudgetCreditCardMode,
  type BudgetMonthSummary,
  type BudgetCategoryProgress,
  type MonthlyBudgetsWithProgress,
} from '@/database/sqlite';
import {
  CalculatorAmountField,
  CalculatorScrollView,
} from '@/components/common/CustomCalculatorKeyboard';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type {
  Category,
  PlanningSpendingGoal,
  SpendingGoalFrequency,
  Transaction,
} from '@/types/database';
import { getCategoryIcon } from '@/constants/categoryIcons';
import {
  buildMonthlyCalendarWeeks,
  calculateSpendingGoalAllowance,
} from '@/utils/planningSpendingGoal';
import {
  numberToCurrencyMaskBRL,
  parseCurrencyMaskBRL,
} from '@/utils/currencyMask';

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

function getStoredCcMode(mode: 'purchase_date' | 'due_date'): BudgetCreditCardMode {
  return mode === 'purchase_date' ? 'purchase_date' : 'invoice_date';
}

export default function PlanningScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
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
  const [spendingGoal, setSpendingGoal] = useState<PlanningSpendingGoal | null>(null);
  const [monthlyTransactions, setMonthlyTransactions] = useState<Transaction[]>([]);

  const yearMonth = useMemo(() => getYearMonth(selectedDate), [selectedDate]);

  const loadPlanning = useCallback(() => {
    if (!userId) {
      setProgress(EMPTY_PROGRESS);
      setCategories([]);
      setPlannedMonths([]);
      setMonthlyTotal(null);
      setSpendingGoal(null);
      setMonthlyTransactions([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const profile = getLocalProfile(userId);
      const mode = getStoredCcMode(profile?.planning_cc_mode ?? 'due_date');
      setCcMode(mode);
      setCategories(getCategoriesByUser(userId, 'expense'));
      setPlannedMonths(getBudgetMonthsByUser(userId));
      setMonthlyTotal(getMonthlyBudgetTotal(userId, yearMonth));
      setProgress(getMonthlyBudgetsWithProgress(userId, yearMonth, mode));
      setSpendingGoal(getPlanningSpendingGoal(userId));
      setMonthlyTransactions(getTransactionsByMonth(userId, yearMonth, null));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Não foi possível carregar o planejamento.');
      setProgress(EMPTY_PROGRESS);
    } finally {
      setIsLoading(false);
    }
  }, [userId, yearMonth]);

  useFocusEffect(
    useCallback(() => {
      loadPlanning();
    }, [loadPlanning])
  );

  useEffect(() => {
    if (!menuVisible && !editorVisible && !copyPickerVisible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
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
  }, [copyPickerVisible, editorVisible, menuVisible]);

  const monthTitle = `${MONTH_NAMES_PT[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
  const progressWidth = Math.min(Math.max(progress.percentage, 0), 100);
  const paidWidth =
    progress.totalLimit > 0
      ? Math.min((progress.totalPaid / progress.totalLimit) * 100, progressWidth)
      : 0;
  const pendingWidth =
    progress.totalLimit > 0
      ? Math.max(0, Math.min((progress.totalPending / progress.totalLimit) * 100, progressWidth - paidWidth))
      : 0;
  const hasPlanning = progress.budgets.length > 0 || monthlyTotal !== null;
  const selectedGoalCategory = spendingGoal?.target_category_id
    ? categories.find((category) => category.id === spendingGoal.target_category_id) ?? null
    : null;
  const spendingGoalTarget = spendingGoal?.target_category_id
    ? progress.budgets.find(
        (item) => item.category.id === spendingGoal.target_category_id
      )
    : null;
  const spendingGoalBudget = spendingGoal?.target_category_id
    ? spendingGoalTarget?.limitAmount ?? 0
    : progress.totalLimit;
  const spendingGoalSpent = spendingGoal?.target_category_id
    ? spendingGoalTarget?.totalSpent ?? 0
    : progress.totalSpent;
  const spendingGoalFrequency = spendingGoal?.frequency ?? 'weekly';
  const spendingGoalAllowance = calculateSpendingGoalAllowance(
    yearMonth,
    spendingGoalBudget,
    spendingGoalSpent,
    spendingGoalFrequency
  );
  const dailyExpensesMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const transaction of monthlyTransactions) {
      if (
        transaction.type !== 'expense' ||
        transaction.is_ignored ||
        transaction.sync_status === 'deleted'
      ) continue;
      if (
        spendingGoal?.target_category_id &&
        transaction.category_id !== spendingGoal.target_category_id
      ) continue;
      const day = transaction.date.slice(8, 10);
      map[day] = (map[day] ?? 0) + Math.abs(transaction.amount);
    }
    return map;
  }, [monthlyTransactions, spendingGoal?.target_category_id]);
  const calendarWeeks = useMemo(
    () =>
      buildMonthlyCalendarWeeks(
        yearMonth,
        spendingGoalBudget,
        dailyExpensesMap
      ),
    [dailyExpensesMap, spendingGoalBudget, yearMonth]
  );
  const currentCalendarWeek =
    calendarWeeks.find((week) => week.isCurrentWeek) ?? calendarWeeks[0] ?? null;

  function changeMonth(offset: number) {
    setSelectedDate((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
  }

  function handleCopyMonth(sourceMonth: string) {
    if (!userId) return;
    try {
      const copiedCount = copyBudgetMonthOffline(userId, sourceMonth, yearMonth);
      setCopyPickerVisible(false);
      loadPlanning();
      Alert.alert(
        copiedCount > 0 ? 'Planejamento copiado' : 'Planejamento atualizado',
        copiedCount > 0
          ? `${copiedCount} ${copiedCount === 1 ? 'orçamento foi copiado' : 'orçamentos foram copiados'} para ${monthTitle}.`
          : `Não havia limites de categoria novos para copiar para ${monthTitle}.`
      );
    } catch (error) {
      Alert.alert(
        'Não foi possível copiar o planejamento',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
    }
  }

  function handleCompleteWizard(totalAmount: number, allocations: Record<string, number>): boolean {
    if (!userId) return false;
    try {
      const allocated = Object.values(allocations).reduce((total, amount) => total + amount, 0);
      if (allocated > totalAmount) {
        Alert.alert(
          'Distribuição acima do total',
          'Reduza os valores distribuídos ou aumente o orçamento total.'
        );
        return false;
      }
      upsertMonthlyBudgetTotalOffline(userId, yearMonth, totalAmount);
      Object.entries(allocations).forEach(([categoryId, amount]) => {
        if (amount > 0) {
          upsertBudgetOffline({ userId, categoryId, month: yearMonth, limitAmount: amount });
        }
      });
      loadPlanning();
      return true;
    } catch (error) {
      Alert.alert(
        'Não foi possível concluir o planejamento',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
      return false;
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

  function handleModeChange(mode: BudgetCreditCardMode) {
    if (!userId) return;
    try {
      updatePlanningCreditCardModeOffline(userId, mode);
      setCcMode(mode);
      setMenuVisible(false);
      setProgress(getMonthlyBudgetsWithProgress(userId, yearMonth, mode));
    } catch (error) {
      Alert.alert(
        'Não foi possível atualizar a configuração',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
    }
  }

  function handleSpendingGoalChange(
    frequency: SpendingGoalFrequency,
    targetCategoryId: string | null
  ) {
    if (!userId) return;
    try {
      setSpendingGoal(
        updatePlanningSpendingGoalOffline({ userId, frequency, targetCategoryId })
      );
    } catch (error) {
      Alert.alert(
        'Não foi possível salvar a meta de gastos',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
    }
  }

  function handleDeleteMonthPlanning(targetMonth = yearMonth) {
    if (!userId) return;
    const [year, month] = targetMonth.split('-').map(Number);
    const title = `${MONTH_NAMES_PT[month - 1]} ${year}`;
    Alert.alert(
      'Excluir planejamento mensal?',
      `Todos os orçamentos e metas planejadas para ${title} serão excluídos.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: () => {
            try {
              deleteBudgetMonthOffline(userId, targetMonth);
              setMenuVisible(false);
              loadPlanning();
            } catch (error) {
              Alert.alert(
                'Não foi possível excluir o planejamento',
                error instanceof Error ? error.message : 'Tente novamente.'
              );
            }
          },
        },
      ]
    );
  }

  function handleCopyPreviousMonth() {
    if (!userId) return;
    try {
      const copiedCount = copyPreviousMonthBudgetsOffline(userId, yearMonth);
      setMenuVisible(false);
      loadPlanning();
      Alert.alert(
        copiedCount > 0 ? 'Planejamento copiado' : 'Nada para copiar',
        copiedCount > 0
          ? `${copiedCount} ${copiedCount === 1 ? 'orçamento foi copiado' : 'orçamentos foram copiados'} para ${monthTitle}.`
          : 'O mês anterior não tem orçamentos novos para este mês.'
      );
    } catch (error) {
      Alert.alert(
        'Não foi possível copiar o planejamento',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
    }
  }

  function handleSaveBudget(categoryId: string, limitAmount: number) {
    if (!userId) throw new Error('Usuário não identificado.');
    upsertBudgetOffline({ userId, categoryId, month: yearMonth, limitAmount });
    setEditorVisible(false);
    loadPlanning();
  }

  function handleDeleteBudget() {
    if (!editingBudget || !userId) return;
    Alert.alert(
      'Remover orçamento?',
      `O orçamento de ${editingBudget.category.name} será removido deste mês.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Remover',
          style: 'destructive',
          onPress: () => {
            try {
              deleteBudgetOffline(editingBudget.budget.id, userId);
              setEditorVisible(false);
              loadPlanning();
            } catch (error) {
              Alert.alert(
                'Não foi possível remover o orçamento',
                error instanceof Error ? error.message : 'Tente novamente.'
              );
            }
          },
        },
      ]
    );
  }

  return (
    <View className="flex-1 bg-background-light dark:bg-background-dark">
      <SafeAreaView className="flex-1" edges={[]}>
        <View
          className="bg-primary px-5 pb-5"
          style={{ paddingTop: Math.max(insets.top, 20) + 10 }}
        >
          <View className="flex-row items-center justify-between">
            <View>
              <Text className="text-2xl font-extrabold text-white">Mensal</Text>
              <Text className="mt-1 text-sm text-white/75">Planeje seus gastos por categoria</Text>
            </View>
            <Pressable
              onPress={() => setMenuVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Opções do planejamento"
              className="h-10 w-10 items-center justify-center rounded-full bg-white/15"
            >
              <MoreVertical size={21} color="#FFFFFF" />
            </Pressable>
          </View>
          <View className="mt-4 flex-row items-center justify-between">
            <Pressable
              onPress={() => changeMonth(-1)}
              accessibilityRole="button"
              accessibilityLabel="Mês anterior"
              className="h-10 w-10 items-center justify-center rounded-full bg-white/15 active:opacity-70"
            >
              <ChevronLeft size={20} color="#FFFFFF" />
            </Pressable>
            <Text className="text-sm font-bold capitalize text-white">{monthTitle}</Text>
            <Pressable
              onPress={() => changeMonth(1)}
              accessibilityRole="button"
              accessibilityLabel="Próximo mês"
              className="h-10 w-10 items-center justify-center rounded-full bg-white/15 active:opacity-70"
            >
              <ChevronRight size={20} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>

        <View className="flex-1">
          {isLoading ? (
            <View className="items-center py-12">
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : loadError ? (
            <View className="items-center rounded-3xl bg-card-light px-5 py-9 dark:bg-card-dark">
              <Text className="text-center text-sm font-medium text-expense">{loadError}</Text>
              <Pressable onPress={loadPlanning} className="mt-4 rounded-full bg-primary/10 px-4 py-2">
                <Text className="text-sm font-bold text-primary dark:text-primary-light">Tentar novamente</Text>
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
                className="mb-5 rounded-3xl bg-card-light p-5 dark:bg-card-dark"
                style={{ borderWidth: 1, borderColor: colors.border }}
              >
                <View className="mb-4 flex-row items-center gap-3">
                  <View className="h-11 w-11 items-center justify-center rounded-2xl bg-primary/10">
                    <CalendarDays size={22} color={colors.primary} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                      Planejamento total
                    </Text>
                    <Text className="text-xs capitalize text-slate-500 dark:text-slate-400">
                      {monthTitle}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-2">
                    <Text className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
                      {Math.round(progress.percentage)}%
                    </Text>
                    <Pressable
                      onPress={() => handleDeleteMonthPlanning(yearMonth)}
                      accessibilityRole="button"
                      accessibilityLabel="Excluir planejamento deste mês"
                      className="h-10 w-10 items-center justify-center rounded-full bg-expense/10"
                    >
                      <Trash2 size={18} color={colors.expense} />
                    </Pressable>
                  </View>
                </View>

                <View className="flex-row justify-between">
                  <View>
                    <Text className="text-xs text-slate-500 dark:text-slate-400">Restam</Text>
                    <Text
                      className="mt-1 text-xl font-extrabold"
                      style={{ color: progress.totalRemaining < 0 ? colors.expense : colors.text }}
                    >
                      {formatCurrencyBRL(progress.totalRemaining)}
                    </Text>
                  </View>
                  <View className="items-end">
                    <Text className="text-xs text-slate-500 dark:text-slate-400">Disponível por dia</Text>
                    <Text
                      className="mt-1 text-xl font-extrabold"
                      style={{ color: progress.dailyAvailable < 0 ? colors.expense : colors.text }}
                    >
                      {formatCurrencyBRL(progress.dailyAvailable)}
                    </Text>
                  </View>
                </View>

                <View
                  className="mt-5 h-2.5 flex-row overflow-hidden rounded-full"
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
                className="mb-5 rounded-3xl bg-card-light p-5 dark:bg-card-dark"
                style={{ borderWidth: 1, borderColor: colors.border }}
              >
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 pr-3">
                    <Text className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                      Meta de controle de gastos
                    </Text>
                    <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {selectedGoalCategory ? selectedGoalCategory.name : null}
                    </Text>
                  </View>
                  <Text className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-extrabold text-primary">
                    {spendingGoalFrequency === 'weekly'
                      ? `Semanal (${calendarWeeks.length} sem. no mês)`
                      : 'Diária'}
                  </Text>
                </View>

                <View className="mt-4 flex-row rounded-xl bg-background-light p-1 dark:bg-background-dark">
                  {([
                    { value: 'weekly', label: 'Semanal' },
                    { value: 'daily', label: 'Diária' },
                  ] as const).map((option) => {
                    const selected = spendingGoalFrequency === option.value;
                    return (
                      <Pressable
                        key={option.value}
                        onPress={() =>
                          handleSpendingGoalChange(
                            option.value,
                            spendingGoal?.target_category_id ?? null
                          )
                        }
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        className={`flex-1 items-center rounded-lg px-3 py-2.5 ${
                          selected ? 'bg-primary' : ''
                        }`}
                      >
                        <Text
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

                <Text className="mb-2 mt-4 text-xs font-bold text-slate-600 dark:text-slate-300">
                  Alvo da meta
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingRight: 4 }}
                >
                  <Pressable
                    onPress={() => handleSpendingGoalChange(spendingGoalFrequency, null)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: !spendingGoal?.target_category_id }}
                    className={`rounded-full border px-3.5 py-2.5 ${
                      !spendingGoal?.target_category_id
                        ? 'border-primary bg-primary/10'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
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
                          handleSpendingGoalChange(spendingGoalFrequency, category.id)
                        }
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        className={`rounded-full border px-3.5 py-2.5 ${
                          selected
                            ? 'border-primary bg-primary/10'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <Text
                          className={`text-xs font-bold ${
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

                <View className="mt-4 flex-row items-end justify-between rounded-2xl bg-background-light p-4 dark:bg-background-dark">
                  <View className="flex-1 pr-3">
                    <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {spendingGoalFrequency === 'weekly'
                        ? 'Disponível nesta semana'
                        : 'Disponível por dia'}
                    </Text>
                    <Text className="mt-1 text-xl font-extrabold text-primary">
                      {formatCurrencyBRL(
                        spendingGoalFrequency === 'weekly'
                          ? currentCalendarWeek?.availableAmount ?? 0
                          : spendingGoalAllowance.availableAmount
                      )}
                    </Text>
                  </View>
                  <View className="items-end">
                    <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Base planejada
                    </Text>
                    <Text className="mt-1 text-xs font-bold text-slate-800 dark:text-slate-100">
                      {formatCurrencyBRL(
                        spendingGoalFrequency === 'weekly'
                          ? currentCalendarWeek?.plannedAmount ??
                            spendingGoalAllowance.plannedPerWeek
                          : spendingGoalBudget /
                              Math.max(1, spendingGoalAllowance.daysInMonth)
                      )}
                      {spendingGoalFrequency === 'weekly' ? ' / semana' : ' / dia'}
                    </Text>
                  </View>
                </View>
                {spendingGoalFrequency === 'weekly' ? (
                  <View className="mt-3 gap-2">
                    {calendarWeeks.map((week) => (
                      <View
                        key={week.weekNumber}
                        className={`flex-row items-center rounded-xl px-3 py-2.5 ${
                          week.isCurrentWeek
                            ? 'bg-primary/10'
                            : 'bg-background-light dark:bg-background-dark'
                        }`}
                      >
                        <View className="flex-1 pr-2">
                          <Text
                            className={`text-xs font-semibold ${
                              week.isCurrentWeek
                                ? 'text-primary'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Semana {week.weekNumber} · {week.rangeLabel}
                          </Text>
                        </View>
                        <Text
                          className={`text-xs font-extrabold ${
                            week.availableAmount < 0
                              ? 'text-expense'
                              : week.isCurrentWeek
                                ? 'text-primary'
                                : 'text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {formatCurrencyBRL(week.availableAmount)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                {spendingGoal?.target_category_id && !spendingGoalTarget ? (
                  <Text className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Defina um orçamento para esta categoria para calcular sua meta.
                  </Text>
                ) : null}
              </View>

              <View className="mb-3 flex-row items-center justify-between">
                <Text className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Orçamentos por categoria
                </Text>
                <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {progress.budgets.length}
                </Text>
              </View>

              {progress.budgets.length === 0 ? (
                <View className="mb-4 items-center rounded-3xl border border-dashed border-slate-300 bg-card-light px-6 py-8 dark:border-slate-700 dark:bg-card-dark">
                  <View className="mb-3 h-12 w-12 items-center justify-center rounded-full bg-income/10">
                    <Target size={23} color={colors.income} />
                  </View>
                  <Text className="text-center text-sm font-bold text-slate-900 dark:text-slate-100">
                    Seu planejamento começa aqui
                  </Text>
                  <Text className="mt-1 text-center text-xs leading-5 text-slate-500 dark:text-slate-400">
                    Defina um limite para cada categoria e acompanhe o que já gastou e o que está previsto.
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
                <Plus size={18} color="#FFFFFF" />
                <Text className="text-sm font-extrabold text-white">DEFINIR NOVO ORÇAMENTO</Text>
              </Pressable>
              </>
            </ScrollView>
          )}
        </View>

        {menuVisible ? (
          <View style={[StyleSheet.absoluteFill, { zIndex: 40, elevation: 40 }]}>
            <Pressable
              onPress={() => setMenuVisible(false)}
              accessibilityLabel="Fechar opções"
              style={[StyleSheet.absoluteFill, { backgroundColor: 'transparent' }]}
            />
            <View
              className="absolute rounded-2xl bg-card-light p-3 shadow-lg dark:bg-card-dark"
              style={{
                top: 56,
                right: 16,
                width: 290,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Pressable
                onPress={handleCopyPreviousMonth}
                className="rounded-xl px-3 py-3 active:bg-primary/10"
              >
                <Text className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Copiar planejamento do mês anterior
                </Text>
              </Pressable>
              {hasPlanning ? (
                <Pressable
                  onPress={() => handleDeleteMonthPlanning(yearMonth)}
                  className="mt-1 flex-row items-center gap-2 rounded-xl px-3 py-3 active:bg-expense/10"
                >
                  <Trash2 size={17} color={colors.expense} />
                  <Text className="text-sm font-semibold text-expense">
                    Excluir planejamento deste mês
                  </Text>
                </Pressable>
              ) : null}
              <View className="my-1 border-t border-slate-200 dark:border-slate-700" />
              <Text className="px-3 pb-2 pt-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Despesas no cartão
              </Text>
              <ModeOption
                label="Pela data da compra"
                selected={ccMode === 'purchase_date'}
                colors={colors}
                onPress={() => handleModeChange('purchase_date')}
              />
              <ModeOption
                label="Pela data da fatura"
                selected={ccMode === 'invoice_date'}
                colors={colors}
                onPress={() => handleModeChange('invoice_date')}
              />
            </View>
          </View>
        ) : null}
      </SafeAreaView>

      {editorVisible ? (
        <BudgetEditorSheet
          categories={categories}
          budget={editingBudget}
          colors={colors}
          onClose={() => setEditorVisible(false)}
          onSave={handleSaveBudget}
          onDelete={editingBudget ? handleDeleteBudget : undefined}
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
          colors={colors}
          onClose={() => setCopyPickerVisible(false)}
          onSelect={handleCopyMonth}
        />
      ) : null}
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
  onComplete: (totalAmount: number, allocations: Record<string, number>) => boolean;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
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
  const allocatedTotal = Object.values(numericAllocations).reduce(
    (sum, value) => sum + value,
    0
  );
  const remaining = numericTotal - allocatedTotal;
  const distributedPercentage = numericTotal > 0
    ? Math.min((allocatedTotal / numericTotal) * 100, 100)
    : 0;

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
    const currentValue = numericAllocations[categoryId] ?? 0;
    setAllocations((current) => ({
      ...current,
      [categoryId]: numberToCurrencyMaskBRL(Math.max(0, currentValue + delta)),
    }));
  }

  function finish() {
    if (numericTotal <= 0) {
      Alert.alert('Orçamento inválido', 'Informe um valor total maior que zero.');
      return;
    }
    if (allocatedTotal > numericTotal) {
      Alert.alert(
        'Distribuição acima do total',
        'Reduza os valores distribuídos antes de concluir.'
      );
      return;
    }
    const values = Object.fromEntries(
      Object.entries(numericAllocations).filter(([, amount]) => amount > 0)
    );
    if (onComplete(numericTotal, values)) moveTo(1);
  }

  return (
    <View className="flex-1">
      <View className="px-[18px] pb-3 pt-4">
        <Text className="mb-2 text-xs font-extrabold uppercase tracking-wider text-primary">
          Passo {step} de 4
        </Text>
        <View className="h-1.5 flex-row gap-1 overflow-hidden rounded-full">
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
          className="rounded-3xl bg-card-light p-5 dark:bg-card-dark"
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
                <Plus size={19} color="#FFFFFF" />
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
                <CalendarDays size={18} color={colors.primary} />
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
                    className="flex-1 items-center rounded-xl bg-primary/10 px-2 py-2.5"
                  >
                    <Text className="text-xs font-bold text-primary">{suggestion.label}</Text>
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
                  <Text className="text-xs font-bold text-primary">Selecionar todas</Text>
                </Pressable>
                <Pressable
                  onPress={() => setSelectedCategoryIds([])}
                  className="flex-1 items-center rounded-xl bg-slate-100 px-3 py-3 dark:bg-slate-700"
                >
                  <Text className="text-xs font-bold text-slate-600 dark:text-slate-200">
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
                      className="min-h-14 flex-row items-center rounded-2xl border px-3"
                      style={{
                        borderColor: selected ? category.color : colors.border,
                        backgroundColor: selected ? `${category.color}12` : colors.background,
                      }}
                    >
                      <View
                        className="mr-3 h-10 w-10 items-center justify-center rounded-full"
                        style={{ backgroundColor: `${category.color}20` }}
                      >
                        {React.createElement(Icon, { size: 20, color: category.color })}
                      </View>
                      <Text className="flex-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                        {category.name}
                      </Text>
                      {selected ? (
                        <Animated.View entering={FadeInDown.duration(140)}>
                          <Check size={18} color={category.color} />
                        </Animated.View>
                      ) : null}
                    </Pressable>
                  );
                })}
                {categories.length === 0 ? (
                  <Text className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    Cadastre categorias de despesa para montar um planejamento.
                  </Text>
                ) : null}
              </View>
              <Text className="mt-3 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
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
              <View className="mt-5 gap-2">
                {selectedCategories.map((category) => {
                  const Icon = getCategoryIcon(category.icon);
                  return (
                    <View
                      key={category.id}
                      className="flex-row items-center rounded-2xl border p-3"
                      style={{ borderColor: colors.border, backgroundColor: colors.background }}
                    >
                      <View
                        className="mr-3 h-10 w-10 items-center justify-center rounded-full"
                        style={{ backgroundColor: `${category.color}20` }}
                      >
                        {React.createElement(Icon, { size: 20, color: category.color })}
                      </View>
                      <View className="flex-1">
                        <Text className="mb-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                          {category.name}
                        </Text>
                        <CalculatorAmountField
                          label="Limite da categoria"
                          value={parseCurrencyMaskBRL(allocations[category.id] ?? '0')}
                          onChangeValue={(value) => updateAllocation(category.id, value)}
                          className="rounded-xl border px-3 py-2"
                          labelClassName="text-[10px] font-medium text-slate-500 dark:text-slate-400"
                          valueContainerClassName="mt-0.5 min-h-7 flex-row items-center"
                          valueClassName="text-sm font-bold text-slate-900 dark:text-slate-100"
                        />
                      </View>
                      <View className="ml-2 gap-1">
                        <Pressable
                          onPress={() => adjustAllocation(category.id, 50)}
                          accessibilityLabel={`Adicionar R$ 50 ao limite de ${category.name}`}
                          className="h-7 w-11 items-center justify-center rounded-lg bg-primary/10"
                        >
                          <Text className="text-[10px] font-extrabold text-primary">+50</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => adjustAllocation(category.id, -50)}
                          accessibilityLabel={`Retirar R$ 50 do limite de ${category.name}`}
                          className="h-7 w-11 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-700"
                        >
                          <Text className="text-[10px] font-extrabold text-slate-600 dark:text-slate-200">−50</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
              {remaining < 0 ? (
                <Text className="mt-3 text-xs font-semibold text-expense">
                  A distribuição ultrapassou o total planejado.
                </Text>
              ) : null}
            </>
          )}
        </Animated.View>
      </CalculatorScrollView>

      {step === 4 ? (
        <View className="mx-[18px] mb-3 rounded-2xl border p-4" style={{ borderColor: colors.border }}>
          <View className="flex-row items-center justify-between">
            <View>
              <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">Distribuído</Text>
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
          <View className="mt-3 h-2 overflow-hidden rounded-full" style={{ backgroundColor: colors.border }}>
            <AnimatedAmountBar width={distributedPercentage} color={colors.primary} />
          </View>
        </View>
      ) : null}

      {step > 1 ? (
        <View className="flex-row gap-3 px-[18px] pb-3 pt-2">
          <Pressable
            onPress={() => moveTo((step - 1) as 1 | 2 | 3 | 4)}
            className="min-h-13 flex-1 flex-shrink items-center justify-center rounded-2xl border px-5 py-4"
            style={{ borderColor: colors.border }}
          >
            <Text className="text-sm font-bold text-slate-600 dark:text-slate-300">VOLTAR</Text>
          </Pressable>
          {step < 4 ? (
            <Pressable
              onPress={() => {
                if (step === 2) {
                  if (numericTotal <= 0) {
                    Alert.alert('Valor inválido', 'Informe um orçamento total maior que zero.');
                    return;
                  }
                  moveTo(3);
                } else {
                  if (selectedCategoryIds.length === 0) {
                    Alert.alert('Categorias obrigatórias', 'Selecione ao menos uma categoria.');
                    return;
                  }
                  moveTo(4);
                }
              }}
              className="min-h-13 flex-1 flex-shrink items-center justify-center rounded-2xl bg-primary px-5 py-4"
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                className="text-sm font-extrabold text-white"
              >
                {step === 3
                  ? `DISTRIBUIR VALORES (${selectedCategoryIds.length} SELECIONADAS)`
                  : 'ESCOLHER CATEGORIAS'}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={finish}
              disabled={remaining < 0 || numericTotal <= 0}
              className="min-h-13 flex-1 flex-shrink items-center justify-center rounded-2xl bg-primary px-5 py-4"
              style={{ opacity: remaining < 0 || numericTotal <= 0 ? 0.55 : 1 }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                className="text-sm font-extrabold text-white"
              >
                CONCLUIR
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
      <Text className="text-xs font-extrabold uppercase tracking-wider" style={{ color: colors.primary }}>
        {step}
      </Text>
      <Text className="mt-2 text-xl font-extrabold text-slate-900 dark:text-slate-100">{title}</Text>
      <Text className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</Text>
    </View>
  );
}

function CopyMonthSheet({
  months,
  targetMonth,
  colors,
  onClose,
  onSelect,
}: {
  months: BudgetMonthSummary[];
  targetMonth: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onClose: () => void;
  onSelect: (month: string) => void;
}) {
  const [year, month] = targetMonth.split('-').map(Number);
  const previousMonth = getYearMonth(new Date(year, month - 2, 1));
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 60, elevation: 60 }]}>
      <Pressable
        onPress={onClose}
        accessibilityLabel="Fechar seletor de mês"
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }]}
      />
      <View className="flex-1 justify-end">
        <Animated.View
          entering={SlideInDown.duration(220)}
          className="max-h-[78%] rounded-t-[28px] px-5 pb-6 pt-4"
          style={{ backgroundColor: colors.background }}
        >
          <View className="mb-4 flex-row items-center justify-between">
            <View>
              <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                Copiar planejamento
              </Text>
              <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Escolha um mês já planejado
              </Text>
            </View>
            <Pressable onPress={onClose} className="px-2 py-2">
              <Text className="text-sm font-bold" style={{ color: colors.primary }}>Fechar</Text>
            </Pressable>
          </View>
          <ScrollView showsVerticalScrollIndicator={false}>
            {months.map((item) => {
              const [itemYear, itemMonth] = item.referenceMonth.split('-').map(Number);
              const label = `${MONTH_NAMES_PT[itemMonth - 1]} ${itemYear}`;
              const isPrevious = item.referenceMonth === previousMonth;
              return (
                <Pressable
                  key={item.referenceMonth}
                  onPress={() => onSelect(item.referenceMonth)}
                  accessibilityRole="button"
                  className="mb-2 min-h-14 flex-row items-center rounded-2xl border px-4"
                  style={{ borderColor: isPrevious ? colors.primary : colors.border, backgroundColor: colors.card }}
                >
                  <CalendarDays size={19} color={isPrevious ? colors.primary : colors.textMuted} />
                  <Text className="ml-3 flex-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {label}
                  </Text>
                  {isPrevious ? (
                    <Text className="mr-2 text-[10px] font-extrabold text-primary">MÊS ANTERIOR</Text>
                  ) : null}
                  <Text className="text-xs text-slate-500 dark:text-slate-400">
                    {item.budgetCount} categorias
                  </Text>
                </Pressable>
              );
            })}
            {months.length === 0 ? (
              <Text className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Não há outros meses com planejamento salvo.
              </Text>
            ) : null}
          </ScrollView>
        </Animated.View>
      </View>
    </View>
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
  return (
    <Animated.View
      className={className}
      style={[{ backgroundColor: color }, animatedStyle]}
    />
  );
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
      <View className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      <Text className="text-[10px] font-medium" style={{ color: textColor }}>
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
    item.limitAmount > 0
      ? Math.min((item.paidAmount / item.limitAmount) * 100, 100)
      : 0;
  const pendingPercentage =
    item.limitAmount > 0
      ? Math.max(
          0,
          Math.min(
            (item.plannedOrPendingAmount / item.limitAmount) * 100,
            100 - paidPercentage
          )
        )
      : 0;
  const paidColor = exceeded ? colors.expense : '#087F5B';
  const pendingColor = exceeded ? `${colors.expense}70` : '#8DD8B8';

  return (
    <Animated.View entering={FadeInDown.duration(180)}>
    <Pressable
      onPress={onPress}
      className="mb-3 rounded-2xl bg-card-light p-4 active:opacity-80 dark:bg-card-dark"
      style={{ borderWidth: 1, borderColor: colors.border }}
    >
      <View className="flex-row items-center">
        <View
          className="mr-3 h-10 w-10 items-center justify-center rounded-full"
          style={{ backgroundColor: `${item.category.color}20` }}
        >
          {React.createElement(Icon, { size: 19, color: item.category.color })}
        </View>
        <View className="flex-1">
          <Text className="text-sm font-bold text-slate-900 dark:text-slate-100" numberOfLines={1}>
            {item.category.name}
          </Text>
          <Text
            className="mt-0.5 text-xs font-semibold"
            style={{ color: exceeded ? colors.expense : colors.textMuted }}
          >
            {exceeded
              ? `Excedeu ${formatCurrencyBRL(Math.abs(item.remaining))}`
              : `Restam ${formatCurrencyBRL(item.remaining)}`}
          </Text>
        </View>
        <ChevronRight size={17} color={colors.textMuted} />
      </View>
      <View
        className="mt-3 h-2 flex-row overflow-hidden rounded-full"
        style={{ backgroundColor: colors.border }}
      >
        <AnimatedAmountBar width={paidPercentage} color={paidColor} className="h-full" />
        <AnimatedAmountBar width={pendingPercentage} color={pendingColor} className="h-full" />
      </View>
      <Text className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
        {formatCurrencyBRL(item.totalSpent)} gasto de {formatCurrencyBRL(item.limitAmount)}
      </Text>
    </Pressable>
    </Animated.View>
  );
}

function ModeOption({
  label,
  selected,
  colors,
  onPress,
}: {
  label: string;
  selected: boolean;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} className="flex-row items-center justify-between rounded-xl px-3 py-2.5">
      <Text className="text-sm text-slate-700 dark:text-slate-200">{label}</Text>
      {selected ? <Check size={17} color={colors.primary} /> : null}
    </Pressable>
  );
}

function BudgetEditorSheet({
  categories,
  budget,
  colors,
  onClose,
  onSave,
  onDelete,
  onManageCategories,
}: {
  categories: Category[];
  budget: BudgetCategoryProgress | null;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onClose: () => void;
  onSave: (categoryId: string, limitAmount: number) => void;
  onDelete?: () => void;
  onManageCategories: () => void;
}) {
  const [categoryId, setCategoryId] = useState(
    budget?.category.id ?? categories[0]?.id ?? ''
  );
  const [limit, setLimit] = useState(
    numberToCurrencyMaskBRL(budget?.limitAmount ?? 0)
  );
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function handleSave() {
    const parsedLimit = parseCurrencyMaskBRL(limit);
    if (!categoryId) {
      setError('Selecione uma categoria.');
      return;
    }
    if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      setError('Informe um limite maior que zero.');
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      onSave(categoryId, parsedLimit);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível salvar o orçamento.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50 }]}>
      <Pressable
        onPress={onClose}
        accessibilityLabel="Fechar orçamento"
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)' }]}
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
                <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                  {budget ? 'Editar orçamento' : 'Novo orçamento'}
                </Text>
                <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Defina o limite para este mês
                </Text>
              </View>
              <Pressable
                onPress={onClose}
                accessibilityLabel="Cancelar"
                className="h-10 w-10 items-center justify-center rounded-full bg-card-light dark:bg-card-dark"
              >
                <Text className="text-xl text-slate-500 dark:text-slate-300">×</Text>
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
                className="mb-4 h-16 justify-center rounded-2xl border border-slate-200 bg-card-light px-4 dark:border-slate-700 dark:bg-card-dark"
                valueClassName="text-2xl font-extrabold text-slate-900 dark:text-slate-100"
              />
              <Text className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                Categoria de despesa
              </Text>
              {budget ? (
                <View className="mb-5 flex-row items-center rounded-2xl bg-card-light p-3 dark:bg-card-dark">
                  <CategoryBadge category={budget.category} />
                  <Text className="ml-3 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {budget.category.name}
                  </Text>
                </View>
              ) : categories.length === 0 ? (
                <View className="mb-5 items-center rounded-2xl bg-card-light px-4 py-6 dark:bg-card-dark">
                  <Text className="text-center text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Nenhuma categoria de despesa disponível
                  </Text>
                  <Pressable onPress={onManageCategories} className="mt-3 rounded-full bg-primary/10 px-4 py-2">
                    <Text className="text-xs font-bold text-primary dark:text-primary-light">
                      Gerenciar categorias
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <View className="mb-5 flex-row flex-wrap gap-2">
                  {categories.map((category) => {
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
              {error ? <Text className="mt-2 text-xs text-expense">{error}</Text> : null}

              {onDelete ? (
                <Pressable
                  onPress={onDelete}
                  className="mt-5 flex-row items-center justify-center gap-2 rounded-2xl border border-expense/30 py-3"
                >
                  <Trash2 size={16} color={colors.expense} />
                  <Text className="text-sm font-bold text-expense">Remover orçamento</Text>
                </Pressable>
              ) : null}
            </CalculatorScrollView>
            <Pressable
              onPress={handleSave}
              disabled={isSaving || categories.length === 0}
              className="mb-3 items-center rounded-2xl bg-primary py-4 active:opacity-80"
              style={{ opacity: isSaving || categories.length === 0 ? 0.6 : 1 }}
            >
              <Text className="text-sm font-extrabold text-white">
                {isSaving ? 'SALVANDO...' : budget ? 'SALVAR ALTERAÇÕES' : 'DEFINIR ORÇAMENTO'}
              </Text>
            </Pressable>
          </SafeAreaView>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

function CategoryBadge({ category }: { category: Category }) {
  const Icon = getCategoryIcon(category.icon);
  return (
    <View
      className="h-10 w-10 items-center justify-center rounded-full"
      style={{ backgroundColor: `${category.color}20` }}
    >
      {React.createElement(Icon, { size: 18, color: category.color })}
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
      className="flex-row items-center gap-2 rounded-full border px-3 py-2"
      style={{
        borderColor: selected ? category.color : colors.border,
        backgroundColor: selected ? `${category.color}16` : colors.card,
      }}
    >
      <CategoryBadge category={category} />
      <Text
        className="max-w-[135px] text-xs font-semibold"
        style={{ color: selected ? category.color : colors.text }}
        numberOfLines={1}
      >
        {category.name}
      </Text>
    </Pressable>
  );
}

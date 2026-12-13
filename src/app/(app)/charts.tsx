import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useOnDataChangedWhenFocused } from '@/services/dataRefresh';
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react-native';
import {
  getCategoryBreakdownByMonth,
  getMonthlyCashflowHistory,
  getProfile,
  type CategoryBreakdownItem,
  type MonthlyCashflowPoint,
} from '@/services/supabaseRepository';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import { getCategoryIcon } from '@/constants/categoryIcons';

interface CategoryBreakdownByMonthItem {
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string;
  totalAmount: number;
  percentage: number;
}

interface MonthlyCashflowHistoryItem {
  yearMonth: string;
  label: string;
  incomeTotal: number;
  expenseTotal: number;
  balance: number;
}

type AppColors = ReturnType<typeof useAppTheme>['colors'];

const MONTH_LABELS_SHORT = [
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

function toCategoryViewItem(item: CategoryBreakdownItem): CategoryBreakdownByMonthItem {
  return {
    categoryId: item.category_id,
    categoryName: item.category_name,
    categoryColor: item.category_color,
    categoryIcon: item.category_icon,
    totalAmount: item.total,
    percentage: item.percentage,
  };
}

function toHistoryViewItem(point: MonthlyCashflowPoint): MonthlyCashflowHistoryItem {
  const [year, month] = point.monthKey.split('-');
  return {
    yearMonth: point.monthKey,
    label: `${MONTH_LABELS_SHORT[Number(month) - 1]} ${year}`,
    incomeTotal: point.income,
    expenseTotal: point.expense,
    balance: point.balance,
  };
}

type ChartMode = 'categories' | 'comparison';
type CategoryType = 'expense' | 'income';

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

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Saldo zerado fica neutro; positivo = receita; negativo = despesa. */
function getBalanceColor(value: number, colors: AppColors): string {
  if (Math.abs(value) < 0.005) return colors.textMuted;
  return value > 0 ? colors.income : colors.expense;
}

function createDonutSlices(
  categories: CategoryBreakdownByMonthItem[],
  circumference: number
): { item: CategoryBreakdownByMonthItem; offset: number }[] {
  let cumulativePercentage = 0;
  return categories.map((item) => {
    const slice = {
      item,
      offset: (circumference * cumulativePercentage) / 100,
    };
    cumulativePercentage += item.percentage;
    return slice;
  });
}

export default function ChartsScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const router = useRouter();
  const [mode, setMode] = useState<ChartMode>('categories');
  const [categoryType, setCategoryType] = useState<CategoryType>('expense');
  const [selectedDate, setSelectedDate] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [categories, setCategories] = useState<CategoryBreakdownByMonthItem[]>([]);
  const [history, setHistory] = useState<MonthlyCashflowHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const yearMonth = useMemo(() => getYearMonth(selectedDate), [selectedDate]);
  const monthLabel = `${MONTH_NAMES_PT[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;

  const loadCharts = useCallback(
    async (options?: { silent?: boolean }) => {
      // Descarta respostas antigas quando o usuário troca de mês/aba rapidamente.
      const requestId = ++requestIdRef.current;
      const isStale = () => requestId !== requestIdRef.current;

      if (!userId) {
        setCategories([]);
        setHistory([]);
        setIsLoading(false);
        return;
      }
      if (!options?.silent) setIsLoading(true);
      setLoadError(null);
      try {
        const [breakdown, cashflow] = await Promise.all([
          // Usa o mesmo modo de cartão do perfil, como Home e Planejamento.
          getProfile(userId).then((profile) =>
            getCategoryBreakdownByMonth(
              userId,
              yearMonth,
              categoryType,
              profile?.planning_cc_mode ?? undefined
            )
          ),
          getMonthlyCashflowHistory(userId, 6, yearMonth),
        ]);
        if (isStale()) return;
        setCategories(breakdown.map(toCategoryViewItem));
        setHistory(cashflow.map(toHistoryViewItem));
      } catch (error) {
        if (isStale()) return;
        const message =
          error instanceof Error ? error.message : 'Não foi possível carregar os gráficos.';
        setLoadError(message);
        setCategories([]);
        setHistory([]);
        Alert.alert('Erro ao carregar gráficos', message);
      } finally {
        if (!isStale()) setIsLoading(false);
      }
    },
    [categoryType, userId, yearMonth]
  );

  useFocusEffect(
    useCallback(() => {
      void loadCharts();
    }, [loadCharts])
  );

  useOnDataChangedWhenFocused(() => {
    void loadCharts({ silent: true });
  });

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadCharts({ silent: true });
    } finally {
      setIsRefreshing(false);
    }
  }, [loadCharts]);

  const categoryTotal = categories.reduce((sum, item) => sum + item.totalAmount, 0);

  function changeMonth(offset: number) {
    setSelectedDate((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
  }

  function openCategoryTransactions(item: CategoryBreakdownByMonthItem) {
    router.push({
      pathname: '/(app)/(tabs)/transactions',
      params: {
        categoryId: item.categoryId ?? 'uncategorized',
        categoryName: item.categoryName,
        type: categoryType,
        month: yearMonth,
      },
    } as Href);
  }

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark" edges={['top']}>
      <View className="bg-primary px-5 pb-4 pt-3">
        <View className="mb-4 flex-row items-center justify-between">
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Voltar"
            className="h-10 w-10 items-center justify-center rounded-full bg-white/15"
          >
            <ArrowLeft size={21} color="#FFFFFF" />
          </Pressable>
          <Text className="text-xl font-extrabold text-white">Gráficos</Text>
          <View className="h-10 w-10" />
        </View>
        <View className="flex-row rounded-xl bg-black/10 p-1">
          {([
            { id: 'categories', label: 'CATEGORIAS' },
            { id: 'comparison', label: 'COMPARATIVO' },
          ] as const).map(({ id, label }) => {
            const selected = mode === id;
            return (
              <Pressable
                key={id}
                onPress={() => setMode(id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                className={`flex-1 items-center rounded-lg px-2 py-2.5 ${selected ? 'bg-white' : ''}`}
              >
                <Text
                  className={`text-[11px] font-extrabold tracking-wide ${
                    selected ? 'text-primary' : 'text-white/80'
                  }`}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 18, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textMuted}
            colors={[colors.textMuted]}
          />
        }
      >
        {mode === 'categories' && (
          <>
            <View className="mb-4 flex-row rounded-full bg-card-light p-1 dark:bg-card-dark">
              {([
                { id: 'expense', label: 'Despesas por categoria' },
                { id: 'income', label: 'Receitas por categoria' },
              ] as const).map(({ id, label }) => {
                const selected = categoryType === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => setCategoryType(id)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    className={`flex-1 items-center rounded-full px-2 py-2.5 ${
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
            <MonthNavigator
              label={monthLabel}
              onPrevious={() => changeMonth(-1)}
              onNext={() => changeMonth(1)}
              mutedColor={colors.textMuted}
            />
            {isLoading ? (
              <LoadingCard />
            ) : loadError ? (
              <MessageCard message={loadError} />
            ) : (
              <CategoryChart
                categories={categories}
                total={categoryTotal}
                colors={colors}
                type={categoryType}
                onSelectCategory={openCategoryTransactions}
              />
            )}
          </>
        )}

        {mode === 'comparison' && (
          <>
            <MonthNavigator
              label={monthLabel}
              onPrevious={() => changeMonth(-1)}
              onNext={() => changeMonth(1)}
              mutedColor={colors.textMuted}
            />
            {isLoading ? (
              <LoadingCard />
            ) : loadError ? (
              <MessageCard message={loadError} />
            ) : (
              <CashflowChart history={history} colors={colors} />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function MonthNavigator({
  label,
  onPrevious,
  onNext,
  mutedColor,
}: {
  label: string;
  onPrevious: () => void;
  onNext: () => void;
  mutedColor: string;
}) {
  return (
    <View className="mb-4 flex-row items-center justify-between rounded-2xl bg-card-light px-3 py-2.5 dark:bg-card-dark">
      <Pressable
        onPress={onPrevious}
        accessibilityRole="button"
        accessibilityLabel="Mês anterior"
        className="h-9 w-9 items-center justify-center"
      >
        <ChevronLeft size={20} color={mutedColor} />
      </Pressable>
      <Text className="text-sm font-extrabold text-slate-800 dark:text-slate-100">{label}</Text>
      <Pressable
        onPress={onNext}
        accessibilityRole="button"
        accessibilityLabel="Próximo mês"
        className="h-9 w-9 items-center justify-center"
      >
        <ChevronRight size={20} color={mutedColor} />
      </Pressable>
    </View>
  );
}

function CategoryChart({
  categories,
  total,
  colors,
  type,
  onSelectCategory,
}: {
  categories: CategoryBreakdownByMonthItem[];
  total: number;
  colors: AppColors;
  type: CategoryType;
  onSelectCategory: (item: CategoryBreakdownByMonthItem) => void;
}) {
  const center = 110;
  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  const slices = createDonutSlices(categories, circumference);

  return (
    <View className="rounded-3xl bg-card-light p-5 dark:bg-card-dark">
      <Text className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
        {type === 'expense' ? 'Despesas por categoria' : 'Receitas por categoria'}
      </Text>
      <View className="my-4 items-center justify-center">
        <Svg width={220} height={220} viewBox="0 0 220 220">
          <Circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={colors.border}
            strokeWidth={24}
          />
          {slices.map(({ item, offset }) => {
            const segmentLength = (circumference * item.percentage) / 100;
            if (segmentLength <= 0) return null;
            return (
              <Circle
                key={item.categoryId ?? 'uncategorized'}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={item.categoryColor}
                strokeWidth={24}
                strokeDasharray={`${segmentLength} ${circumference - segmentLength}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
                rotation={-90}
                origin={`${center}, ${center}`}
              />
            );
          })}
        </Svg>
        <View className="absolute items-center">
          <Text className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Total
          </Text>
          <Text className="mt-1 text-lg font-extrabold text-slate-900 dark:text-slate-100">
            {formatCurrency(total)}
          </Text>
        </View>
      </View>

      {categories.length === 0 ? (
        <Text className="py-2 text-center text-sm text-slate-500 dark:text-slate-400">
          Nenhum lançamento neste mês.
        </Text>
      ) : (
        <View>
          {categories.map((item, index) => {
            const Icon = getCategoryIcon(item.categoryIcon);
            const percentageLabel = item.percentage.toLocaleString('pt-BR', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            });
            return (
              <Pressable
                key={item.categoryId ?? 'uncategorized'}
                onPress={() => onSelectCategory(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.categoryName}, ${formatCurrency(
                  item.totalAmount
                )}, ${percentageLabel}%. Ver lançamentos da categoria`}
                className={`flex-row items-center py-3 active:opacity-70 ${
                  index > 0 ? 'border-t border-slate-100 dark:border-slate-700' : ''
                }`}
              >
                <View
                  style={{ backgroundColor: `${item.categoryColor}20` }}
                  className="mr-3 h-10 w-10 items-center justify-center rounded-full"
                >
                  {React.createElement(Icon, { size: 18, color: item.categoryColor })}
                </View>
                <Text
                  numberOfLines={1}
                  className="flex-1 text-sm font-bold text-slate-800 dark:text-slate-100"
                >
                  {item.categoryName}
                </Text>
                <View className="items-end">
                  <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {formatCurrency(item.totalAmount)}
                  </Text>
                  <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {percentageLabel}%
                  </Text>
                </View>
                <ChevronRight size={16} color={colors.textMuted} style={{ marginLeft: 6 }} />
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

function CashflowChart({
  history,
  colors,
}: {
  history: MonthlyCashflowHistoryItem[];
  colors: AppColors;
}) {
  const maximum = Math.max(
    1,
    ...history.flatMap((month) => [month.incomeTotal, month.expenseTotal])
  );

  return (
    <View className="rounded-3xl bg-card-light p-5 dark:bg-card-dark">
      <Text className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
        Receitas x despesas
      </Text>
      <View className="mt-4 flex-row gap-5">
        <Legend color={colors.income} label="Receitas" />
        <Legend color={colors.expense} label="Despesas" />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: 20, paddingBottom: 4, gap: 10 }}
      >
        {history.map((month) => {
          const balanceColor = getBalanceColor(month.balance, colors);
          return (
            <View
              key={month.yearMonth}
              className="w-[108px] items-center"
              accessible
              accessibilityLabel={`${month.label}. Receitas ${formatCurrency(
                month.incomeTotal
              )}. Despesas ${formatCurrency(month.expenseTotal)}. Saldo ${formatCurrency(
                month.balance
              )}`}
            >
              <View className="h-36 w-full flex-row items-end justify-center gap-2 rounded-xl bg-slate-50 px-3 pb-2 dark:bg-slate-800">
                <View
                  style={{
                    height:
                      month.incomeTotal > 0
                        ? Math.max(3, (month.incomeTotal / maximum) * 124)
                        : 0,
                    backgroundColor: colors.income,
                  }}
                  className="w-7 rounded-t-md"
                />
                <View
                  style={{
                    height:
                      month.expenseTotal > 0
                        ? Math.max(3, (month.expenseTotal / maximum) * 124)
                        : 0,
                    backgroundColor: colors.expense,
                  }}
                  className="w-7 rounded-t-md"
                />
              </View>
              <Text className="mt-2 text-[10px] font-extrabold text-slate-600 dark:text-slate-300">
                {month.label}
              </Text>
              <Text
                numberOfLines={1}
                className="mt-1 w-full text-center text-[9px] text-emerald-700 dark:text-emerald-400"
              >
                + {formatCurrency(month.incomeTotal)}
              </Text>
              <Text
                numberOfLines={1}
                className="w-full text-center text-[9px] text-red-600 dark:text-red-400"
              >
                − {formatCurrency(month.expenseTotal)}
              </Text>
              <View className="mt-1.5 w-full rounded-md bg-slate-50 px-1 py-1 dark:bg-slate-800">
                <Text className="text-center text-[8px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Saldo
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  className="text-center text-[10px] font-extrabold"
                  style={{ color: balanceColor }}
                >
                  {formatCurrency(month.balance)}
                </Text>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View className="flex-row items-center">
      <View style={{ backgroundColor: color }} className="mr-2 h-2.5 w-2.5 rounded-full" />
      <Text className="text-xs font-semibold text-slate-600 dark:text-slate-300">{label}</Text>
    </View>
  );
}

function LoadingCard() {
  return (
    <View className="items-center rounded-3xl bg-card-light px-6 py-10 dark:bg-card-dark">
      <Text className="text-sm text-slate-500 dark:text-slate-400">Carregando dados...</Text>
    </View>
  );
}

function MessageCard({ message }: { message: string }) {
  return (
    <View className="items-center rounded-3xl bg-card-light px-6 py-10 dark:bg-card-dark">
      <Text className="text-center text-sm text-red-600">{message}</Text>
    </View>
  );
}

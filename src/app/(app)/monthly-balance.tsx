import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowDown, ArrowLeft, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { BankBadge } from '@/components/accounts/BankBadge';
import {
  getAccountBreakdownByMonth,
  getCategoryBreakdownByMonth,
  getMonthlyTotals,
  type AccountBreakdownByMonthItem,
  type CategoryBreakdownByMonthItem,
} from '@/database/sqlite';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import { getCategoryIcon } from '@/constants/categoryIcons';

type BalanceMode = 'category' | 'account';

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

interface CategoryBalanceRow {
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string;
  incomeTotal: number;
  expenseTotal: number;
  netBalance: number;
}

function getYearMonth(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function mergeCategoryBalances(
  incomeCategories: CategoryBreakdownByMonthItem[],
  expenseCategories: CategoryBreakdownByMonthItem[]
): CategoryBalanceRow[] {
  const rows = new Map<string, CategoryBalanceRow>();
  const addCategory = (
    category: CategoryBreakdownByMonthItem,
    type: 'income' | 'expense'
  ) => {
    const key = category.categoryId ?? '__uncategorized__';
    const row = rows.get(key) ?? {
      categoryId: category.categoryId,
      categoryName: category.categoryName,
      categoryColor: category.categoryColor,
      categoryIcon: category.categoryIcon,
      incomeTotal: 0,
      expenseTotal: 0,
      netBalance: 0,
    };
    if (type === 'income') row.incomeTotal = category.totalAmount;
    else row.expenseTotal = category.totalAmount;
    row.netBalance = row.incomeTotal - row.expenseTotal;
    rows.set(key, row);
  };

  incomeCategories.forEach((category) => addCategory(category, 'income'));
  expenseCategories.forEach((category) => addCategory(category, 'expense'));
  return [...rows.values()].sort(
    (left, right) =>
      right.incomeTotal + right.expenseTotal - (left.incomeTotal + left.expenseTotal)
  );
}

export default function MonthlyBalanceScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const router = useRouter();
  const [selectedDate, setSelectedDate] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [mode, setMode] = useState<BalanceMode>('category');
  const [totals, setTotals] = useState({ income: 0, expense: 0 });
  const [incomeCategories, setIncomeCategories] = useState<CategoryBreakdownByMonthItem[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<CategoryBreakdownByMonthItem[]>([]);
  const [accounts, setAccounts] = useState<AccountBreakdownByMonthItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const yearMonth = useMemo(() => getYearMonth(selectedDate), [selectedDate]);
  const monthLabel = `${MONTH_NAMES_PT[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
  const categoryBalances = useMemo(
    () => mergeCategoryBalances(incomeCategories, expenseCategories),
    [expenseCategories, incomeCategories]
  );

  const loadBalance = useCallback(() => {
    if (!userId) {
      setTotals({ income: 0, expense: 0 });
      setIncomeCategories([]);
      setExpenseCategories([]);
      setAccounts([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      setTotals(getMonthlyTotals(userId, yearMonth));
      setIncomeCategories(getCategoryBreakdownByMonth(userId, yearMonth, 'income'));
      setExpenseCategories(getCategoryBreakdownByMonth(userId, yearMonth, 'expense'));
      setAccounts(getAccountBreakdownByMonth(userId, yearMonth));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Não foi possível carregar o balanço.');
      setTotals({ income: 0, expense: 0 });
      setIncomeCategories([]);
      setExpenseCategories([]);
      setAccounts([]);
    } finally {
      setIsLoading(false);
    }
  }, [userId, yearMonth]);

  useFocusEffect(
    useCallback(() => {
      loadBalance();
    }, [loadBalance])
  );

  function changeMonth(offset: number) {
    setSelectedDate((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
  }

  const balance = totals.income - totals.expense;
  const rowsExist = mode === 'category' ? categoryBalances.length > 0 : accounts.length > 0;

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark" edges={['top']}>
      <View className="bg-primary px-5 pb-4 pt-3">
        <View className="flex-row items-center justify-between">
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Voltar"
            className="h-10 w-10 items-center justify-center rounded-full bg-white/15"
          >
            <ArrowLeft size={21} color="#FFFFFF" />
          </Pressable>
          <Text className="text-xl font-extrabold text-white">Balanço mensal</Text>
          <View className="h-10 w-10" />
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 18, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="mb-4 flex-row items-center justify-between rounded-2xl bg-card-light px-3 py-2.5 dark:bg-card-dark">
          <Pressable onPress={() => changeMonth(-1)} accessibilityLabel="Mês anterior" className="h-9 w-9 items-center justify-center">
            <ChevronLeft size={20} color={colors.textMuted} />
          </Pressable>
          <Text className="text-sm font-extrabold text-slate-800 dark:text-slate-100">{monthLabel}</Text>
          <Pressable onPress={() => changeMonth(1)} accessibilityLabel="Próximo mês" className="h-9 w-9 items-center justify-center">
            <ChevronRight size={20} color={colors.textMuted} />
          </Pressable>
        </View>

        <View className="mb-4 flex-row rounded-full bg-card-light p-1 dark:bg-card-dark">
          {([
            { id: 'category', label: 'Balanço por categoria' },
            { id: 'account', label: 'Balanço por conta' },
          ] as const).map(({ id, label }) => {
            const selected = mode === id;
            return (
              <Pressable
                key={id}
                onPress={() => setMode(id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                className={`flex-1 items-center rounded-full px-2 py-2.5 ${selected ? 'bg-primary' : ''}`}
              >
                <Text className={`text-xs font-bold ${selected ? 'text-white' : 'text-slate-500 dark:text-slate-400'}`}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View className="mb-4 rounded-3xl bg-card-light p-5 dark:bg-card-dark">
          <Text className="text-center text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Balanço
          </Text>
          <Text
            className="mt-1 text-center text-3xl font-extrabold"
            style={{ color: balance >= 0 ? colors.income : colors.expense }}
          >
            {formatCurrency(balance)}
          </Text>
          <View className="mt-5 flex-row">
            <View className="flex-1 flex-row items-center justify-center gap-2">
              <View className="h-8 w-8 items-center justify-center rounded-full bg-income/10">
                <ArrowUp size={16} color={colors.income} />
              </View>
              <View>
                <Text className="text-[11px] text-slate-500 dark:text-slate-400">Receitas</Text>
                <Text className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {formatCurrency(totals.income)}
                </Text>
              </View>
            </View>
            <View className="flex-1 flex-row items-center justify-center gap-2">
              <View className="h-8 w-8 items-center justify-center rounded-full bg-expense/10">
                <ArrowDown size={16} color={colors.expense} />
              </View>
              <View>
                <Text className="text-[11px] text-slate-500 dark:text-slate-400">Despesas</Text>
                <Text className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {formatCurrency(totals.expense)}
                </Text>
              </View>
            </View>
          </View>
        </View>

        <View className="overflow-hidden rounded-3xl bg-card-light p-4 dark:bg-card-dark">
          <Text className="mb-2 px-1 text-sm font-extrabold text-slate-900 dark:text-slate-100">
            {mode === 'category' ? 'Detalhamento por categoria' : 'Detalhamento por conta'}
          </Text>
          {isLoading ? (
            <Text className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Carregando balanço...
            </Text>
          ) : loadError ? (
            <Text className="py-8 text-center text-sm text-red-600">{loadError}</Text>
          ) : !rowsExist ? (
            <Text className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhum lançamento neste mês.
            </Text>
          ) : mode === 'category' ? (
            <View>
              {categoryBalances.map((item, index) => {
                const Icon = getCategoryIcon(item.categoryIcon);
                return (
                  <View
                    key={item.categoryId ?? 'uncategorized'}
                    className={`flex-row items-center py-3 ${index > 0 ? 'border-t border-slate-100 dark:border-slate-700' : ''}`}
                  >
                    <View
                      style={{ backgroundColor: `${item.categoryColor}20` }}
                      className="mr-3 h-10 w-10 items-center justify-center rounded-full"
                    >
                      {React.createElement(Icon, { size: 18, color: item.categoryColor })}
                    </View>
                    <View className="flex-1">
                      <Text numberOfLines={1} className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {item.categoryName}
                      </Text>
                      <Text className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        Receitas {formatCurrency(item.incomeTotal)} · Despesas {formatCurrency(item.expenseTotal)}
                      </Text>
                    </View>
                    <Text
                      className="ml-2 text-sm font-extrabold"
                      style={{ color: item.netBalance >= 0 ? colors.income : colors.expense }}
                    >
                      {formatCurrency(item.netBalance)}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : (
            <View>
              {accounts.map((account, index) => (
                <AccountBalanceRow
                  key={account.accountId}
                  account={account}
                  index={index}
                  mutedColor={colors.textMuted}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function AccountBalanceRow({
  account,
  index,
  mutedColor,
}: {
  account: AccountBreakdownByMonthItem;
  index: number;
  mutedColor: string;
}) {
  return (
    <View
      className={`flex-row items-center py-3 ${index > 0 ? 'border-t border-slate-100 dark:border-slate-700' : ''}`}
    >
      <BankBadge
        bankPreset={account.bankPreset}
        fallbackColor={account.accountColor}
        size="sm"
        shape="circle"
      />
      <View className="ml-3 flex-1">
        <Text numberOfLines={1} className="text-sm font-bold text-slate-900 dark:text-slate-100">
          {account.accountName}
        </Text>
        <Text className="mt-0.5 text-[10px]" style={{ color: mutedColor }}>
          Receitas {formatCurrency(account.incomeTotal)} · Despesas {formatCurrency(account.expenseTotal)}
        </Text>
      </View>
      <Text
        className="ml-2 text-sm font-extrabold"
        style={{ color: account.netBalance >= 0 ? '#26A69A' : '#EF4444' }}
      >
        {formatCurrency(account.netBalance)}
      </Text>
    </View>
  );
}

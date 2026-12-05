import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  ArrowLeftRight,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Wallet,
} from 'lucide-react-native';
import { useTransactionModal } from '@/components/transactions/TransactionModalProvider';
import {
  getAllAccountsByUser,
  getAllCategoriesByUser,
  getTransactionsByMonth,
} from '@/database/sqlite';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { Account, Category, Transaction } from '@/types/database';
import { getCategoryIcon } from '@/constants/categoryIcons';

type TransactionFilter = 'all' | 'expense' | 'income';

const WEEKDAY_SHORT_LABELS = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
const WEEKDAY_LONG_LABELS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];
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

function getDateKey(date: Date): string {
  return `${getYearMonth(date)}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDayHeading(date: Date): string {
  return `${WEEKDAY_LONG_LABELS[date.getDay()]}, ${date.getDate()} de ${MONTH_NAMES_PT[date.getMonth()].toLowerCase()}`;
}

function getLocalToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export default function CalendarScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const router = useRouter();
  const { openTransactionModal } = useTransactionModal();
  const [selectedDate, setSelectedDate] = useState(getLocalToday);
  const [filter, setFilter] = useState<TransactionFilter>('all');
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const yearMonth = useMemo(() => getYearMonth(selectedDate), [selectedDate]);
  const monthLabel = `${MONTH_NAMES_PT[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;

  const loadCalendarData = useCallback(() => {
    if (!userId) {
      setTransactions([]);
      setCategories([]);
      setAccounts([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      setTransactions(getTransactionsByMonth(userId, yearMonth, null));
      setCategories(getAllCategoriesByUser(userId));
      setAccounts(getAllAccountsByUser(userId));
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Não foi possível carregar o calendário.'
      );
      setTransactions([]);
      setCategories([]);
      setAccounts([]);
    } finally {
      setIsLoading(false);
    }
  }, [userId, yearMonth]);

  useFocusEffect(
    useCallback(() => {
      loadCalendarData();
    }, [loadCalendarData])
  );

  const transactionsByDate = useMemo(() => {
    const grouped = new Map<string, Transaction[]>();
    transactions.forEach((transaction) => {
      const dateKey = transaction.date.slice(0, 10);
      const dayTransactions = grouped.get(dateKey) ?? [];
      dayTransactions.push(transaction);
      grouped.set(dateKey, dayTransactions);
    });
    return grouped;
  }, [transactions]);

  const calendarCells = useMemo(() => {
    const year = selectedDate.getFullYear();
    const month = selectedDate.getMonth();
    const leadingDays = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: (number | null)[] = [
      ...Array.from({ length: leadingDays }, () => null),
      ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
    ];
    const trailingDays = (7 - (cells.length % 7)) % 7;
    return [...cells, ...Array.from({ length: trailingDays }, () => null)];
  }, [selectedDate]);

  const selectedDateKey = getDateKey(selectedDate);
  const selectedDayTransactions = (transactionsByDate.get(selectedDateKey) ?? []).filter(
    (transaction) =>
      filter === 'all' ||
      (filter === 'expense' && transaction.type === 'expense') ||
      (filter === 'income' && transaction.type === 'income')
  );
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories]
  );
  const accountById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account])),
    [accounts]
  );

  function changeMonth(offset: number) {
    setSelectedDate((current) => {
      const targetMonth = new Date(current.getFullYear(), current.getMonth() + offset, 1);
      const lastDay = new Date(
        targetMonth.getFullYear(),
        targetMonth.getMonth() + 1,
        0
      ).getDate();
      return new Date(
        targetMonth.getFullYear(),
        targetMonth.getMonth(),
        Math.min(current.getDate(), lastDay)
      );
    });
  }

  function openTransaction(transaction: Transaction) {
    if (transaction.type === 'adjustment') {
      Alert.alert(
        'Ajuste de saldo',
        'Ajustes de saldo são gerenciados na tela de detalhes da conta.'
      );
      return;
    }
    openTransactionModal({ transaction, onSaved: loadCalendarData });
  }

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
          <Text className="text-xl font-extrabold text-white">Calendário</Text>
          <Pressable
            onPress={() => setSelectedDate(getLocalToday())}
            accessibilityRole="button"
            accessibilityLabel="Voltar para hoje"
            className="flex-row items-center rounded-full bg-white/15 px-3 py-2"
          >
            <CalendarDays size={15} color="#FFFFFF" />
            <Text className="ml-1.5 text-xs font-bold text-white">Hoje</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 18, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="mb-4 flex-row items-center justify-between rounded-2xl bg-card-light px-3 py-2 dark:bg-card-dark">
          <Pressable
            onPress={() => changeMonth(-1)}
            accessibilityLabel="Mês anterior"
            className="h-9 w-9 items-center justify-center"
          >
            <ChevronLeft size={20} color={colors.textMuted} />
          </Pressable>
          <Text className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
            {monthLabel}
          </Text>
          <Pressable
            onPress={() => changeMonth(1)}
            accessibilityLabel="Próximo mês"
            className="h-9 w-9 items-center justify-center"
          >
            <ChevronRight size={20} color={colors.textMuted} />
          </Pressable>
        </View>

        <View className="rounded-3xl bg-card-light p-4 dark:bg-card-dark">
          <View className="mb-2 flex-row">
            {WEEKDAY_SHORT_LABELS.map((label) => (
              <Text
                key={label}
                className="py-2 text-center text-[11px] font-bold lowercase text-slate-500 dark:text-slate-400"
                style={{ width: '14.2857%' }}
              >
                {label}
              </Text>
            ))}
          </View>

          <View className="flex-row flex-wrap">
            {calendarCells.map((day, index) => {
              if (day === null) {
                return <View key={`empty-${index}`} style={{ width: '14.2857%', height: 50 }} />;
              }
              const cellDate = new Date(
                selectedDate.getFullYear(),
                selectedDate.getMonth(),
                day
              );
              const dayKey = getDateKey(cellDate);
              const dayTransactions = transactionsByDate.get(dayKey) ?? [];
              const hasExpense = dayTransactions.some((transaction) => transaction.type === 'expense');
              const hasIncome = dayTransactions.some((transaction) => transaction.type === 'income');
              const indicatorColor =
                hasExpense && hasIncome
                  ? '#3B82F6'
                  : hasExpense
                    ? '#EF4444'
                    : hasIncome
                      ? '#10B981'
                      : null;
              const isSelected = dayKey === selectedDateKey;

              return (
                <Pressable
                  key={dayKey}
                  onPress={() => setSelectedDate(cellDate)}
                  accessibilityRole="button"
                  accessibilityLabel={`${day} de ${MONTH_NAMES_PT[selectedDate.getMonth()]}`}
                  accessibilityState={{ selected: isSelected }}
                  className="items-center justify-center"
                  style={{ width: '14.2857%', height: 50 }}
                >
                  <View
                    className={`h-8 w-8 items-center justify-center rounded-full ${
                      isSelected ? 'border-2 border-primary bg-primary/25' : ''
                    }`}
                  >
                    <Text
                      className={`text-sm ${
                        isSelected
                          ? 'font-extrabold text-primary'
                          : 'font-medium text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {day}
                    </Text>
                  </View>
                  <View
                    style={{ backgroundColor: indicatorColor ?? 'transparent' }}
                    className="mt-1 h-1.5 w-1.5 rounded-full"
                  />
                </Pressable>
              );
            })}
          </View>

          <View className="mt-3 flex-row flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 dark:border-slate-700">
            <LegendDot color="#EF4444" label="Despesas" />
            <LegendDot color="#10B981" label="Receitas" />
            <LegendDot color="#3B82F6" label="Despesas e receitas" />
          </View>
        </View>

        <View className="my-4 flex-row rounded-full bg-card-light p-1 dark:bg-card-dark">
          {([
            { id: 'all', label: 'TODOS' },
            { id: 'expense', label: 'DESPESAS' },
            { id: 'income', label: 'RECEITAS' },
          ] as const).map(({ id, label }) => {
            const selected = filter === id;
            return (
              <Pressable
                key={id}
                onPress={() => setFilter(id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                className={`flex-1 items-center rounded-full px-2 py-2.5 ${
                  selected ? 'bg-primary' : ''
                }`}
              >
                <Text
                  className={`text-[11px] font-extrabold tracking-wide ${
                    selected ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View className="rounded-3xl bg-card-light p-4 dark:bg-card-dark">
          <Text className="mb-3 text-base font-extrabold capitalize text-slate-900 dark:text-slate-100">
            {formatDayHeading(selectedDate)}
          </Text>
          {isLoading ? (
            <Text className="py-7 text-center text-sm text-slate-500 dark:text-slate-400">
              Carregando lançamentos...
            </Text>
          ) : loadError ? (
            <Text className="py-7 text-center text-sm text-red-600">{loadError}</Text>
          ) : selectedDayTransactions.length === 0 ? (
            <Text className="py-7 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhum lançamento para este dia.
            </Text>
          ) : (
            <View>
              {selectedDayTransactions.map((transaction, index) => (
                <CalendarTransactionRow
                  key={transaction.id}
                  transaction={transaction}
                  category={transaction.category_id ? categoryById.get(transaction.category_id) : undefined}
                  account={accountById.get(transaction.account_id)}
                  destinationAccount={
                    transaction.destination_account_id
                      ? accountById.get(transaction.destination_account_id)
                      : undefined
                  }
                  isLast={index === selectedDayTransactions.length - 1}
                  onPress={() => openTransaction(transaction)}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View className="flex-row items-center">
      <View style={{ backgroundColor: color }} className="mr-1.5 h-2 w-2 rounded-full" />
      <Text className="text-[10px] text-slate-500 dark:text-slate-400">{label}</Text>
    </View>
  );
}

function CalendarTransactionRow({
  transaction,
  category,
  account,
  destinationAccount,
  isLast,
  onPress,
}: {
  transaction: Transaction;
  category: Category | undefined;
  account: Account | undefined;
  destinationAccount: Account | undefined;
  isLast: boolean;
  onPress: () => void;
}) {
  const isIncome = transaction.type === 'income';
  const isExpense = transaction.type === 'expense';
  const isTransfer = transaction.type === 'transfer';
  const categoryColor = category?.color ?? (isTransfer ? '#5E35B1' : '#94A3B8');
  const Icon = isTransfer
    ? ArrowLeftRight
    : transaction.type === 'adjustment'
      ? Wallet
      : getCategoryIcon(category?.icon ?? 'Tag');
  const detailLabel = isTransfer
    ? `${account?.name ?? 'Conta'} → ${destinationAccount?.name ?? 'Conta de destino'}`
    : transaction.type === 'adjustment'
      ? account?.name ?? 'Ajuste de saldo'
      : `${category?.name ?? 'Sem categoria'} · ${account?.name ?? 'Conta'}`;
  const amountColor = isIncome
    ? '#10B981'
    : isExpense
      ? '#EF4444'
      : isTransfer
        ? '#5E35B1'
        : transaction.amount < 0
          ? '#EF4444'
          : '#10B981';
  const amountPrefix = isIncome ? '+' : isExpense ? '−' : isTransfer ? '' : transaction.amount < 0 ? '−' : '+';
  const statusLabel = transaction.is_paid
    ? isIncome
      ? 'Recebida'
      : isTransfer
        ? 'Concluída'
        : 'Paga'
    : 'Pendente';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${transaction.description}, ${formatCurrency(transaction.amount)}, ${statusLabel}`}
      className={`flex-row items-center py-3 active:opacity-70 ${
        isLast ? '' : 'border-b border-slate-100 dark:border-slate-700'
      }`}
    >
      <View
        style={{ backgroundColor: `${categoryColor}20` }}
        className="mr-3 h-10 w-10 items-center justify-center rounded-full"
      >
        {React.createElement(Icon, { size: 18, color: categoryColor })}
      </View>
      <View className="flex-1 pr-2">
        <Text numberOfLines={1} className="text-sm font-bold text-slate-900 dark:text-slate-100">
          {transaction.description}
        </Text>
        <Text numberOfLines={1} className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          {detailLabel}
        </Text>
      </View>
      <View className="items-end">
        <Text className="text-sm font-extrabold" style={{ color: amountColor }}>
          {amountPrefix}
          {formatCurrency(Math.abs(transaction.amount))}
        </Text>
        <View className="mt-1 flex-row items-center">
          {transaction.is_paid ? (
            <CheckCircle2 size={12} color="#10B981" />
          ) : (
            <Clock3 size={12} color="#F59E0B" />
          )}
          <Text
            className={`ml-1 text-[10px] ${
              transaction.is_paid
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
            style={{ color: transaction.is_paid ? '#10B981' : '#F59E0B' }}
          >
            {statusLabel}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

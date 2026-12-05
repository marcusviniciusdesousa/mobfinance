import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, LinearTransition, SlideInDown } from 'react-native-reanimated';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowDownCircle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpCircle,
  CalendarDays,
  Check,
  CreditCard,
  Search,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react-native';
import {
  getCategoriesByUser,
  getAccountsByUser,
  getTransactionsByMonth,
  findCreditCardTransactionForTransaction,
  getCreditCardTransactionsByMonth,
  toggleTransactionPaidOffline,
} from '@/database/sqlite';
import { useTransactionModal } from '@/components/transactions/TransactionModalProvider';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type {
  Account,
  Category,
  CreditCardTransaction,
  Transaction,
  TransactionType,
} from '@/types/database';

type TypeFilter = 'all' | 'income' | 'expense' | 'transfer';
type StatusFilter = 'all' | 'paid' | 'pending';
type SortFilter = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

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

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'income', label: 'Receitas' },
  { value: 'expense', label: 'Despesas' },
  { value: 'transfer', label: 'Transferências' },
];

const STATUS_FILTERS: StatusFilter[] = ['all', 'paid', 'pending'];
const SORT_FILTERS: { value: SortFilter; label: string }[] = [
  { value: 'date_desc', label: 'Mais recentes' },
  { value: 'date_asc', label: 'Mais antigas' },
  { value: 'amount_desc', label: 'Maior valor' },
  { value: 'amount_asc', label: 'Menor valor' },
];

function isTransactionType(
  value: string | null | undefined
): value is Exclude<TransactionType, 'adjustment'> {
  return value === 'income' || value === 'expense' || value === 'transfer';
}

function getSingleParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseYearMonth(value: string | undefined): Date | null {
  if (!value || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
  const [year, month] = value.split('-').map(Number);
  return new Date(year, month - 1, 1);
}

function formatCurrencyBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatYearMonth(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatTransactionDate(date: string): string {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return date.slice(0, 10);
  return new Date(year, month - 1, day).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function getTransactionTypeLabel(type: TransactionType): string {
  if (type === 'income') return 'Receita';
  if (type === 'expense') return 'Despesa';
  if (type === 'transfer') return 'Transferência';
  return 'Ajuste';
}

function getTransactionAmount(transaction: Transaction): string {
  const amount = formatCurrencyBRL(Math.abs(transaction.amount));
  if (transaction.type === 'income') return `+ ${amount}`;
  if (transaction.type === 'expense') return `- ${amount}`;
  return amount;
}

function getStatusFilterLabel(status: StatusFilter, type: TypeFilter): string {
  if (status === 'all') return 'Todos os status';
  if (type === 'income') return status === 'paid' ? 'Recebida' : 'Não recebida';
  return status === 'paid' ? 'Paga' : 'Não paga';
}

function getTransactionStatusLabel(transaction: Transaction): string {
  if (transaction.type === 'income') {
    return transaction.is_paid ? 'Recebida' : 'Não recebida';
  }
  return transaction.is_paid ? 'Paga' : 'Não paga';
}

export default function TransactionsScreen() {
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { openTransactionModal } = useTransactionModal();
  const params = useLocalSearchParams<{
    openNewType?: string | string[];
    type?: string | string[];
    month?: string | string[];
  }>();
  const requestedType = getSingleParam(params.openNewType);
  const requestedFilterType = getSingleParam(params.type);
  const requestedMonth = getSingleParam(params.month);
  const routeMonth = parseYearMonth(requestedMonth);
  const routeTypeFilter = isTransactionType(requestedFilterType)
    ? requestedFilterType
    : null;
  const [selectedDate, setSelectedDate] = useState(() => {
    if (routeMonth) return routeMonth;
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [cardTransactions, setCardTransactions] = useState<
    (CreditCardTransaction & { cardName: string; cardColor: string })[]
  >([]);
  const [currentBalance, setCurrentBalance] = useState(0);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(() =>
    routeTypeFilter ?? 'all'
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [accountFilter, setAccountFilter] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [sortFilter, setSortFilter] = useState<SortFilter>('date_desc');
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const activeDate = routeMonth ?? selectedDate;
  const activeTypeFilter = routeTypeFilter ?? typeFilter;
  const yearMonth = formatYearMonth(activeDate);
  const monthLabel = `${MONTH_NAMES_PT[activeDate.getMonth()]} ${activeDate.getFullYear()}`;
  const userId = user?.id;
  const filterOptions = useMemo(() => {
    if (!userId) return { accounts: [], categories: [], error: null };
    try {
      return {
        accounts: getAccountsByUser(userId),
        categories: getCategoriesByUser(userId),
        error: null,
      };
    } catch (error) {
      return {
        accounts: [],
        categories: [],
        error: error instanceof Error ? error.message : 'Não foi possível carregar os filtros.',
      };
    }
  }, [userId]);

  const loadTransactions = useCallback(() => {
    setLoadError(null);
    if (!userId) {
      setTransactions([]);
      setCardTransactions([]);
      setCurrentBalance(0);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      setTransactions(getTransactionsByMonth(userId, yearMonth, null));
      setCardTransactions(getCreditCardTransactionsByMonth(userId, yearMonth));
      setCurrentBalance(
        getAccountsByUser(userId)
          .filter((account) => account.include_in_total)
          .reduce((total, account) => total + account.current_balance, 0)
      );
    } catch {
      setLoadError('Não foi possível carregar as transações. Tente novamente.');
      setTransactions([]);
      setCardTransactions([]);
      setCurrentBalance(0);
    } finally {
      setIsLoading(false);
    }
  }, [userId, yearMonth]);

  useFocusEffect(
    useCallback(() => {
      loadTransactions();
    }, [loadTransactions])
  );

  useEffect(() => {
    if (!filterSheetVisible) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setFilterSheetVisible(false);
      return true;
    });
    return () => subscription.remove();
  }, [filterSheetVisible]);

  useEffect(() => {
    if (!isTransactionType(requestedType)) return;
    openTransactionModal({ type: requestedType, onSaved: loadTransactions });
    router.setParams({ openNewType: undefined });
  }, [loadTransactions, openTransactionModal, requestedType, router]);

  const monthlyTotals = useMemo(() => {
    const income = transactions.reduce(
      (total, transaction) =>
        transaction.type === 'income' && !transaction.is_ignored
          ? total + Math.abs(transaction.amount)
          : total,
      0
    );
    const expenses = transactions.reduce(
      (total, transaction) =>
        transaction.type === 'expense' && !transaction.is_ignored
          ? total + Math.abs(transaction.amount)
          : total,
      0
    );
    return { income, expenses, balance: income - expenses };
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase('pt-BR');
    return transactions
      .filter((transaction) => {
      const matchesSearch = transaction.description
        .toLocaleLowerCase('pt-BR')
        .includes(normalizedSearch);
      const matchesType =
        activeTypeFilter === 'all' || transaction.type === activeTypeFilter;
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'paid' ? transaction.is_paid : !transaction.is_paid);
      const matchesAccount =
        !accountFilter ||
        transaction.account_id === accountFilter ||
        transaction.destination_account_id === accountFilter;
      const matchesCategory =
        categoryFilter === null ||
        (categoryFilter === '__none__'
          ? transaction.category_id === null
          : transaction.category_id === categoryFilter);
      return matchesSearch && matchesType && matchesStatus && matchesAccount && matchesCategory;
      })
      .sort((first, second) => {
        if (sortFilter === 'date_asc') return first.date.localeCompare(second.date);
        if (sortFilter === 'amount_desc') return Math.abs(second.amount) - Math.abs(first.amount);
        if (sortFilter === 'amount_asc') return Math.abs(first.amount) - Math.abs(second.amount);
        return second.date.localeCompare(first.date);
      });
  }, [accountFilter, activeTypeFilter, categoryFilter, search, sortFilter, statusFilter, transactions]);

  const groupedTransactions = useMemo(() => {
    return filteredTransactions.reduce<Record<string, Transaction[]>>((groups, transaction) => {
      const dateKey = transaction.date.slice(0, 10);
      groups[dateKey] = [...(groups[dateKey] ?? []), transaction];
      return groups;
    }, {});
  }, [filteredTransactions]);

  function changeMonth(offset: number) {
    setSelectedDate(
      new Date(activeDate.getFullYear(), activeDate.getMonth() + offset, 1)
    );
    if (requestedMonth) router.setParams({ month: undefined });
  }

  function openTransactionForEditing(transaction: Transaction) {
    if (transaction.invoice_id) {
      const cardTransaction =
        cardTransactions.find(
          (item) =>
            item.invoice_id === transaction.invoice_id &&
            item.description === transaction.description &&
            Math.abs(item.amount - transaction.amount) < 0.001
        ) ??
        cardTransactions.find(
          (item) =>
            item.invoice_id === transaction.invoice_id &&
            Math.abs(item.amount - transaction.amount) < 0.001
        ) ??
        (user?.id ? findCreditCardTransactionForTransaction(user.id, transaction) : null);
      if (cardTransaction) {
        openTransactionModal({
          type: 'card_expense',
          cardId: cardTransaction.credit_card_id,
          cardTransaction,
          onSaved: loadTransactions,
        });
        return;
      }
      Alert.alert('Compra no cartão', 'Não foi possível localizar os dados desta compra.');
      return;
    }
    openTransactionModal({ transaction, onSaved: loadTransactions });
  }

  function handleTogglePaid(transaction: Transaction) {
    if (transaction.invoice_id) return;
    if (!user?.id) return;
    try {
      const updated = toggleTransactionPaidOffline(transaction.id, user.id);
      setTransactions((current) =>
        current.map((item) => (item.id === updated.id ? updated : item))
      );
      loadTransactions();
    } catch (error) {
      Alert.alert(
        'Não foi possível atualizar o status',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
    }
  }

  const activeFiltersCount =
    Number(statusFilter !== 'all') +
    Number(accountFilter !== null) +
    Number(categoryFilter !== null) +
    Number(sortFilter !== 'date_desc');

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark" edges={[]}>
      <View
        className="flex-row items-center justify-between bg-primary px-5 pb-5"
        style={{ paddingTop: Math.max(insets.top, 20) + 10 }}
      >
        <View>
          <Text className="text-2xl font-extrabold text-white">Transações</Text>
          <Text className="mt-1 text-sm text-white/75">Acompanhe suas movimentações</Text>
        </View>
        <CalendarDays size={23} color="#FFFFFF" />
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 112 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="mb-4 flex-row items-center justify-between rounded-2xl bg-card-light p-3 dark:bg-card-dark">
          <Pressable
            onPress={() => changeMonth(-1)}
            accessibilityLabel="Mês anterior"
            className="h-10 w-10 items-center justify-center rounded-full bg-background-light dark:bg-background-dark"
          >
            <ArrowLeft size={18} color={colors.textMuted} />
          </Pressable>
          <Text className="text-base font-bold capitalize text-slate-900 dark:text-slate-100">
            {monthLabel}
          </Text>
          <Pressable
            onPress={() => changeMonth(1)}
            accessibilityLabel="Próximo mês"
            className="h-10 w-10 items-center justify-center rounded-full bg-background-light dark:bg-background-dark"
          >
            <ArrowRight size={18} color={colors.textMuted} />
          </Pressable>
        </View>

        <View className="mb-2 flex-row gap-2">
          <View className="flex-1 rounded-2xl bg-card-light p-4 dark:bg-card-dark">
            <Wallet size={18} color={colors.primary} />
            <Text className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              Saldo atual
            </Text>
            <Text
              className="mt-0.5 text-base font-extrabold text-slate-900 dark:text-slate-100"
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrencyBRL(currentBalance)}
            </Text>
          </View>
          <View className="flex-1 rounded-2xl bg-card-light p-4 dark:bg-card-dark">
            <ArrowLeftRight size={18} color={colors.primary} />
            <Text className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              Balanço mensal
            </Text>
            <Text
              className={`mt-0.5 text-base font-extrabold ${
                monthlyTotals.balance >= 0 ? 'text-income' : 'text-expense'
              }`}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrencyBRL(monthlyTotals.balance)}
            </Text>
          </View>
        </View>
        <View className="mb-4 flex-row gap-2">
          <View className="flex-1 flex-row items-center rounded-2xl border border-slate-200 bg-card-light px-4 dark:border-slate-700 dark:bg-card-dark">
            <Search size={19} color={colors.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar por descrição"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Buscar transações por descrição"
              className="h-14 flex-1 px-3 text-base text-slate-900 dark:text-slate-100"
              returnKeyType="search"
            />
          </View>
          <Pressable
            onPress={() => setFilterSheetVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Abrir filtros avançados"
            className="h-14 w-14 items-center justify-center rounded-2xl border"
            style={{ borderColor: colors.border, backgroundColor: colors.card }}
          >
            <SlidersHorizontal size={21} color={colors.primary} />
            {activeFiltersCount > 0 ? (
              <View className="absolute right-1 top-1 h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1">
                <Text className="text-[10px] font-extrabold text-white">{activeFiltersCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingBottom: 4 }}
        >
          {TYPE_FILTERS.map((filter) => {
            const selected = activeTypeFilter === filter.value;
            return (
              <Pressable
                key={filter.value}
                onPress={() => {
                  setTypeFilter(filter.value);
                  if (requestedFilterType) router.setParams({ type: undefined });
                }}
                className={`rounded-full px-4 py-2 ${
                  selected ? 'bg-primary' : 'bg-card-light dark:bg-card-dark'
                }`}
              >
                <Text
                  className={`text-xs font-semibold ${
                    selected ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {filter.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View className="mb-4 mt-2 flex-row flex-wrap gap-2">
          {accountFilter ? (
            <FilterChip
              label={filterOptions.accounts.find((account) => account.id === accountFilter)?.name ?? 'Conta'}
              onRemove={() => setAccountFilter(null)}
              colors={colors}
            />
          ) : null}
          {categoryFilter !== null ? (
            <FilterChip
              label={
                categoryFilter === '__none__'
                  ? 'Sem categoria'
                  : filterOptions.categories.find((category) => category.id === categoryFilter)?.name ?? 'Categoria'
              }
              onRemove={() => setCategoryFilter(null)}
              colors={colors}
            />
          ) : null}
          {statusFilter !== 'all' ? (
            <FilterChip
              label={getStatusFilterLabel(statusFilter, activeTypeFilter)}
              onRemove={() => setStatusFilter('all')}
              colors={colors}
            />
          ) : null}
          {sortFilter !== 'date_desc' ? (
            <FilterChip
              label={SORT_FILTERS.find((option) => option.value === sortFilter)?.label ?? 'Ordenação'}
              onRemove={() => setSortFilter('date_desc')}
              colors={colors}
            />
          ) : null}
        </View>

        {isLoading ? (
          <View className="items-center py-12">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : loadError ? (
          <View className="rounded-2xl bg-card-light px-5 py-8 dark:bg-card-dark">
            <Text className="text-center text-sm font-medium text-expense">{loadError}</Text>
            <Pressable onPress={loadTransactions} className="mt-4 items-center">
              <Text className="text-sm font-bold text-primary dark:text-primary-light">Tentar novamente</Text>
            </Pressable>
          </View>
        ) : Object.keys(groupedTransactions).length === 0 ? (
          <View className="items-center rounded-2xl bg-card-light px-5 py-9 dark:bg-card-dark">
            <ReceiptEmptyIcon color={colors.textMuted} />
            <Text className="mt-3 text-sm font-bold text-slate-800 dark:text-slate-200">
              Nenhuma transação encontrada
            </Text>
            <Text className="mt-1 text-center text-xs leading-5 text-slate-500 dark:text-slate-400">
              {transactions.length === 0
                ? 'Seus lançamentos deste mês aparecerão aqui.'
                : 'Tente ajustar a busca ou os filtros selecionados.'}
            </Text>
          </View>
        ) : (
          Object.entries(groupedTransactions).map(([date, items], groupIndex) => (
            <Animated.View
              key={date}
              entering={FadeInDown.duration(180).delay(Math.min(groupIndex * 35, 210))}
              layout={LinearTransition.springify()}
              className="mb-4"
            >
              <Text className="mb-2 ml-1 text-xs font-bold capitalize text-slate-500 dark:text-slate-400">
                {formatTransactionDate(date)}
              </Text>
              <Animated.View
                layout={LinearTransition.springify()}
                className="rounded-2xl bg-card-light px-4 dark:bg-card-dark"
              >
                {items.map((transaction, index) => {
                  const amountColor =
                    transaction.type === 'income'
                      ? 'text-income'
                      : transaction.type === 'expense'
                        ? 'text-expense'
                        : 'text-slate-800 dark:text-slate-200';
                  const cardItem = transaction.invoice_id
                    ? cardTransactions.find(
                        (item) =>
                          item.invoice_id === transaction.invoice_id &&
                          Math.abs(item.amount - transaction.amount) < 0.001
                      )
                    : undefined;
                  return (
                    <Animated.View key={transaction.id} layout={LinearTransition.springify()}>
                    <Pressable
                      onPress={() => openTransactionForEditing(transaction)}
                      className={`flex-row items-center py-4 ${
                        index < items.length - 1 ? 'border-b border-slate-100 dark:border-slate-700' : ''
                      }`}
                    >
                      <View className="mr-3 h-11 w-11 items-center justify-center rounded-full bg-background-light dark:bg-background-dark">
                        {transaction.type === 'income' ? (
                          <ArrowUpCircle size={21} color={colors.income} />
                        ) : transaction.type === 'expense' ? (
                          <ArrowDownCircle size={21} color={colors.expense} />
                        ) : (
                          <ArrowLeftRight size={20} color={colors.primary} />
                        )}
                      </View>
                      <View className="flex-1 pr-2">
                        <Text
                          className="text-base font-semibold text-slate-900 dark:text-slate-100"
                          numberOfLines={1}
                        >
                          {transaction.description}
                        </Text>
                        <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {getTransactionTypeLabel(transaction.type)}
                          {transaction.category_id
                            ? ` · ${filterOptions.categories.find((category) => category.id === transaction.category_id)?.name ?? ''}`
                            : ''}
                        </Text>
                      </View>
                      <View className="items-end gap-1">
                        <Text className={`text-base font-extrabold ${amountColor}`} numberOfLines={1}>
                          {getTransactionAmount(transaction)}
                        </Text>
                        {transaction.invoice_id ? (
                          <View className="flex-row items-center gap-1.5">
                            <CreditCard size={13} color={colors.primary} />
                            <Text
                              className="text-xs font-semibold text-primary dark:text-primary-light"
                              numberOfLines={1}
                            >
                              {cardItem?.cardName ? `${cardItem.cardName} · Fatura` : 'Na fatura'}
                            </Text>
                          </View>
                        ) : (
                          <Pressable
                            onPress={(event) => {
                              event.stopPropagation();
                              handleTogglePaid(transaction);
                            }}
                            accessibilityLabel={
                              transaction.is_paid
                                ? transaction.type === 'income'
                                  ? 'Marcar receita como não recebida'
                                  : 'Marcar transação como não paga'
                                : transaction.type === 'income'
                                  ? 'Marcar receita como recebida'
                                  : 'Marcar transação como paga'
                            }
                            className="flex-row items-center gap-1.5"
                          >
                            <Animated.View
                              key={transaction.is_paid ? 'paid' : 'pending'}
                              entering={FadeIn.duration(120)}
                              className={`h-5 w-5 items-center justify-center rounded-full ${
                                transaction.is_paid
                                  ? 'bg-income'
                                  : 'border border-amber-500 bg-transparent'
                              }`}
                            >
                              {transaction.is_paid ? (
                                <Text className="text-[12px] font-extrabold leading-4 text-white">
                                  ✓
                                </Text>
                              ) : null}
                            </Animated.View>
                            <Text
                              className={`text-[11px] font-semibold ${
                                transaction.is_paid
                                  ? 'text-income'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {getTransactionStatusLabel(transaction)}
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    </Pressable>
                    </Animated.View>
                  );
                })}
              </Animated.View>
            </Animated.View>
          ))
        )}
      </ScrollView>
      {filterSheetVisible ? (
        <TransactionFilterSheet
          accounts={filterOptions.accounts}
          categories={filterOptions.categories}
          error={filterOptions.error}
          selectedAccount={accountFilter}
          selectedCategory={categoryFilter}
          status={statusFilter}
          sort={sortFilter}
          colors={colors}
          onSelectAccount={setAccountFilter}
          onSelectCategory={setCategoryFilter}
          onSelectStatus={setStatusFilter}
          onSelectSort={setSortFilter}
          onReset={() => {
            setAccountFilter(null);
            setCategoryFilter(null);
            setStatusFilter('all');
            setSortFilter('date_desc');
          }}
          onClose={() => setFilterSheetVisible(false)}
        />
      ) : null}
    </SafeAreaView>
  );
}

function ReceiptEmptyIcon({ color }: { color: string }) {
  return <CalendarDays size={26} color={color} />;
}

function FilterChip({
  label,
  onRemove,
  colors,
}: {
  label: string;
  onRemove: () => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <Pressable
      onPress={onRemove}
      accessibilityRole="button"
      accessibilityLabel={`Remover filtro ${label}`}
      className="flex-row items-center rounded-full border px-3 py-1.5"
      style={{ borderColor: `${colors.primary}50`, backgroundColor: `${colors.primary}10` }}
    >
      <Text className="max-w-40 text-xs font-semibold" style={{ color: colors.primary }} numberOfLines={1}>
        {label}
      </Text>
      <Text className="ml-1.5 text-sm font-bold" style={{ color: colors.primary }}>×</Text>
    </Pressable>
  );
}

function TransactionFilterSheet({
  accounts,
  categories,
  error,
  selectedAccount,
  selectedCategory,
  status,
  sort,
  colors,
  onSelectAccount,
  onSelectCategory,
  onSelectStatus,
  onSelectSort,
  onReset,
  onClose,
}: {
  accounts: Account[];
  categories: Category[];
  error: string | null;
  selectedAccount: string | null;
  selectedCategory: string | null;
  status: StatusFilter;
  sort: SortFilter;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onSelectAccount: (id: string | null) => void;
  onSelectCategory: (id: string | null) => void;
  onSelectStatus: (value: StatusFilter) => void;
  onSelectSort: (value: SortFilter) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50 }]}>
      <Pressable
        onPress={onClose}
        accessibilityLabel="Fechar filtros"
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }]}
      />
      <View className="flex-1 justify-end">
        <Animated.View
          entering={SlideInDown.duration(220)}
          className="max-h-[88%] rounded-t-[28px] px-5 pt-4"
          style={{ backgroundColor: colors.background }}
        >
          <View className="mb-3 flex-row items-center justify-between">
            <View>
              <Text className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                Filtros
              </Text>
              <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Refine as movimentações exibidas
              </Text>
            </View>
            <Pressable onPress={onClose} accessibilityLabel="Fechar filtros" className="px-2 py-2">
              <Text className="text-sm font-bold" style={{ color: colors.primary }}>Fechar</Text>
            </Pressable>
          </View>
          {error ? <Text className="mb-2 text-xs text-expense">{error}</Text> : null}
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 16 }}
          >
            <Text className="mb-2 mt-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              Status
            </Text>
            <View className="mb-4 flex-row gap-2">
              {STATUS_FILTERS.map((value) => {
                const selected = status === value;
                const label =
                  value === 'all' ? 'Todos' : value === 'paid' ? 'Pagos' : 'Pendentes';
                return (
                  <Pressable
                    key={value}
                    onPress={() => onSelectStatus(value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    className="flex-1 items-center rounded-full border px-2 py-3"
                    style={{
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? `${colors.primary}12` : colors.card,
                    }}
                  >
                    <Text
                      className="text-xs font-bold"
                      style={{ color: selected ? colors.primary : colors.text }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              Conta
            </Text>
            <FilterOptionRow
              label="Todas as contas"
              selected={selectedAccount === null}
              onPress={() => onSelectAccount(null)}
              colors={colors}
            />
            {accounts.map((account) => (
              <FilterOptionRow
                key={account.id}
                label={account.name}
                selected={selectedAccount === account.id}
                onPress={() => onSelectAccount(account.id)}
                colors={colors}
              />
            ))}

            <Text className="mb-2 mt-4 text-sm font-bold text-slate-900 dark:text-slate-100">
              Categoria
            </Text>
            <FilterOptionRow
              label="Todas as categorias"
              selected={selectedCategory === null}
              onPress={() => onSelectCategory(null)}
              colors={colors}
            />
            <FilterOptionRow
              label="Sem categoria"
              selected={selectedCategory === '__none__'}
              onPress={() => onSelectCategory('__none__')}
              colors={colors}
            />
            {categories.map((category) => (
              <FilterOptionRow
                key={category.id}
                label={category.name}
                selected={selectedCategory === category.id}
                onPress={() => onSelectCategory(category.id)}
                colors={colors}
                color={category.color}
              />
            ))}

            <Text className="mb-2 mt-4 text-sm font-bold text-slate-900 dark:text-slate-100">
              Ordenar por
            </Text>
            {SORT_FILTERS.map((option) => (
              <FilterOptionRow
                key={option.value}
                label={option.label}
                selected={sort === option.value}
                onPress={() => onSelectSort(option.value)}
                colors={colors}
              />
            ))}
          </ScrollView>
          <View className="flex-row gap-3 border-t py-3" style={{ borderColor: colors.border }}>
            <Pressable
              onPress={onReset}
              className="flex-1 items-center rounded-xl border py-3"
              style={{ borderColor: colors.border }}
            >
              <Text className="text-sm font-bold text-slate-600 dark:text-slate-300">Limpar</Text>
            </Pressable>
            <Pressable
              onPress={onClose}
              className="flex-1 items-center rounded-xl py-3"
              style={{ backgroundColor: colors.primary }}
            >
              <Text className="text-sm font-bold text-white">Aplicar filtros</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

function FilterOptionRow({
  label,
  selected,
  onPress,
  colors,
  color,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
  color?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className="mb-1.5 min-h-12 flex-row items-center rounded-xl px-3"
      style={{ backgroundColor: selected ? `${colors.primary}10` : colors.card }}
    >
      <View
        className="mr-3 h-2.5 w-2.5 rounded-full"
        style={{ backgroundColor: color ?? (selected ? colors.primary : colors.border) }}
      />
      <Text
        className="flex-1 text-sm font-medium"
        style={{ color: selected ? colors.primary : colors.text }}
        numberOfLines={1}
      >
        {label}
      </Text>
      {selected ? <Check size={18} color={colors.primary} /> : null}
    </Pressable>
  );
}

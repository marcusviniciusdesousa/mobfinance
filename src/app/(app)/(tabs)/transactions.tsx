import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOnDataChangedWhenFocused } from '@/services/dataRefresh';
import {
  ActivityIndicator,
  BackHandler,
  Modal,
  Pressable,
  RefreshControl,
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
  X,
} from 'lucide-react-native';
import { useToast } from '@/components/common/FeedbackProvider';
import { getCategoryIcon } from '@/constants/categoryIcons';
import { supabase } from '@/services/supabase';
import { useTabBarScroll } from '@/contexts/TabBarVisibilityContext';
import {
  getAccountsByUser,
  getCategoriesByUser,
  getCreditCardsByUser,
  getCreditCardTransactionsByMonth,
  getTransactionsByMonth,
  toggleTransactionPaid,
  type EnrichedCreditCardTransaction,
} from '@/services/supabaseRepository';
import { useTransactionModal } from '@/components/transactions/TransactionModalProvider';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type {
  Account,
  Category,
  InvoiceStatus,
  Transaction,
  TransactionType,
} from '@/types/database';

interface TransactionListItem extends Transaction {
  cardTransaction?: EnrichedCreditCardTransaction;
  invoiceStatus?: InvoiceStatus | null;
}

function cardTransactionToListItem(
  cardTransaction: EnrichedCreditCardTransaction,
  linkedAccountId: string | null,
  invoiceStatus: InvoiceStatus | null
): TransactionListItem {
  return {
    id: cardTransaction.id,
    user_id: cardTransaction.user_id,
    account_id: linkedAccountId ?? '',
    destination_account_id: null,
    category_id: cardTransaction.category_id,
    type: 'expense',
    amount: cardTransaction.amount,
    description: cardTransaction.description,
    notes: cardTransaction.notes,
    transaction_date: cardTransaction.purchase_date,
    is_paid: invoiceStatus === 'paid',
    is_fixed: cardTransaction.is_fixed,
    recurrence_type: 'none',
    installment_group_id: cardTransaction.installment_group_id,
    installment_number: cardTransaction.installment_number,
    installment_total: cardTransaction.installment_total,
    created_at: cardTransaction.created_at,
    updated_at: cardTransaction.updated_at,
    cardTransaction,
    invoiceStatus,
  };
}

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
): value is TransactionType {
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
  return 'Transferência';
}

function getTransactionAmount(transaction: TransactionListItem): string {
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

function getTransactionStatusLabel(transaction: TransactionListItem): string {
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
  const { showToast } = useToast();
  const { openTransactionModal } = useTransactionModal();
  const {
  onScroll: handleTabBarScroll,
  onScrollBeginDrag: handleTabBarScrollBeginDrag,
  onScrollEndDrag: handleTabBarScrollEndDrag,
  onMomentumScrollEnd: handleTabBarMomentumScrollEnd,
  scrollEventThrottle: tabBarScrollEventThrottle,
} = useTabBarScroll();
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
  const [cardTransactions, setCardTransactions] = useState<EnrichedCreditCardTransaction[]>([]);
  const [cardAccountMap, setCardAccountMap] = useState<Record<string, string | null>>({});
  const [invoiceStatusMap, setInvoiceStatusMap] = useState<Record<string, InvoiceStatus>>({});
  const [filterOptions, setFilterOptions] = useState<{
    accounts: Account[];
    categories: Category[];
    error: string | null;
  }>({ accounts: [], categories: [], error: null });
  const [togglingId, setTogglingId] = useState<string | null>(null);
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
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const activeDate = routeMonth ?? selectedDate;
  const activeTypeFilter = routeTypeFilter ?? typeFilter;
  const yearMonth = formatYearMonth(activeDate);
  const monthLabel = `${MONTH_NAMES_PT[activeDate.getMonth()]} ${activeDate.getFullYear()}`;
  const userId = user?.id;

  const loadSeqRef = useRef(0);

  const loadTransactions = useCallback(async (options?: { silent?: boolean }) => {
    const seq = ++loadSeqRef.current;
    setLoadError(null);
    if (!userId) {
      setTransactions([]);
      setCardTransactions([]);
      setCardAccountMap({});
      setInvoiceStatusMap({});
      setFilterOptions({ accounts: [], categories: [], error: null });
      setCurrentBalance(0);
      setIsLoading(false);
      return;
    }

    if (!options?.silent) setIsLoading(true);
    try {
      const [monthTransactions, monthCardTransactions, accounts, categories, cards] =
        await Promise.all([
          getTransactionsByMonth(userId, yearMonth),
          getCreditCardTransactionsByMonth(userId, yearMonth),
          getAccountsByUser(userId),
          getCategoriesByUser(userId),
          getCreditCardsByUser(userId),
        ]);

      const invoiceIds = Array.from(
        new Set(
          monthCardTransactions
            .map((tx) => tx.invoice_id)
            .filter((id): id is string => Boolean(id))
        )
      );
      const nextInvoiceStatusMap: Record<string, InvoiceStatus> = {};
      if (invoiceIds.length > 0) {
        const { data: invRows, error: invError } = await supabase
          .from('credit_card_invoices')
          .select('id, status')
          .eq('user_id', userId)
          .in('id', invoiceIds);
        if (invError) throw new Error(invError.message);
        for (const inv of invRows ?? []) {
          nextInvoiceStatusMap[inv.id] = inv.status as InvoiceStatus;
        }
      }

      if (seq !== loadSeqRef.current) return; // resposta de um mês/requisição antiga
      const nextCardAccountMap: Record<string, string | null> = {};
      for (const card of cards) {
        nextCardAccountMap[card.id] = card.account_id ?? null;
      }

      setTransactions(monthTransactions);
      setCardTransactions(monthCardTransactions);
      setCardAccountMap(nextCardAccountMap);
      setInvoiceStatusMap(nextInvoiceStatusMap);
      setFilterOptions({ accounts, categories, error: null });
      setCurrentBalance(
        accounts
          .filter((account) => account.include_in_total)
          .reduce((total, account) => total + account.current_balance, 0)
      );
    } catch (error) {
      if (seq !== loadSeqRef.current) return;
      const message =
        error instanceof Error
          ? error.message
          : 'Não foi possível carregar as transações. Tente novamente.';
      setLoadError('Não foi possível carregar as transações. Tente novamente.');
      setTransactions([]);
      setCardTransactions([]);
      setCurrentBalance(0);
      showToast({
        type: 'error',
        title: 'Erro ao carregar transações',
        message,
      });
    } finally {
      if (seq === loadSeqRef.current) setIsLoading(false);
    }
  }, [showToast, userId, yearMonth]);

  useFocusEffect(
    useCallback(() => {
      void loadTransactions();
    }, [loadTransactions])
  );

  useOnDataChangedWhenFocused(() => {
    void loadTransactions({ silent: true });
  });

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadTransactions({ silent: true });
    } finally {
      setIsRefreshing(false);
    }
  }, [loadTransactions]);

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

  const categoryMap = useMemo(
    () => new Map(filterOptions.categories.map((category) => [category.id, category])),
    [filterOptions.categories]
  );

  const listItems = useMemo<TransactionListItem[]>(
    () => [
      ...transactions,
      ...cardTransactions.map((ct) =>
        cardTransactionToListItem(
          ct,
          cardAccountMap[ct.credit_card_id] ?? null,
          invoiceStatusMap[ct.invoice_id] ?? null
        )
      ),
    ],
    [cardAccountMap, cardTransactions, invoiceStatusMap, transactions]
  );

  const monthlyTotals = useMemo(() => {
    // Mesmo critério da Home (getMonthlyTotals): apenas lançamentos de conta efetivados.
    // Compras no cartão não entram aqui: elas viram despesa quando a fatura é paga
    // (lançamento "Pagamento fatura"), então somá-las duplicaria o gasto.
    let income = 0;
    let expenses = 0;
    for (const transaction of transactions) {
      if (!transaction.is_paid) continue;
      if (transaction.type === 'income') income += Math.abs(transaction.amount);
      else if (transaction.type === 'expense') expenses += Math.abs(transaction.amount);
    }
    return { income, expenses, balance: income - expenses };
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase('pt-BR');
    return listItems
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
        if (sortFilter === 'date_asc') return first.transaction_date.localeCompare(second.transaction_date);
        if (sortFilter === 'amount_desc') return Math.abs(second.amount) - Math.abs(first.amount);
        if (sortFilter === 'amount_asc') return Math.abs(first.amount) - Math.abs(second.amount);
        return second.transaction_date.localeCompare(first.transaction_date);
      });
  }, [accountFilter, activeTypeFilter, categoryFilter, listItems, search, sortFilter, statusFilter]);

  const groupedTransactions = useMemo(() => {
    return filteredTransactions.reduce<Record<string, TransactionListItem[]>>((groups, transaction) => {
      const dateKey = transaction.transaction_date.slice(0, 10);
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

  function openTransactionForEditing(transaction: TransactionListItem) {
    if (transaction.cardTransaction) {
      openTransactionModal({
        type: 'card_expense',
        cardId: transaction.cardTransaction.credit_card_id,
        cardTransaction: transaction.cardTransaction,
        onSaved: loadTransactions,
      });
      return;
    }
    openTransactionModal({ transaction, onSaved: loadTransactions });
  }

  async function handleTogglePaid(transaction: TransactionListItem) {
    if (transaction.cardTransaction) return;
    if (!user?.id || togglingId) return;
    const nextPaid = !transaction.is_paid;
    setTogglingId(transaction.id);
    try {
      await toggleTransactionPaid(transaction.id, user.id, nextPaid);
      setTransactions((current) =>
        current.map((item) =>
          item.id === transaction.id ? { ...item, is_paid: nextPaid } : item
        )
      );
      const targetAccount = filterOptions.accounts.find(
        (account) => account.id === transaction.account_id
      );
      if (targetAccount?.include_in_total) {
        const absAmount = Math.abs(transaction.amount);
        const delta =
          transaction.type === 'income'
            ? nextPaid
              ? absAmount
              : -absAmount
            : transaction.type === 'expense'
              ? nextPaid
                ? -absAmount
                : absAmount
              : 0;
        if (delta !== 0) {
          setCurrentBalance((previous) => previous + delta);
        }
      }
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível atualizar o status',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    } finally {
      setTogglingId(null);
    }
  }

  const activeFiltersCount =
    Number(statusFilter !== 'all') +
    Number(accountFilter !== null) +
    Number(categoryFilter !== null) +
    Number(sortFilter !== 'date_desc');

  const cardSurfaceStyle = {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  } as const;

  return (
    <SafeAreaView
      className="flex-1"
      style={{ backgroundColor: colors.background }}
      edges={[]}
    >
      {/* Cabeçalho integrado ao fundo neutro (estilo Mobills) */}
      <View
        className="flex-row items-center justify-between px-5 pb-4"
        style={{
          paddingTop: Math.max(insets.top, 20) + 10,
          backgroundColor: colors.background,
        }}
      >
        <View>
          <Text className="text-2xl font-extrabold" style={{ color: colors.text }}>
            Transações
          </Text>
          <Text className="mt-1 text-sm" style={{ color: colors.textMuted }}>
            Acompanhe suas movimentações
          </Text>
        </View>
        <View
          className="h-12 w-12 items-center justify-center rounded-full"
          style={cardSurfaceStyle}
        >
          <CalendarDays size={22} color={colors.primary} />
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 120 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        onScroll={handleTabBarScroll}
        onScrollBeginDrag={handleTabBarScrollBeginDrag}
        onScrollEndDrag={handleTabBarScrollEndDrag}
        onMomentumScrollEnd={handleTabBarMomentumScrollEnd}
        scrollEventThrottle={tabBarScrollEventThrottle}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <View
          className="mb-4 flex-row items-center justify-between rounded-2xl p-3"
          style={cardSurfaceStyle}
        >
          <Pressable
            onPress={() => changeMonth(-1)}
            accessibilityLabel="Mês anterior"
            className="h-11 w-11 items-center justify-center rounded-full"
            style={{ backgroundColor: colors.background }}
          >
            <ArrowLeft size={20} color={colors.text} />
          </Pressable>
          <Text className="text-lg font-bold capitalize" style={{ color: colors.text }}>
            {monthLabel}
          </Text>
          <Pressable
            onPress={() => changeMonth(1)}
            accessibilityLabel="Próximo mês"
            className="h-11 w-11 items-center justify-center rounded-full"
            style={{ backgroundColor: colors.background }}
          >
            <ArrowRight size={20} color={colors.text} />
          </Pressable>
        </View>

        <View className="mb-3 flex-row gap-3">
          <View className="flex-1 rounded-2xl p-4" style={cardSurfaceStyle}>
            <Wallet size={20} color={colors.primary} />
            <Text className="mt-2 text-xs font-semibold" style={{ color: colors.textMuted }}>
              Saldo atual
            </Text>
            <Text
              className="mt-1 text-lg font-extrabold"
              style={{ color: colors.text }}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrencyBRL(currentBalance)}
            </Text>
          </View>
          <View className="flex-1 rounded-2xl p-4" style={cardSurfaceStyle}>
            <ArrowLeftRight size={20} color={colors.primary} />
            <Text className="mt-2 text-xs font-semibold" style={{ color: colors.textMuted }}>
              Balanço mensal
            </Text>
            <Text
              className={`mt-1 text-lg font-extrabold ${
                monthlyTotals.balance >= 0 ? 'text-income' : 'text-expense'
              }`}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrencyBRL(monthlyTotals.balance)}
            </Text>
            <Text className="mt-0.5 text-[11px]" style={{ color: colors.textMuted }}>
              Apenas efetivados em conta
            </Text>
          </View>
        </View>

        <View className="mb-4 flex-row gap-2.5">
          <View
            className="flex-1 flex-row items-center rounded-2xl px-4"
            style={cardSurfaceStyle}
          >
            <Search size={20} color={colors.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar por descrição"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Buscar transações por descrição"
              className="h-14 flex-1 px-3 text-base"
              style={{ color: colors.text }}
              returnKeyType="search"
            />
            {search.length > 0 ? (
              <Pressable
                onPress={() => setSearch('')}
                accessibilityRole="button"
                accessibilityLabel="Limpar busca"
                className="p-2"
              >
                <X size={19} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => setFilterSheetVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Abrir filtros avançados"
            className="h-14 w-14 items-center justify-center rounded-2xl"
            style={cardSurfaceStyle}
          >
            <SlidersHorizontal size={22} color={colors.primary} />
            {activeFiltersCount > 0 ? (
              <View className="absolute right-1 top-1 h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1">
                <Text className="text-[11px] font-extrabold text-white">{activeFiltersCount}</Text>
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
                className="min-h-[42px] items-center justify-center rounded-full px-4 py-2"
                style={{
                  backgroundColor: selected ? colors.primary : colors.card,
                  borderWidth: selected ? 0 : 1,
                  borderColor: colors.border,
                }}
              >
                <Text
                  className="text-sm font-semibold"
                  style={{ color: selected ? '#FFFFFF' : colors.text }}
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
          <View className="rounded-2xl px-5 py-8" style={cardSurfaceStyle}>
            <Text className="text-center text-base font-medium text-expense">{loadError}</Text>
            <Pressable onPress={() => void loadTransactions()} className="mt-4 items-center">
              <Text className="text-base font-bold" style={{ color: colors.primary }}>
                Tentar novamente
              </Text>
            </Pressable>
          </View>
        ) : Object.keys(groupedTransactions).length === 0 ? (
          <View className="items-center rounded-2xl px-5 py-10" style={cardSurfaceStyle}>
            <ReceiptEmptyIcon color={colors.textMuted} />
            <Text className="mt-3 text-base font-bold" style={{ color: colors.text }}>
              Nenhuma transação encontrada
            </Text>
            <Text
              className="mt-1 text-center text-sm leading-5"
              style={{ color: colors.textMuted }}
            >
              {listItems.length === 0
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
              <Text
                className="mb-2 ml-1 text-sm font-bold capitalize"
                style={{ color: colors.textMuted }}
              >
                {formatTransactionDate(date)}
              </Text>
              <Animated.View
                layout={LinearTransition.springify()}
                className="rounded-3xl px-4"
                style={cardSurfaceStyle}
              >
                {items.map((transaction, index) => {
                  const amountColor =
                    transaction.type === 'income'
                      ? 'text-income'
                      : transaction.type === 'expense'
                        ? 'text-expense'
                        : '';
                  const cardItem = transaction.cardTransaction;
                  const category = transaction.category_id
                    ? categoryMap.get(transaction.category_id)
                    : undefined;
                  const CategoryIcon =
                    category && transaction.type !== 'transfer'
                      ? getCategoryIcon(category.icon)
                      : null;
                  const hasInstallments =
                    Boolean(transaction.installment_total && transaction.installment_total > 1) &&
                    Boolean(transaction.installment_number);
                  return (
                    <Animated.View key={transaction.id} layout={LinearTransition.springify()}>
                      <Pressable
                        onPress={() => openTransactionForEditing(transaction)}
                        className="min-h-[72px] flex-row items-center py-4"
                        style={
                          index < items.length - 1
                            ? { borderBottomWidth: 1, borderBottomColor: colors.border }
                            : undefined
                        }
                      >
                        <View
                          className="mr-3.5 h-12 w-12 items-center justify-center rounded-full"
                          style={{
                            backgroundColor:
                              CategoryIcon && category
                                ? `${category.color}20`
                                : colors.background,
                          }}
                        >
                          {CategoryIcon && category ? (
                            React.createElement(CategoryIcon, { size: 22, color: category.color })
                          ) : transaction.type === 'income' ? (
                            <ArrowUpCircle size={23} color={colors.income} />
                          ) : transaction.type === 'expense' ? (
                            <ArrowDownCircle size={23} color={colors.expense} />
                          ) : (
                            <ArrowLeftRight size={22} color={colors.primary} />
                          )}
                        </View>
                        <View className="flex-1 pr-2">
                          <View className="flex-row items-center gap-1.5">
                            <Text
                              className="flex-shrink text-base font-bold"
                              style={{ color: colors.text }}
                              numberOfLines={1}
                            >
                              {transaction.description}
                            </Text>
                            {hasInstallments ? (
                              <View
                                className="rounded-full px-2 py-0.5"
                                style={{ backgroundColor: `${colors.primary}15` }}
                              >
                                <Text
                                  className="text-xs font-bold"
                                  style={{ color: colors.primary }}
                                >
                                  {transaction.installment_number}/{transaction.installment_total}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text className="mt-1 text-sm" style={{ color: colors.textMuted }}>
                            {getTransactionTypeLabel(transaction.type)}
                            {category ? ` · ${category.name}` : ''}
                          </Text>
                        </View>
                        <View className="items-end gap-1.5">
                          <Text
                            className={`text-base font-extrabold ${amountColor}`}
                            style={!amountColor ? { color: colors.text } : undefined}
                            numberOfLines={1}
                          >
                            {getTransactionAmount(transaction)}
                          </Text>
                          {cardItem ? (
                            <View className="flex-row items-center gap-1.5">
                              <CreditCard
                                size={14}
                                color={transaction.is_paid ? colors.income : colors.primary}
                              />
                              <Text
                                className="text-xs font-semibold"
                                style={{
                                  color: transaction.is_paid ? colors.income : colors.primary,
                                }}
                                numberOfLines={1}
                              >
                                {cardItem.card_name
                                  ? `${cardItem.card_name} · ${
                                      transaction.is_paid ? 'Fatura paga' : 'Fatura em aberto'
                                    }`
                                  : transaction.is_paid
                                    ? 'Fatura paga'
                                    : 'Fatura em aberto'}
                              </Text>
                            </View>
                          ) : (
                            <Pressable
                              onPress={(event) => {
                                event.stopPropagation();
                                void handleTogglePaid(transaction);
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
                              className="min-h-[30px] flex-row items-center gap-1.5 pl-1"
                            >
                              <Animated.View
                                key={transaction.is_paid ? 'paid' : 'pending'}
                                entering={FadeIn.duration(120)}
                                className={`h-6 w-6 items-center justify-center rounded-full ${
                                  transaction.is_paid
                                    ? 'bg-income'
                                    : 'border border-amber-500 bg-transparent'
                                }`}
                              >
                                {transaction.is_paid ? (
                                  <Text className="text-xs font-extrabold leading-4 text-white">
                                    ✓
                                  </Text>
                                ) : null}
                              </Animated.View>
                              <Text
                                className={`text-xs font-semibold ${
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
  return <CalendarDays size={28} color={color} />;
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
      className="min-h-[36px] flex-row items-center rounded-full border px-3.5 py-1.5"
      style={{ borderColor: `${colors.primary}50`, backgroundColor: `${colors.primary}10` }}
    >
      <Text className="max-w-44 text-sm font-semibold" style={{ color: colors.primary }} numberOfLines={1}>
        {label}
      </Text>
      <Text className="ml-1.5 text-base font-bold" style={{ color: colors.primary }}>×</Text>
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
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={StyleSheet.absoluteFill}>
        <Pressable
          onPress={onClose}
          accessibilityLabel="Fechar filtros"
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)' }]}
        />
        <View className="flex-1 justify-end">
          <Animated.View
            entering={SlideInDown.duration(220)}
            className="max-h-[88%] rounded-t-[28px] px-5 pt-4"
            style={{ backgroundColor: colors.background }}
          >
            <View className="mb-3 flex-row items-center justify-between">
              <View>
                <Text className="text-xl font-extrabold" style={{ color: colors.text }}>
                  Filtros
                </Text>
                <Text className="mt-1 text-sm" style={{ color: colors.textMuted }}>
                  Refine as movimentações exibidas
                </Text>
              </View>
              <Pressable onPress={onClose} accessibilityLabel="Fechar filtros" className="px-2 py-2">
                <Text className="text-base font-bold" style={{ color: colors.primary }}>Fechar</Text>
              </Pressable>
            </View>
            {error ? <Text className="mb-2 text-sm text-expense">{error}</Text> : null}
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 16 }}
            >
              <Text className="mb-2 mt-2 text-base font-bold" style={{ color: colors.text }}>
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
                      className="min-h-[46px] flex-1 items-center justify-center rounded-full border px-2 py-3"
                      style={{
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected ? `${colors.primary}12` : colors.card,
                      }}
                    >
                      <Text
                        className="text-sm font-bold"
                        style={{ color: selected ? colors.primary : colors.text }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text className="mb-2 text-base font-bold" style={{ color: colors.text }}>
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

              <Text className="mb-2 mt-4 text-base font-bold" style={{ color: colors.text }}>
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

              <Text className="mb-2 mt-4 text-base font-bold" style={{ color: colors.text }}>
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
            <View className="flex-row gap-3 border-t py-3.5" style={{ borderColor: colors.border }}>
              <Pressable
                onPress={onReset}
                className="min-h-[48px] flex-1 items-center justify-center rounded-xl border py-3"
                style={{ borderColor: colors.border }}
              >
                <Text className="text-base font-bold" style={{ color: colors.text }}>
                  Limpar
                </Text>
              </Pressable>
              <Pressable
                onPress={onClose}
                className="min-h-[48px] flex-1 items-center justify-center rounded-xl py-3"
                style={{ backgroundColor: colors.primary }}
              >
                <Text className="text-base font-bold text-white">Aplicar filtros</Text>
              </Pressable>
            </View>
          </Animated.View>
        </View>
      </View>
    </Modal>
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
      className="mb-1.5 min-h-[52px] flex-row items-center rounded-xl px-3.5"
      style={{ backgroundColor: selected ? `${colors.primary}10` : colors.card }}
    >
      <View
        className="mr-3 h-3 w-3 rounded-full"
        style={{ backgroundColor: color ?? (selected ? colors.primary : colors.border) }}
      />
      <Text
        className="flex-1 text-base font-medium"
        style={{ color: selected ? colors.primary : colors.text }}
        numberOfLines={1}
      >
        {label}
      </Text>
      {selected ? <Check size={19} color={colors.primary} /> : null}
    </Pressable>
  );
}
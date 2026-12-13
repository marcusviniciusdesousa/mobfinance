import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useOnDataChangedWhenFocused } from '@/services/dataRefresh';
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
  CreditCard as CreditCardIcon,
} from 'lucide-react-native';
import { useTransactionModal } from '@/components/transactions/TransactionModalProvider';
import {
  getAllAccountsByUser,
  getAllCategoriesByUser,
  getCreditCardHomeSummaryByUser,
  getTransactionsByMonth,
  type CreditCardHomeSummaryItem,
} from '@/services/supabaseRepository';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { Account, Category, Transaction } from '@/types/database';
import { getCategoryIcon } from '@/constants/categoryIcons';

type TransactionFilter = 'all' | 'expense' | 'income';
type InvoiceEventKind = 'closing' | 'due';

interface InvoiceEvent {
  id: string;
  kind: InvoiceEventKind;
  cardName: string;
  cardColor: string;
  dateKey: string;
  /** Fechamento: total da fatura. Vencimento: valor em aberto. `null` se a fatura ainda não existe. */
  amount: number | null;
  isPaid: boolean;
}

const CLOSING_COLOR = '#F59E0B';
const DUE_COLOR = '#8B5CF6';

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

function shiftMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const zeroBased = year * 12 + (month - 1) + delta;
  const targetYear = Math.floor(zeroBased / 12);
  const targetMonth = ((zeroBased % 12) + 12) % 12;
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}`;
}

function buildClampedDateKey(monthKey: string, day: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const maxDay = new Date(year, month, 0).getDate();
  const safeDay = Math.max(1, Math.min(maxDay, day));
  return `${monthKey}-${String(safeDay).padStart(2, '0')}`;
}

/**
 * Gera os eventos de fechamento/vencimento que caem no mês exibido.
 * Segue a mesma regra de `computeInvoiceDates` do repositório:
 * - fechamento da fatura do mês M ocorre em M;
 * - se due_day >= closing_day, o vencimento é em M (fatura de M);
 * - se due_day < closing_day, o vencimento em M pertence à fatura de M-1.
 * Quando a fatura existe, usa as datas reais gravadas nela.
 */
function buildInvoiceEvents(
  monthKey: string,
  currentSummary: CreditCardHomeSummaryItem[],
  previousSummary: CreditCardHomeSummaryItem[]
): InvoiceEvent[] {
  const previousInvoiceByCard = new Map(
    previousSummary.map((item) => [item.card.id, item.currentInvoice])
  );
  const events: InvoiceEvent[] = [];

  for (const { card, currentInvoice } of currentSummary) {
    const closingDay = Number(card.closing_day);
    const dueDay = Number(card.due_day);

    const closingKey =
      currentInvoice?.closing_date?.slice(0, 10) ?? buildClampedDateKey(monthKey, closingDay);
    if (closingKey.slice(0, 7) === monthKey) {
      events.push({
        id: `${card.id}-closing-${closingKey}`,
        kind: 'closing',
        cardName: card.name,
        cardColor: card.color,
        dateKey: closingKey,
        amount: currentInvoice ? Number(currentInvoice.total_amount ?? 0) : null,
        isPaid: false,
      });
    }

    const dueInvoice =
      dueDay >= closingDay ? currentInvoice : (previousInvoiceByCard.get(card.id) ?? null);
    const dueKey = dueInvoice?.due_date?.slice(0, 10) ?? buildClampedDateKey(monthKey, dueDay);
    if (dueKey.slice(0, 7) === monthKey) {
      const remaining = dueInvoice
        ? Math.max(0, Number(dueInvoice.total_amount ?? 0) - Number(dueInvoice.paid_amount ?? 0))
        : null;
      events.push({
        id: `${card.id}-due-${dueKey}`,
        kind: 'due',
        cardName: card.name,
        cardColor: card.color,
        dateKey: dueKey,
        amount: remaining,
        isPaid: dueInvoice?.status === 'paid',
      });
    }
  }

  return events;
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
  const [invoiceEvents, setInvoiceEvents] = useState<InvoiceEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const yearMonth = useMemo(() => getYearMonth(selectedDate), [selectedDate]);
  const monthLabel = `${MONTH_NAMES_PT[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
  const todayKey = getDateKey(getLocalToday());

  const loadCalendarData = useCallback(async () => {
    // Descarta respostas antigas quando o usuário troca de mês rapidamente.
    const requestId = ++requestIdRef.current;
    const isStale = () => requestId !== requestIdRef.current;

    if (!userId) {
      setTransactions([]);
      setCategories([]);
      setAccounts([]);
      setInvoiceEvents([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const previousMonthKey = shiftMonthKey(yearMonth, -1);
      const [monthTransactions, allCategories, allAccounts, invoiceSummaries] = await Promise.all([
        getTransactionsByMonth(userId, yearMonth),
        getAllCategoriesByUser(userId),
        getAllAccountsByUser(userId),
        // Indicadores de fatura são complementares: se falharem, o calendário segue funcionando.
        Promise.all([
          getCreditCardHomeSummaryByUser(userId, yearMonth),
          getCreditCardHomeSummaryByUser(userId, previousMonthKey),
        ]).catch(() => null),
      ]);

      if (isStale()) return;

      setTransactions(monthTransactions);
      setCategories(allCategories);
      setAccounts(allAccounts);
      setInvoiceEvents(
        invoiceSummaries
          ? buildInvoiceEvents(yearMonth, invoiceSummaries[0], invoiceSummaries[1])
          : []
      );
    } catch (error) {
      if (isStale()) return;
      const message =
        error instanceof Error ? error.message : 'Não foi possível carregar o calendário.';
      setLoadError(message);
      setTransactions([]);
      setCategories([]);
      setAccounts([]);
      setInvoiceEvents([]);
      Alert.alert('Erro ao carregar calendário', message);
    } finally {
      if (!isStale()) setIsLoading(false);
    }
  }, [userId, yearMonth]);

  useFocusEffect(
    useCallback(() => {
      void loadCalendarData();
    }, [loadCalendarData])
  );

  useOnDataChangedWhenFocused(() => {
    void loadCalendarData();
  });

  const transactionsByDate = useMemo(() => {
    const grouped = new Map<string, Transaction[]>();
    transactions.forEach((transaction) => {
      const dateKey = transaction.transaction_date.slice(0, 10);
      const dayTransactions = grouped.get(dateKey) ?? [];
      dayTransactions.push(transaction);
      grouped.set(dateKey, dayTransactions);
    });
    return grouped;
  }, [transactions]);

  const invoiceEventsByDate = useMemo(() => {
    const grouped = new Map<string, InvoiceEvent[]>();
    invoiceEvents.forEach((event) => {
      const list = grouped.get(event.dateKey) ?? [];
      list.push(event);
      grouped.set(event.dateKey, list);
    });
    return grouped;
  }, [invoiceEvents]);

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
  // Fechamento/vencimento de fatura são eventos de despesa: ficam fora do filtro "Receitas".
  const selectedDayInvoiceEvents =
    filter === 'income' ? [] : (invoiceEventsByDate.get(selectedDateKey) ?? []);
  const hasSelectedDayContent =
    selectedDayTransactions.length > 0 || selectedDayInvoiceEvents.length > 0;
  const isSelectedToday = selectedDateKey === todayKey;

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
    openTransactionModal({ transaction, onSaved: loadCalendarData });
  }

  function openNewTransactionOnSelectedDate() {
    openTransactionModal({ onSaved: loadCalendarData });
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
            accessibilityRole="button"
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
            accessibilityRole="button"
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
              const cellDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), day);
              const dayKey = getDateKey(cellDate);
              const dayTransactions = transactionsByDate.get(dayKey) ?? [];
              const dayInvoiceEvents = invoiceEventsByDate.get(dayKey) ?? [];
              const hasClosing = dayInvoiceEvents.some((event) => event.kind === 'closing');
              const hasDue = dayInvoiceEvents.some((event) => event.kind === 'due');
              const hasExpense = dayTransactions.some(
                (transaction) => transaction.type === 'expense'
              );
              const hasIncome = dayTransactions.some(
                (transaction) => transaction.type === 'income'
              );
              const indicatorColor =
                hasExpense && hasIncome
                  ? '#3B82F6'
                  : hasExpense
                    ? '#EF4444'
                    : hasIncome
                      ? '#10B981'
                      : null;
              const isSelected = dayKey === selectedDateKey;
              const isToday = dayKey === todayKey;

              const circleClass = isSelected
                ? 'border-2 border-primary bg-primary/25'
                : isToday
                  ? 'border border-primary/40 bg-primary/10'
                  : '';
              const textClass = isSelected
                ? 'font-extrabold text-primary'
                : isToday
                  ? 'font-bold text-primary'
                  : 'font-medium text-slate-800 dark:text-slate-200';

              const accessibilityParts = [
                `${day} de ${MONTH_NAMES_PT[selectedDate.getMonth()]}`,
                isToday ? 'hoje' : null,
                hasClosing ? 'fechamento de fatura' : null,
                hasDue ? 'vencimento de fatura' : null,
              ].filter(Boolean);

              return (
                <Pressable
                  key={dayKey}
                  onPress={() => setSelectedDate(cellDate)}
                  accessibilityRole="button"
                  accessibilityLabel={accessibilityParts.join(', ')}
                  accessibilityState={{ selected: isSelected }}
                  className="items-center justify-center"
                  style={{ width: '14.2857%', height: 50 }}
                >
                  <View className={`h-8 w-8 items-center justify-center rounded-full ${circleClass}`}>
                    <Text className={`text-sm ${textClass}`}>{day}</Text>
                  </View>
                  <View
                    style={{ backgroundColor: indicatorColor ?? 'transparent' }}
                    className="mt-1 h-1.5 w-1.5 rounded-full"
                  />
                  {(hasClosing || hasDue) && (
                    <View
                      pointerEvents="none"
                      style={{ position: 'absolute', top: 2, right: 4, flexDirection: 'row', gap: 2 }}
                    >
                      {hasClosing && (
                        <View
                          style={{ backgroundColor: CLOSING_COLOR }}
                          className="h-2 w-2 rounded-sm"
                        />
                      )}
                      {hasDue && (
                        <View
                          style={{ backgroundColor: DUE_COLOR }}
                          className="h-2 w-2 rounded-sm"
                        />
                      )}
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>

          <View className="mt-3 flex-row flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 dark:border-slate-700">
            <LegendDot color="#EF4444" label="Despesas" />
            <LegendDot color="#10B981" label="Receitas" />
            <LegendDot color="#3B82F6" label="Despesas e receitas" />
            <LegendSquare color={CLOSING_COLOR} label="Fecha fatura" />
            <LegendSquare color={DUE_COLOR} label="Vence fatura" />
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
            {isSelectedToday ? ' · Hoje' : ''}
          </Text>
          {isLoading ? (
            <Text className="py-7 text-center text-sm text-slate-500 dark:text-slate-400">
              Carregando lançamentos...
            </Text>
          ) : loadError ? (
            <Text className="py-7 text-center text-sm text-red-600">{loadError}</Text>
          ) : !hasSelectedDayContent ? (
            <Text className="py-7 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhum lançamento para este dia.
            </Text>
          ) : (
            <View>
              {selectedDayInvoiceEvents.map((event, index) => (
                <InvoiceEventRow
                  key={event.id}
                  event={event}
                  isLast={
                    index === selectedDayInvoiceEvents.length - 1 &&
                    selectedDayTransactions.length === 0
                  }
                />
              ))}
              {selectedDayTransactions.map((transaction, index) => (
                <CalendarTransactionRow
                  key={transaction.id}
                  transaction={transaction}
                  category={
                    transaction.category_id ? categoryById.get(transaction.category_id) : undefined
                  }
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

          <Pressable
            onPress={openNewTransactionOnSelectedDate}
            accessibilityRole="button"
            accessibilityLabel={`Novo lançamento em ${formatDayHeading(selectedDate)}`}
            className="mt-4 items-center justify-center rounded-full bg-primary py-3 active:opacity-80"
          >
            <Text className="text-sm font-extrabold text-white">+ Novo lançamento nesta data</Text>
          </Pressable>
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

function LegendSquare({ color, label }: { color: string; label: string }) {
  return (
    <View className="flex-row items-center">
      <View style={{ backgroundColor: color }} className="mr-1.5 h-2 w-2 rounded-sm" />
      <Text className="text-[10px] text-slate-500 dark:text-slate-400">{label}</Text>
    </View>
  );
}

function InvoiceEventRow({ event, isLast }: { event: InvoiceEvent; isLast: boolean }) {
  const isClosing = event.kind === 'closing';
  const accent = isClosing ? CLOSING_COLOR : DUE_COLOR;
  const title = isClosing ? 'Fechamento da fatura' : 'Vencimento da fatura';
  const statusLabel = isClosing ? null : event.isPaid ? 'Paga' : 'Pendente';
  const amountLabel = event.amount === null ? '—' : formatCurrency(event.amount);

  return (
    <View
      accessible
      accessibilityLabel={`${title} ${event.cardName}, ${amountLabel}${
        statusLabel ? `, ${statusLabel}` : ''
      }`}
      className={`flex-row items-center py-3 ${
        isLast ? '' : 'border-b border-slate-100 dark:border-slate-700'
      }`}
    >
      <View
        style={{ backgroundColor: `${accent}20` }}
        className="mr-3 h-10 w-10 items-center justify-center rounded-full"
      >
        <CreditCardIcon size={18} color={accent} />
      </View>
      <View className="flex-1 pr-2">
        <Text numberOfLines={1} className="text-sm font-bold text-slate-900 dark:text-slate-100">
          {title}
        </Text>
        <Text numberOfLines={1} className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          <Text style={{ color: event.cardColor }}>● </Text>
          {event.cardName}
        </Text>
      </View>
      <View className="items-end">
        <Text className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
          {amountLabel}
        </Text>
        {statusLabel && (
          <Text
            className="mt-1 text-[10px]"
            style={{ color: event.isPaid ? '#10B981' : '#F59E0B' }}
          >
            {statusLabel}
          </Text>
        )}
      </View>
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
  const Icon = isTransfer ? ArrowLeftRight : getCategoryIcon(category?.icon ?? 'Tag');
  const detailLabel = isTransfer
    ? `${account?.name ?? 'Conta'} → ${destinationAccount?.name ?? 'Conta de destino'}`
    : `${category?.name ?? 'Sem categoria'} · ${account?.name ?? 'Conta'}`;
  const amountColor = isIncome ? '#10B981' : isExpense ? '#EF4444' : '#5E35B1';
  const amountPrefix = isIncome ? '+' : isExpense ? '−' : '';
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

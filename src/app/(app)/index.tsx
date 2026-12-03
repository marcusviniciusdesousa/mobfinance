import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Landmark,
  Plus,
  Receipt,
  Sparkles,
  Wallet,
} from 'lucide-react-native';
import { BankBadge } from '@/components/accounts/BankBadge';
import { CreateAccountModal } from '@/components/accounts/CreateAccountModal';
import { MobillsHeader } from '@/components/home/MobillsHeader';
import {
  getAccountsByUser,
  getMonthlyTotals,
  getTransactionsByMonth,
  subscribeSyncQueueChange,
} from '@/database/sqlite';
import { useAuth } from '@/services/auth/AuthProvider';
import {
  getHideBalancesPreference,
  setHideBalancesPreference,
} from '@/services/security/appLockStorage';
import { syncEngine, type SyncStatusSnapshot } from '@/services/syncEngine';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { Account, AccountType, Transaction } from '@/types/database';

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Conta Corrente',
  savings: 'Poupança',
  wallet: 'Carteira',
  investment: 'Investimento',
  other: 'Outra',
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
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate.slice(0, 10);
  }
  return parsed.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

export default function HomeScreen() {
  const { user, profile } = useAuth();
  const { colors } = useAppTheme();
  const router = useRouter();

  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [hideBalances, setHideBalances] = useState(false);
  const [syncSnapshot, setSyncSnapshot] = useState<SyncStatusSnapshot>(() =>
    syncEngine.getSnapshot()
  );
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [monthlyTotals, setMonthlyTotals] = useState<{ income: number; expense: number }>({
    income: 0,
    expense: 0,
  });
  const [createAccountVisible, setCreateAccountVisible] = useState(false);
  const [quickActionVisible, setQuickActionVisible] = useState(false);

  const yearMonthKey = useMemo(() => formatYearMonthKey(selectedDate), [selectedDate]);
  const monthLabel = useMemo(
    () => `${MONTH_NAMES_PT[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`,
    [selectedDate]
  );

  const userName =
    profile?.full_name ??
    (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null);
  const initials = useMemo(() => getInitials(userName, user?.email), [userName, user?.email]);

  const loadLocalData = useCallback(() => {
    if (!user?.id) {
      setAccounts([]);
      setTransactions([]);
      setMonthlyTotals({ income: 0, expense: 0 });
      return;
    }

    setAccounts(getAccountsByUser(user.id));
    setTransactions(getTransactionsByMonth(user.id, yearMonthKey, 6));
    setMonthlyTotals(getMonthlyTotals(user.id, yearMonthKey));
  }, [user?.id, yearMonthKey]);

  useEffect(() => {
    void getHideBalancesPreference().then(setHideBalances);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadLocalData();
    }, [loadLocalData])
  );

  useEffect(() => {
    const unsubscribeSync = syncEngine.subscribe((snapshot) => {
      setSyncSnapshot(snapshot);
      loadLocalData();
    });

    const unsubscribeQueue = subscribeSyncQueueChange(() => {
      loadLocalData();
    });

    loadLocalData();

    return () => {
      unsubscribeSync();
      unsubscribeQueue();
    };
  }, [loadLocalData]);

  const totalBalance = useMemo(() => {
    return accounts
      .filter((acc) => acc.include_in_total)
      .reduce((sum, acc) => sum + acc.current_balance, 0);
  }, [accounts]);

  async function handleToggleHideBalances() {
    const next = !hideBalances;
    setHideBalances(next);
    await setHideBalancesPreference(next);
  }

  function handlePrevMonth() {
    setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  }

  function handleNextMonth() {
    setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  }

  function handleSilentSyncPress() {
    if (syncSnapshot.isOnline && !syncSnapshot.isSyncing && syncSnapshot.pendingCount > 0) {
      void syncEngine.syncPendingQueue();
      return;
    }
    router.push('/(app)/settings');
  }

  const displayMoney = (value: number) => (hideBalances ? 'R$ •••••' : formatCurrencyBRL(value));

  return (
    <View className="flex-1 bg-background-light dark:bg-background-dark">
      {/* Topo Roxo Estilo Mobills */}
      <View className="rounded-b-[32px] bg-primary pb-14 shadow-md">
        <SafeAreaView edges={['top']}>
          <MobillsHeader
            initials={initials}
            monthLabel={monthLabel}
            hideBalances={hideBalances}
            isOnline={syncSnapshot.isOnline}
            isSyncing={syncSnapshot.isSyncing}
            pendingCount={syncSnapshot.pendingCount}
            hasSyncError={Boolean(syncSnapshot.lastError)}
            onPressAvatar={() => router.push('/(app)/profile')}
            onPrevMonth={handlePrevMonth}
            onNextMonth={handleNextMonth}
            onToggleHideBalances={() => void handleToggleHideBalances()}
            onPressSyncIcon={handleSilentSyncPress}
          />
        </SafeAreaView>
      </View>

      <ScrollView
        className="-mt-10 flex-1"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 108 }}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Card Principal de Saldo Geral + Receitas e Despesas */}
        <Animated.View
          entering={FadeInDown.duration(260)}
          layout={LinearTransition.springify()}
          className="mb-5 rounded-3xl bg-card-light p-5 shadow-md dark:bg-card-dark"
          style={{ borderWidth: 1, borderColor: colors.border }}
        >
          <Text className="text-center text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Saldo Geral
          </Text>

          <Animated.Text
            key={`${hideBalances}-${totalBalance}`}
            entering={FadeIn.duration(180)}
            className="mt-1.5 text-center text-3xl font-extrabold text-slate-900 dark:text-slate-100"
          >
            {displayMoney(totalBalance)}
          </Animated.Text>

          <View className="mt-5 flex-row gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            {/* Receitas */}
            <View className="flex-1 flex-row items-center gap-2.5 rounded-2xl bg-income/10 p-3">
              <ArrowUpCircle size={24} color="#26A69A" />
              <View className="flex-1">
                <Text className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Receitas
                </Text>
                <Text className="text-sm font-bold text-income" numberOfLines={1}>
                  {displayMoney(monthlyTotals.income)}
                </Text>
              </View>
            </View>

            {/* Despesas */}
            <View className="flex-1 flex-row items-center gap-2.5 rounded-2xl bg-expense/10 p-3">
              <ArrowDownCircle size={24} color="#EF4444" />
              <View className="flex-1">
                <Text className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Despesas
                </Text>
                <Text className="text-sm font-bold text-expense" numberOfLines={1}>
                  {displayMoney(monthlyTotals.expense)}
                </Text>
              </View>
            </View>
          </View>
        </Animated.View>

        {/* 2. Card Minhas Contas */}
        <Animated.View
          entering={FadeInDown.delay(80).duration(260)}
          layout={LinearTransition.springify()}
          className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
          style={{ borderWidth: 1, borderColor: colors.border }}
        >
          <View className="mb-4 flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <Wallet size={18} color="#5E35B1" />
              <Text className="text-base font-bold text-slate-900 dark:text-slate-100">
                Minhas Contas
              </Text>
            </View>

            <Pressable
              onPress={() => setCreateAccountVisible(true)}
              className="flex-row items-center gap-1 rounded-full bg-primary/10 px-3 py-1.5 active:opacity-75"
            >
              <Plus size={14} color="#5E35B1" />
              <Text className="text-xs font-bold text-primary dark:text-primary-light">
                Nova Conta
              </Text>
            </Pressable>
          </View>

          {accounts.length === 0 ? (
            <Pressable
              onPress={() => setCreateAccountVisible(true)}
              className="items-center rounded-2xl border border-dashed border-slate-300 bg-background-light px-4 py-6 active:opacity-80 dark:border-slate-700 dark:bg-background-dark"
            >
              <View className="mb-2 h-11 w-11 items-center justify-center rounded-full bg-primary/15">
                <Landmark size={20} color="#5E35B1" />
              </View>
              <Text className="text-sm font-bold text-slate-800 dark:text-slate-200">
                Cadastre sua primeira conta
              </Text>
              <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
                Escolha entre os 15 principais bancos brasileiros ou carteira física.
              </Text>
            </Pressable>
          ) : (
            <View className="gap-3">
              {accounts.map((acc) => (
                <View
                  key={acc.id}
                  className="flex-row items-center justify-between rounded-2xl bg-background-light p-3.5 dark:bg-background-dark"
                >
                  <View className="flex-1 flex-row items-center gap-3 pr-2">
                    <BankBadge bankPreset={acc.bank_preset} fallbackColor={acc.color} size="md" />
                    <View className="flex-1">
                      <Text
                        className="text-sm font-bold text-slate-900 dark:text-slate-100"
                        numberOfLines={1}
                      >
                        {acc.name}
                      </Text>
                      <Text className="text-xs text-slate-500 dark:text-slate-400">
                        {ACCOUNT_TYPE_LABELS[acc.type]}
                      </Text>
                    </View>
                  </View>

                  <Text
                    className={`text-sm font-bold ${
                      acc.current_balance >= 0
                        ? 'text-slate-900 dark:text-slate-100'
                        : 'text-expense'
                    }`}
                  >
                    {displayMoney(acc.current_balance)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </Animated.View>

        {/* 3. Card Últimas Movimentações */}
        <Animated.View
          entering={FadeInDown.delay(150).duration(260)}
          layout={LinearTransition.springify()}
          className="rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
          style={{ borderWidth: 1, borderColor: colors.border }}
        >
          <View className="mb-4 flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <Receipt size={18} color="#5E35B1" />
              <Text className="text-base font-bold text-slate-900 dark:text-slate-100">
                Últimas Movimentações
              </Text>
            </View>
            <Text className="text-xs font-medium capitalize text-slate-400">{monthLabel}</Text>
          </View>

          {transactions.length === 0 ? (
            <View className="items-center rounded-2xl bg-background-light px-4 py-6 dark:bg-background-dark">
              <View className="mb-2 h-11 w-11 items-center justify-center rounded-full bg-primary/10">
                <Sparkles size={20} color="#7E57C2" />
              </View>
              <Text className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Sem lançamentos neste mês
              </Text>
              <Text className="mt-1 text-center text-xs leading-4 text-slate-500 dark:text-slate-400">
                Suas receitas, despesas e transferências de {monthLabel.toLowerCase()} aparecerão
                aqui.
              </Text>
            </View>
          ) : (
            <View className="gap-3">
              {transactions.map((tx) => {
                const isIncome = tx.type === 'income';
                const isExpense = tx.type === 'expense';
                const amountColor = isIncome
                  ? 'text-income'
                  : isExpense
                    ? 'text-expense'
                    : 'text-slate-700 dark:text-slate-300';

                return (
                  <View
                    key={tx.id}
                    className="flex-row items-center justify-between rounded-2xl bg-background-light p-3.5 dark:bg-background-dark"
                  >
                    <View className="flex-1 pr-3">
                      <Text
                        className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                        numberOfLines={1}
                      >
                        {tx.description}
                      </Text>
                      <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {formatShortDate(tx.date)} • {tx.is_paid ? 'Efetivado' : 'Previsto'}
                      </Text>
                    </View>

                    <Text className={`text-sm font-bold ${amountColor}`}>
                      {hideBalances
                        ? 'R$ •••••'
                        : `${isIncome ? '+' : isExpense ? '-' : ''}${formatCurrencyBRL(
                            Math.abs(tx.amount)
                          )}`}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
        </Animated.View>
      </ScrollView>

      {/* Botão Flutuante (+) */}
      <Pressable
        onPress={() => setQuickActionVisible(true)}
        className="absolute bottom-7 right-6 h-16 w-16 items-center justify-center rounded-full bg-primary shadow-lg active:scale-95"
        accessibilityLabel="Novo lançamento ou conta"
      >
        <Plus size={28} color="#FFFFFF" />
      </Pressable>

      {/* Modal de Ação Rápida do FAB */}
      <Modal
        visible={quickActionVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setQuickActionVisible(false)}
        statusBarTranslucent
      >
        <Pressable
          className="flex-1 justify-end bg-black/50 px-5 pb-8"
          onPress={() => setQuickActionVisible(false)}
        >
          <Animated.View
            entering={FadeInDown.duration(180)}
            className="rounded-3xl bg-card-light p-5 shadow-xl dark:bg-card-dark"
          >
            <Text className="mb-1 text-base font-bold text-slate-900 dark:text-slate-100">
              Ação Rápida
            </Text>
            <Text className="mb-4 text-xs text-slate-500 dark:text-slate-400">
              Escolha o que deseja adicionar no MobFinance
            </Text>

            <Pressable
              onPress={() => {
                setQuickActionVisible(false);
                setCreateAccountVisible(true);
              }}
              className="mb-2.5 flex-row items-center gap-3 rounded-2xl bg-primary/10 p-4 active:opacity-80"
            >
              <Landmark size={20} color="#5E35B1" />
              <View className="flex-1">
                <Text className="text-sm font-bold text-primary dark:text-primary-light">
                  Nova Conta Bancária
                </Text>
                <Text className="text-xs text-slate-500 dark:text-slate-400">
                  Adicione banco brasileiro, carteira ou poupança
                </Text>
              </View>
            </Pressable>

            <View className="flex-row items-center gap-3 rounded-2xl bg-background-light p-4 opacity-75 dark:bg-background-dark">
              <Receipt size={20} color={colors.textMuted} />
              <View className="flex-1">
                <Text className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Lançar Receita / Despesa
                </Text>
                <Text className="text-xs text-slate-500 dark:text-slate-400">
                  Fluxo completo de transações disponível na próxima etapa
                </Text>
              </View>
            </View>
          </Animated.View>
        </Pressable>
      </Modal>

      {/* Modal Bottom Sheet de Criação de Conta */}
      {user?.id ? (
        <CreateAccountModal
          visible={createAccountVisible}
          userId={user.id}
          onClose={() => setCreateAccountVisible(false)}
          onCreated={loadLocalData}
        />
      ) : null}
    </View>
  );
}

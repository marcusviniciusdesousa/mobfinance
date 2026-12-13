import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOnDataChangedWhenFocused } from '@/services/dataRefresh';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeInDown, SlideInDown } from 'react-native-reanimated';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CalculatorAmountField,
  CalculatorScrollView,
} from '@/components/common/CustomCalculatorKeyboard';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CreditCard as CreditCardIcon,
  Plus,
  RotateCcw,
  Wallet,
} from 'lucide-react-native';
import { BankBadge } from '@/components/accounts/BankBadge';
import { CreateAccountModal } from '@/components/accounts/CreateAccountModal';
import { BRAZILIAN_BANKS, getBankPreset } from '@/constants/banks';
import {
  adjustAccountBalance,
  clearAccountRecords,
  deleteAccount,
  getAccountTransactionCounts,
  getAllAccountsByUser,
  getCreditCardHomeSummaryByUser,
  getTransactionsByMonth,
  toggleArchiveAccount,
  updateAccount,
  type CreditCardHomeSummaryItem,
} from '@/services/supabaseRepository';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { Account, AccountType, Transaction } from '@/types/database';
import {
  numberToCurrencyMaskBRL,
  parseCurrencyMaskBRL,
} from '@/utils/currencyMask';

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Conta corrente',
  savings: 'Poupança',
  wallet: 'Carteira',
  investment: 'Investimento',
  other: 'Outra',
};

const ACCOUNT_TYPE_OPTIONS: { label: string; value: AccountType }[] = [
  { label: 'Corrente', value: 'checking' },
  { label: 'Poupança', value: 'savings' },
  { label: 'Carteira', value: 'wallet' },
  { label: 'Investimento', value: 'investment' },
  { label: 'Outra', value: 'other' },
];

const ACCOUNT_COLORS = [
  '#5E35B1',
  '#7E57C2',
  '#3949AB',
  '#1E88E5',
  '#00897B',
  '#26A69A',
  '#43A047',
  '#7CB342',
  '#F9A825',
  '#EF6C00',
  '#E53935',
  '#8D6E63',
];

// Lista de bancos derivada do catálogo `@/constants/banks` (assume Record<código, preset com `name`>).
const BANK_OPTIONS: { code: string; name: string }[] = Object.entries(BRAZILIAN_BANKS).map(
  ([code, preset]) => ({ code, name: (preset as { name: string }).name })
);

function formatCurrencyBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function getLocalMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

type LoadMode = 'initial' | 'silent' | 'refresh';

export default function AccountsScreen() {
  const router = useRouter();
  const routeParams = useLocalSearchParams<{ accountId?: string | string[] }>();
  const requestedAccountId = Array.isArray(routeParams.accountId)
    ? routeParams.accountId[0]
    : routeParams.accountId;
  const { user } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [monthTransactions, setMonthTransactions] = useState<Transaction[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createVisible, setCreateVisible] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [dismissedRouteAccountId, setDismissedRouteAccountId] = useState('');
  const hasLoadedRef = useRef(false);

  const loadAccounts = useCallback(
    async (mode: LoadMode = 'initial') => {
      if (!userId) {
        setAccounts([]);
        setMonthTransactions([]);
        setIsLoading(false);
        setRefreshing(false);
        return;
      }

      setLoadError(null);
      if (mode === 'initial') setIsLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      try {
        const [allAccounts, transactions] = await Promise.all([
          getAllAccountsByUser(userId),
          getTransactionsByMonth(userId, getLocalMonthKey()),
        ]);
        setAccounts(allAccounts);
        setMonthTransactions(transactions);
        hasLoadedRef.current = true;
      } catch (error) {
        setAccounts([]);
        setMonthTransactions([]);
        setLoadError('Não foi possível carregar as contas. Tente novamente.');
        Alert.alert(
          'Erro ao carregar contas',
          error instanceof Error ? error.message : 'Tente novamente.'
        );
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [userId]
  );

  useFocusEffect(
    useCallback(() => {
      void loadAccounts(hasLoadedRef.current ? 'silent' : 'initial');
    }, [loadAccounts])
  );

  useOnDataChangedWhenFocused(() => {
    void loadAccounts('silent');
  });

  const activeAccounts = useMemo(
    () => accounts.filter((account) => !account.is_archived),
    [accounts]
  );
  const archivedAccounts = useMemo(
    () => accounts.filter((account) => account.is_archived),
    [accounts]
  );
  const consolidatedBalance = useMemo(
    () =>
      activeAccounts
        .filter((account) => account.include_in_total)
        .reduce((total, account) => total + account.current_balance, 0),
    [activeAccounts]
  );
  const forecastedBalance = useMemo(() => {
    const includedAccountIds = new Set(
      activeAccounts.filter((account) => account.include_in_total).map((account) => account.id)
    );
    const pendingImpact = monthTransactions.reduce((total, transaction) => {
      if (transaction.is_paid) return total;
      const amount = Math.abs(transaction.amount);

      if (transaction.type === 'income') {
        return includedAccountIds.has(transaction.account_id) ? total + amount : total;
      }
      if (transaction.type === 'expense') {
        return includedAccountIds.has(transaction.account_id) ? total - amount : total;
      }
      if (transaction.type === 'transfer') {
        const fromIncluded = includedAccountIds.has(transaction.account_id);
        const toIncluded =
          transaction.destination_account_id !== null &&
          includedAccountIds.has(transaction.destination_account_id);
        return total - (fromIncluded ? amount : 0) + (toIncluded ? amount : 0);
      }
      return total;
    }, 0);

    return consolidatedBalance + pendingImpact;
  }, [activeAccounts, consolidatedBalance, monthTransactions]);

  // A conta selecionada é sempre resolvida a partir da lista atual (evita snapshot defasado).
  const selectedAccount = selectedAccountId
    ? accounts.find((account) => account.id === selectedAccountId) ?? null
    : null;
  const routeAccount =
    requestedAccountId && requestedAccountId !== dismissedRouteAccountId
      ? accounts.find((account) => account.id === requestedAccountId) ?? null
      : null;
  const accountToShow = selectedAccount ?? routeAccount;

  const closeAccountDetails = useCallback(() => {
    if (routeAccount && accountToShow?.id === routeAccount.id) {
      setDismissedRouteAccountId(routeAccount.id);
    }
    setSelectedAccountId(null);
  }, [accountToShow?.id, routeAccount]);

  const handleSelectAccount = useCallback((account: Account) => {
    setSelectedAccountId(account.id);
  }, []);

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark" edges={[]}>
      <View
        className="flex-row items-center justify-between bg-primary px-4 pb-5"
        style={{ paddingTop: Math.max(insets.top, 20) + 10 }}
      >
        <Pressable
          onPress={() => router.back()}
          accessibilityLabel="Voltar"
          className="h-10 w-10 items-center justify-center rounded-full bg-white/15"
        >
          <ArrowLeft size={20} color="#FFFFFF" />
        </Pressable>
        <Text className="text-xl font-extrabold text-white">Contas</Text>
        <Pressable
          onPress={() => setCreateVisible(true)}
          accessibilityLabel="Adicionar conta"
          className="h-10 w-10 items-center justify-center rounded-full bg-white/15"
        >
          <Plus size={22} color="#FFFFFF" />
        </Pressable>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 20, paddingBottom: 112 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadAccounts('refresh')}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <View className="mb-5 flex-row gap-3">
          <Animated.View
            entering={FadeInDown.duration(220)}
            className="flex-1 rounded-3xl bg-primary p-4"
          >
            <View className="flex-row items-center gap-2">
              <Wallet size={16} color="#FFFFFF" />
              <Text className="text-xs font-semibold uppercase tracking-wide text-white/80">
                Saldo atual
              </Text>
            </View>
            <Text className="mt-3 text-xl font-extrabold text-white" numberOfLines={1}>
              {formatCurrencyBRL(consolidatedBalance)}
            </Text>
            <Text className="mt-1 text-[10px] text-white/70">Saldo consolidado</Text>
          </Animated.View>
          <Animated.View
            entering={FadeInDown.delay(60).duration(220)}
            className="flex-1 rounded-3xl bg-card-light p-4 dark:bg-card-dark"
          >
            <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Saldo previsto
            </Text>
            <Text
              className={`mt-3 text-xl font-extrabold ${
                forecastedBalance < 0 ? 'text-expense' : 'text-slate-900 dark:text-slate-100'
              }`}
              numberOfLines={1}
            >
              {formatCurrencyBRL(forecastedBalance)}
            </Text>
            <Text className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
              Com pendências do mês
            </Text>
          </Animated.View>
        </View>

        {isLoading ? (
          <View className="items-center py-12">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : loadError ? (
          <View className="items-center rounded-3xl bg-card-light px-5 py-8 dark:bg-card-dark">
            <Text className="text-center text-sm font-medium text-expense">{loadError}</Text>
            <Pressable
              onPress={() => void loadAccounts('initial')}
              className="mt-4 rounded-full bg-primary/10 px-4 py-2"
            >
              <Text className="text-sm font-bold text-primary dark:text-primary-light">
                Tentar novamente
              </Text>
            </Pressable>
          </View>
        ) : activeAccounts.length === 0 ? (
          <Pressable
            onPress={() => setCreateVisible(true)}
            className="mb-5 items-center rounded-3xl border border-dashed border-slate-300 bg-card-light px-6 py-9 dark:border-slate-700 dark:bg-card-dark"
          >
            <View className="mb-3 h-12 w-12 items-center justify-center rounded-full bg-primary/10">
              <Plus size={22} color={colors.primary} />
            </View>
            <Text className="text-center text-base font-bold text-slate-900 dark:text-slate-100">
              Adicione sua primeira conta
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
              Cadastre um banco, carteira ou conta de investimento.
            </Text>
          </Pressable>
        ) : (
          <AccountList accounts={activeAccounts} onSelect={handleSelectAccount} />
        )}

        {archivedAccounts.length > 0 ? (
          <View className="mt-2">
            <Pressable
              onPress={() => setArchivedExpanded((expanded) => !expanded)}
              className="mb-3 flex-row items-center justify-between rounded-2xl bg-card-light px-4 py-4 dark:bg-card-dark"
            >
              <View>
                <Text className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  Contas Arquivadas
                </Text>
                <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {archivedAccounts.length} conta{archivedAccounts.length === 1 ? '' : 's'}
                </Text>
              </View>
              {archivedExpanded ? (
                <ChevronUp size={18} color={colors.textMuted} />
              ) : (
                <ChevronDown size={18} color={colors.textMuted} />
              )}
            </Pressable>
            {archivedExpanded ? (
              <AccountList accounts={archivedAccounts} onSelect={handleSelectAccount} />
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      {userId ? (
        <>
          <CreateAccountModal
            visible={createVisible}
            userId={userId}
            onClose={() => setCreateVisible(false)}
            onCreated={() => loadAccounts('silent')}
          />
          {accountToShow ? (
            <AccountDetailsModal
              account={accountToShow}
              userId={userId}
              onClose={closeAccountDetails}
              onUpdated={() => loadAccounts('silent')}
            />
          ) : null}
        </>
      ) : null}
    </SafeAreaView>
  );
}

function AccountList({
  accounts,
  onSelect,
}: {
  accounts: Account[];
  onSelect: (account: Account) => void;
}) {
  return (
    <View className="mb-4 overflow-hidden rounded-3xl bg-card-light dark:bg-card-dark">
      {accounts.map((account, index) => (
        <Animated.View
          key={account.id}
          entering={FadeInDown.delay(Math.min(index, 8) * 40).duration(220)}
          className={`flex-row items-center px-4 py-4 ${
            index < accounts.length - 1 ? 'border-b border-slate-100 dark:border-slate-700' : ''
          }`}
        >
          <Pressable
            onPress={() => onSelect(account)}
            className="flex-1 flex-row items-center active:opacity-70"
            accessibilityLabel={`Detalhes da conta ${account.name}`}
          >
            <BankBadge
              bankPreset={account.bank_code}
              fallbackColor={account.color}
              colorOverride={account.color}
              size="md"
            />
            <View className="ml-3 flex-1 pr-2">
              <Text
                className="text-base font-bold text-slate-900 dark:text-slate-100"
                numberOfLines={1}
              >
                {account.name}
              </Text>
              <View className="mt-1 flex-row flex-wrap items-center gap-1.5">
                <Text className="text-xs text-slate-500 dark:text-slate-400">
                  {ACCOUNT_TYPE_LABELS[account.type]}
                </Text>
                {!account.include_in_total ? (
                  <View className="rounded-full bg-slate-100 px-2 py-0.5 dark:bg-slate-700">
                    <Text className="text-[10px] font-medium text-slate-500 dark:text-slate-300">
                      Fora do saldo total
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
            <Text
              className={`text-base font-bold ${
                account.current_balance < 0 ? 'text-expense' : 'text-slate-900 dark:text-slate-100'
              }`}
              numberOfLines={1}
            >
              {formatCurrencyBRL(account.current_balance)}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => onSelect(account)}
            accessibilityLabel={`Ações da conta ${account.name}`}
            hitSlop={8}
            className="ml-2 h-10 w-8 items-center justify-center rounded-full active:bg-primary/10"
          >
            <Text className="text-2xl leading-7 text-slate-500 dark:text-slate-400">⋮</Text>
          </Pressable>
        </Animated.View>
      ))}
    </View>
  );
}

function AccountDetailsModal({
  account,
  userId,
  onClose,
  onUpdated,
}: {
  account: Account;
  userId: string;
  onClose: () => void;
  onUpdated: () => void | Promise<void>;
}) {
  const { colors } = useAppTheme();
  const router = useRouter();
  const [currentAccount, setCurrentAccount] = useState(account);
  const [countsResult, setCountsResult] = useState<{
    total: number | null;
    error: string | null;
  }>({ total: null, error: null });
  const [isBusy, setIsBusy] = useState(false);
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [newBalance, setNewBalance] = useState(numberToCurrencyMaskBRL(account.current_balance));

  // Mantém o modal sincronizado quando a conta é recarregada pela tela.
  useEffect(() => {
    setCurrentAccount(account);
  }, [account]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const counts = await getAccountTransactionCounts(userId);
        if (active) setCountsResult({ total: counts[account.id] ?? 0, error: null });
      } catch {
        if (active) {
          setCountsResult({
            total: null,
            error: 'Não foi possível carregar a contagem de movimentações.',
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [account.id, account.updated_at, userId]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });

    return () => subscription.remove();
  }, [onClose]);

  function toggleAdjusting() {
    if (!isAdjusting) {
      setNewBalance(numberToCurrencyMaskBRL(currentAccount.current_balance));
    }
    setIsAdjusting((current) => !current);
  }

  async function handleAdjustBalance() {
    if (isBusy) return;
    const balance = parseCurrencyMaskBRL(newBalance);
    if (!Number.isFinite(balance)) {
      Alert.alert('Saldo inválido', 'Informe o saldo atual da conta em reais.');
      return;
    }
    setIsBusy(true);
    try {
      await adjustAccountBalance({
        accountId: currentAccount.id,
        userId,
        newBalance: balance,
      });
      setCurrentAccount((previous) => ({
        ...previous,
        current_balance: balance,
      }));
      setNewBalance(numberToCurrencyMaskBRL(balance));
      setIsAdjusting(false);
      await onUpdated();
    } catch (error) {
      Alert.alert(
        'Não foi possível reajustar o saldo',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
    } finally {
      setIsBusy(false);
    }
  }

  function confirmClearRecords() {
    Alert.alert(
      'Limpar registros da conta?',
      'Todas as movimentações desta conta serão removidas e o saldo voltará ao valor inicial. Deseja continuar?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Limpar registros',
          style: 'destructive',
          onPress: async () => {
            setIsBusy(true);
            try {
              const removed = countsResult.total ?? 0;
              await clearAccountRecords(currentAccount.id, userId);
              setCurrentAccount((current) => ({
                ...current,
                current_balance: current.initial_balance,
              }));
              setCountsResult({ total: 0, error: null });
              await onUpdated();
              Alert.alert('Registros limpos', `${removed} movimentação(ões) removida(s).`);
            } catch (error) {
              Alert.alert(
                'Não foi possível limpar os registros',
                error instanceof Error ? error.message : 'Tente novamente.'
              );
            } finally {
              setIsBusy(false);
            }
          },
        },
      ]
    );
  }

  function confirmDelete() {
    Alert.alert(
      'Excluir conta?',
      'A conta, todos os seus lançamentos, transferências e vínculos serão removidos permanentemente em efeito cascata.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir conta',
          style: 'destructive',
          onPress: async () => {
            setIsBusy(true);
            try {
              await deleteAccount(currentAccount.id, userId);
              await onUpdated();
              onClose();
            } catch (error) {
              Alert.alert(
                'Não foi possível excluir a conta',
                error instanceof Error ? error.message : 'Tente novamente.'
              );
              setIsBusy(false);
            }
          },
        },
      ]
    );
  }

  function openCard(cardId: string) {
    onClose();
    router.push(`/(app)/cards?cardId=${encodeURIComponent(cardId)}&openInvoices=1`);
  }

  const institutionName = currentAccount.bank_code
    ? getBankPreset(currentAccount.bank_code).name
    : 'Conta manual';

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50 }]}
    >
      <Pressable
        onPress={onClose}
        accessibilityLabel="Fechar detalhes da conta"
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0, 0, 0, 0.6)' }]}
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
            <CalculatorScrollView
              className="flex-1"
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 24 }}
            >
              <View className="mb-5 flex-row items-center gap-3">
                <BankBadge
                  bankPreset={currentAccount.bank_code}
                  fallbackColor={currentAccount.color}
                  colorOverride={currentAccount.color}
                  size="md"
                />
                <View className="flex-1">
                  <Text className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Detalhes da Conta
                  </Text>
                  <Text className="text-xs text-slate-500 dark:text-slate-400" numberOfLines={1}>
                    {currentAccount.name}
                  </Text>
                </View>
                <Pressable
                  onPress={onClose}
                  accessibilityLabel="Fechar detalhes"
                  className="h-9 w-9 items-center justify-center rounded-full bg-card-light dark:bg-card-dark"
                >
                  <Text className="text-lg text-slate-500 dark:text-slate-300">×</Text>
                </Pressable>
              </View>

              <View className="mb-4 items-center rounded-3xl bg-primary px-5 py-6">
                <Text className="text-xs font-semibold uppercase tracking-wide text-white/75">
                  Saldo atual
                </Text>
                <Text className="mt-2 text-3xl font-extrabold text-white">
                  {formatCurrencyBRL(currentAccount.current_balance)}
                </Text>
              </View>

              <Pressable
                onPress={toggleAdjusting}
                className="mb-4 items-center rounded-2xl bg-primary py-4 active:opacity-80"
              >
                <Text className="text-sm font-extrabold tracking-wide text-white">
                  {isAdjusting ? 'CANCELAR REAJUSTE' : 'REAJUSTAR SALDO'}
                </Text>
              </Pressable>

              {isAdjusting ? (
                <View className="mb-5 rounded-2xl bg-card-light p-4 dark:bg-card-dark">
                  <CalculatorAmountField
                    label="Novo saldo real"
                    value={parseCurrencyMaskBRL(newBalance)}
                    onChangeValue={(value) => setNewBalance(numberToCurrencyMaskBRL(value))}
                    className="rounded-xl border border-slate-200 bg-background-light px-4 py-3 dark:border-slate-700 dark:bg-background-dark"
                    valueClassName="text-lg font-bold text-slate-900 dark:text-slate-100"
                  />
                  <Pressable
                    onPress={() => void handleAdjustBalance()}
                    disabled={isBusy}
                    className="mt-3 items-center rounded-xl bg-primary/10 py-3"
                  >
                    <Text className="text-sm font-bold text-primary dark:text-primary-light">
                      Confirmar reajuste
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              <View className="mb-4 rounded-2xl bg-card-light px-4 dark:bg-card-dark">
                <DetailRow label="Instituição bancária" value={institutionName} />
                <DetailRow label="Tipo da conta" value={ACCOUNT_TYPE_LABELS[currentAccount.type]} />
                <DetailRow
                  label="Saldo inicial"
                  value={formatCurrencyBRL(currentAccount.initial_balance)}
                />
              </View>

              <View className="mb-4 rounded-2xl bg-card-light p-4 dark:bg-card-dark">
                <Text className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
                  Movimentações
                </Text>
                {countsResult.error ? (
                  <Text className="text-xs text-expense">{countsResult.error}</Text>
                ) : (
                  <View className="flex-row justify-between">
                    <CountItem label="Total de lançamentos" count={countsResult.total ?? 0} />
                  </View>
                )}
              </View>

              <LinkedCardsSection accountId={currentAccount.id} userId={userId} onOpenCard={openCard} />

              <AccountActionsSection
                key={`${account.id}-${account.updated_at}`}
                account={currentAccount}
                userId={userId}
                onClose={onClose}
                onUpdated={onUpdated}
              />
              <Pressable
                onPress={confirmClearRecords}
                disabled={isBusy}
                className="mb-3 flex-row items-center justify-center gap-2 rounded-2xl border border-slate-300 py-3.5 dark:border-slate-700"
              >
                <RotateCcw size={17} color={colors.primary} />
                <Text className="text-sm font-bold text-primary dark:text-primary-light">
                  Limpar registros da conta
                </Text>
              </Pressable>
              <Pressable
                onPress={confirmDelete}
                disabled={isBusy}
                className="mb-3 items-center rounded-2xl border border-expense/40 py-3.5"
              >
                <Text className="text-sm font-bold text-expense">Excluir conta</Text>
              </Pressable>
            </CalculatorScrollView>
          </SafeAreaView>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

function LinkedCardsSection({
  accountId,
  userId,
  onOpenCard,
}: {
  accountId: string;
  userId: string;
  onOpenCard: (cardId: string) => void;
}) {
  const { colors } = useAppTheme();
  const [result, setResult] = useState<{
    items: CreditCardHomeSummaryItem[];
    error: string | null;
    loading: boolean;
  }>({ items: [], error: null, loading: true });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // Uma única consulta agregada (2 queries) em vez de N chamadas por cartão.
        const summary = await getCreditCardHomeSummaryByUser(userId);
        if (active) {
          setResult({
            items: summary.filter((item) => item.card.account_id === accountId),
            error: null,
            loading: false,
          });
        }
      } catch (error) {
        if (active) {
          setResult({
            items: [],
            error:
              error instanceof Error
                ? error.message
                : 'Não foi possível carregar os cartões vinculados.',
            loading: false,
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [accountId, userId]);

  return (
    <View className="mb-4 rounded-2xl bg-card-light p-4 dark:bg-card-dark">
      <View className="mb-3 flex-row items-center gap-2">
        <CreditCardIcon size={18} color={colors.primary} />
        <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
          Cartões vinculados a esta conta
        </Text>
      </View>
      {result.loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : result.error ? (
        <Text className="text-xs text-expense">{result.error}</Text>
      ) : result.items.length === 0 ? (
        <Text className="text-xs text-slate-500 dark:text-slate-400">
          Nenhum cartão de crédito está vinculado a esta conta.
        </Text>
      ) : (
        <View className="gap-3">
          {result.items.map(({ card, usedLimit, availableLimit }, index) => (
            <Animated.View key={card.id} entering={FadeInDown.delay(index * 50).duration(220)}>
              <Pressable
                onPress={() => onOpenCard(card.id)}
                accessibilityRole="button"
                accessibilityLabel={`Abrir cartão ${card.name}`}
                className="flex-row items-center rounded-2xl border px-3 py-3 active:opacity-70"
                style={{ borderColor: colors.border }}
              >
                <View
                  className="h-10 w-10 items-center justify-center rounded-full"
                  style={{ backgroundColor: card.color }}
                >
                  <CreditCardIcon size={19} color="#FFFFFF" />
                </View>
                <View className="ml-3 flex-1">
                  <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {card.name}
                  </Text>
                  <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Faturas pendentes: {formatCurrencyBRL(usedLimit)}
                  </Text>
                  <Text className="text-xs font-semibold" style={{ color: colors.primary }}>
                    Limite disponível: {formatCurrencyBRL(availableLimit)}
                  </Text>
                </View>
                <ChevronRight size={17} color={colors.textMuted} />
              </Pressable>
            </Animated.View>
          ))}
        </View>
      )}
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between border-b border-slate-100 py-3.5 last:border-0 dark:border-slate-700">
      <Text className="text-xs text-slate-500 dark:text-slate-400">{label}</Text>
      <Text className="ml-4 flex-1 text-right text-xs font-semibold text-slate-900 dark:text-slate-100">
        {value}
      </Text>
    </View>
  );
}

function CountItem({ label, count }: { label: string; count: number }) {
  return (
    <View className="items-center">
      <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">{count}</Text>
      <Text className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{label}</Text>
    </View>
  );
}

function AccountActionsSection({
  account,
  userId,
  onClose,
  onUpdated,
}: {
  account: Account;
  userId: string;
  onClose: () => void;
  onUpdated: () => void | Promise<void>;
}) {
  const { colors } = useAppTheme();
  const [name, setName] = useState(account.name);
  const [type, setType] = useState<AccountType>(account.type);
  const [color, setColor] = useState(account.color);
  const [bankCode, setBankCode] = useState<string | null>(account.bank_code);
  const [includeInTotal, setIncludeInTotal] = useState(account.include_in_total);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSave() {
    if (isSaving) return;
    if (!name.trim()) {
      Alert.alert('Nome obrigatório', 'Informe o nome da conta.');
      return;
    }

    // Se o banco mudou, a instituição acompanha o nome do preset; senão mantém o valor atual.
    const bankChanged = bankCode !== account.bank_code;
    const institution = bankChanged
      ? bankCode
        ? getBankPreset(bankCode).name
        : null
      : account.institution;

    setIsSaving(true);
    try {
      await updateAccount({
        id: account.id,
        userId,
        name: name.trim(),
        type,
        institution,
        bankCode,
        icon: account.icon,
        color,
        includeInTotal,
      });
      await onUpdated();
      onClose();
    } catch (error) {
      Alert.alert(
        'Não foi possível salvar',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
    } finally {
      setIsSaving(false);
    }
  }

  function confirmArchiveToggle() {
    const archive = !account.is_archived;
    Alert.alert(
      archive ? 'Arquivar conta?' : 'Desarquivar conta?',
      archive
        ? 'A conta ficará fora da lista principal. Seus lançamentos serão mantidos.'
        : 'A conta voltará para a lista de contas ativas.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: archive ? 'Arquivar' : 'Desarquivar',
          onPress: async () => {
            try {
              await toggleArchiveAccount(account.id, userId, archive);
              await onUpdated();
              onClose();
            } catch (error) {
              Alert.alert(
                'Não foi possível atualizar a conta',
                error instanceof Error ? error.message : 'Tente novamente.'
              );
            }
          },
        },
      ]
    );
  }

  return (
    <View className="mb-4 rounded-2xl bg-card-light p-4 dark:bg-card-dark">
      <Text className="mb-4 text-base font-bold text-slate-900 dark:text-slate-100">
        Editar conta
      </Text>
      <Text className="mb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
        Nome da conta
      </Text>
      <TextInput
        value={name}
        onChangeText={setName}
        accessibilityLabel="Nome da conta"
        className="mb-4 h-12 rounded-2xl border border-slate-200 bg-card-light px-4 text-sm text-slate-900 dark:border-slate-700 dark:bg-card-dark dark:text-slate-100"
      />

      <Text className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
        Instituição bancária
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 8, paddingBottom: 4 }}
        className="mb-4"
      >
        <Pressable
          onPress={() => setBankCode(null)}
          accessibilityRole="button"
          accessibilityState={{ selected: bankCode === null }}
          className={`h-11 flex-row items-center rounded-full border px-3.5 ${
            bankCode === null
              ? 'border-primary bg-primary/10'
              : 'border-slate-200 dark:border-slate-700'
          }`}
        >
          <Text
            className={`text-xs font-semibold ${
              bankCode === null ? 'text-primary' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Conta manual
          </Text>
        </Pressable>
        {BANK_OPTIONS.map((bank) => {
          const selected = bankCode === bank.code;
          return (
            <Pressable
              key={bank.code}
              onPress={() => setBankCode(bank.code)}
              accessibilityRole="button"
              accessibilityLabel={`Selecionar banco ${bank.name}`}
              accessibilityState={{ selected }}
              className={`h-11 flex-row items-center gap-2 rounded-full border pl-1.5 pr-3.5 ${
                selected ? 'border-primary bg-primary/10' : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <BankBadge bankPreset={bank.code} fallbackColor={color} size="sm" shape="circle" />
              <Text
                className={`text-xs font-semibold ${
                  selected ? 'text-primary' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {bank.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Text className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
        Tipo da conta
      </Text>
      <View className="mb-4 flex-row flex-wrap gap-2">
        {ACCOUNT_TYPE_OPTIONS.map((option) => {
          const selected = type === option.value;
          return (
            <Pressable
              key={option.value}
              onPress={() => setType(option.value)}
              className={`rounded-full px-3.5 py-2 ${
                selected ? 'bg-primary' : 'bg-card-light dark:bg-card-dark'
              }`}
            >
              <Text
                className={`text-xs font-semibold ${
                  selected ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
        Cor da conta
      </Text>
      <View className="mb-4 flex-row flex-wrap gap-3">
        {ACCOUNT_COLORS.map((item) => (
          <Pressable
            key={item}
            onPress={() => setColor(item)}
            accessibilityLabel={`Selecionar cor ${item}`}
            className={`h-9 w-9 items-center justify-center rounded-full ${
              color === item ? 'border-2 border-slate-900 dark:border-white' : ''
            }`}
            style={{ backgroundColor: item }}
          >
            {color === item ? <View className="h-2 w-2 rounded-full bg-white" /> : null}
          </Pressable>
        ))}
      </View>

      <View className="mb-5 flex-row items-center justify-between rounded-2xl bg-card-light px-4 py-3 dark:bg-card-dark">
        <View className="flex-1 pr-3">
          <Text className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Incluir no saldo total
          </Text>
          <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Esta conta participa do saldo consolidado
          </Text>
        </View>
        <Switch
          value={includeInTotal}
          onValueChange={setIncludeInTotal}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor="#FFFFFF"
          accessibilityLabel="Incluir conta no saldo total"
        />
      </View>

      <Pressable
        onPress={() => void handleSave()}
        disabled={isSaving}
        className="mb-5 items-center rounded-2xl bg-primary py-3.5 active:opacity-80"
      >
        <Text className="text-sm font-bold text-white">
          {isSaving ? 'Salvando...' : 'Salvar alterações'}
        </Text>
      </Pressable>

      <Pressable
        onPress={confirmArchiveToggle}
        className="mt-1 items-center rounded-2xl border border-slate-200 py-3.5 active:opacity-70 dark:border-slate-700"
      >
        <Text className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          {account.is_archived ? 'Desarquivar conta' : 'Arquivar conta'}
        </Text>
      </Pressable>
    </View>
  );
}

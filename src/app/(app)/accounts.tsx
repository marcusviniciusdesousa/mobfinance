import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOnDataChangedWhenFocused } from '@/services/dataRefresh';
import {
  ActivityIndicator,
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
import { useConfirm, useToast } from '@/components/common/FeedbackProvider';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CreditCard as CreditCardIcon,
  Plus,
  RotateCcw,
  Star,
  Wallet,
} from 'lucide-react-native';
import { BankBadge } from '@/components/accounts/BankBadge';
import { CreateAccountModal } from '@/components/accounts/CreateAccountModal';
import { BRAZILIAN_BANKS, getBankPreset } from '@/constants/banks';
import { ENTITY_COLOR_PALETTE } from '@/constants/categoryIcons';
import {
  adjustAccountBalance,
  clearAccountRecords,
  deleteAccount,
  getAccountTransactionCounts,
  getAllAccountsByUser,
  getCreditCardHomeSummaryByUser,
  getDefaultPaymentPreferences,
  getTransactionsByMonth,
  setDefaultAccountId,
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
  const { showToast } = useToast();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [defaultAccountId, setDefaultAccountIdState] = useState<string | null>(null);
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
        setDefaultAccountIdState(null);
        setMonthTransactions([]);
        setIsLoading(false);
        setRefreshing(false);
        return;
      }

      setLoadError(null);
      if (mode === 'initial') setIsLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      try {
        const [allAccounts, transactions, prefs] = await Promise.all([
          getAllAccountsByUser(userId),
          getTransactionsByMonth(userId, getLocalMonthKey()),
          getDefaultPaymentPreferences(userId),
        ]);
        setAccounts(allAccounts);
        setMonthTransactions(transactions);
        setDefaultAccountIdState(prefs.defaultAccountId);
        hasLoadedRef.current = true;
      } catch (error) {
        setAccounts([]);
        setMonthTransactions([]);
        setLoadError('Não foi possível carregar as contas. Tente novamente.');
        showToast({
          type: 'error',
          title: 'Erro ao carregar contas',
          message: error instanceof Error ? error.message : 'Tente novamente.',
        });
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [showToast, userId]
  );

  useFocusEffect(
    useCallback(() => {
      void loadAccounts(hasLoadedRef.current ? 'silent' : 'initial');
    }, [loadAccounts])
  );

  useOnDataChangedWhenFocused(() => {
    void loadAccounts('silent');
  });

  const handleToggleDefaultAccount = useCallback(
    async (accountId: string, makeDefault: boolean) => {
      if (!userId) return;
      const nextId = makeDefault ? accountId : null;
      const updated = await setDefaultAccountId(userId, nextId);
      setDefaultAccountIdState(updated.defaultAccountId);
    },
    [userId]
  );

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
      <View
        className="flex-row items-center justify-between px-5 pb-4"
        style={{
          paddingTop: Math.max(insets.top, 20) + 10,
          backgroundColor: colors.background,
        }}
      >
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          className="h-12 w-12 items-center justify-center rounded-full active:opacity-70"
          style={cardSurfaceStyle}
        >
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <Text className="text-2xl font-extrabold" style={{ color: colors.text }}>
          Contas
        </Text>
        <Pressable
          onPress={() => setCreateVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Adicionar conta"
          className="h-12 w-12 items-center justify-center rounded-full active:opacity-80"
          style={{ backgroundColor: colors.primary }}
        >
          <Plus size={24} color="#FFFFFF" />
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
            className="flex-1 rounded-3xl p-4"
            style={cardSurfaceStyle}
          >
            <View className="flex-row items-center gap-2">
              <View
                className="h-8 w-8 items-center justify-center rounded-full"
                style={{ backgroundColor: colors.primarySoft }}
              >
                <Wallet size={17} color={colors.primary} />
              </View>
              <Text
                className="text-xs font-bold uppercase tracking-wide"
                style={{ color: colors.textMuted }}
              >
                Saldo atual
              </Text>
            </View>
            <Text
              className={`mt-3 text-2xl font-extrabold ${
                consolidatedBalance < 0 ? 'text-expense' : ''
              }`}
              style={consolidatedBalance >= 0 ? { color: colors.text } : undefined}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrencyBRL(consolidatedBalance)}
            </Text>
            <Text className="mt-1 text-xs" style={{ color: colors.textMuted }}>
              Saldo consolidado
            </Text>
          </Animated.View>
          <Animated.View
            entering={FadeInDown.delay(60).duration(220)}
            className="flex-1 rounded-3xl p-4"
            style={cardSurfaceStyle}
          >
            <View className="flex-row items-center gap-2">
              <View
                className="h-8 w-8 items-center justify-center rounded-full"
                style={{ backgroundColor: `${colors.income}18` }}
              >
                <Wallet size={17} color={colors.income} />
              </View>
              <Text
                className="text-xs font-bold uppercase tracking-wide"
                style={{ color: colors.textMuted }}
              >
                Saldo previsto
              </Text>
            </View>
            <Text
              className={`mt-3 text-2xl font-extrabold ${
                forecastedBalance < 0 ? 'text-expense' : ''
              }`}
              style={forecastedBalance >= 0 ? { color: colors.text } : undefined}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrencyBRL(forecastedBalance)}
            </Text>
            <Text className="mt-1 text-xs" style={{ color: colors.textMuted }}>
              Com pendências do mês
            </Text>
          </Animated.View>
        </View>

        {isLoading ? (
          <View className="items-center py-12">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : loadError ? (
          <View className="items-center rounded-3xl px-5 py-8" style={cardSurfaceStyle}>
            <Text className="text-center text-base font-medium text-expense">{loadError}</Text>
            <Pressable
              onPress={() => void loadAccounts('initial')}
              className="mt-4 min-h-[44px] items-center justify-center rounded-full px-5 py-2.5"
              style={{ backgroundColor: colors.primarySoft }}
            >
              <Text className="text-sm font-bold text-primary dark:text-primary-light">
                Tentar novamente
              </Text>
            </Pressable>
          </View>
        ) : activeAccounts.length === 0 ? (
          <Pressable
            onPress={() => setCreateVisible(true)}
            className="mb-5 items-center rounded-3xl border border-dashed px-6 py-10 active:opacity-80"
            style={{ borderColor: colors.border, backgroundColor: colors.card }}
          >
            <View
              className="mb-3 h-14 w-14 items-center justify-center rounded-full"
              style={{ backgroundColor: colors.primarySoft }}
            >
              <Plus size={26} color={colors.primary} />
            </View>
            <Text className="text-center text-lg font-bold" style={{ color: colors.text }}>
              Adicione sua primeira conta
            </Text>
            <Text className="mt-1.5 text-center text-sm" style={{ color: colors.textMuted }}>
              Cadastre um banco, carteira ou conta de investimento.
            </Text>
          </Pressable>
        ) : (
          <AccountList
            accounts={activeAccounts}
            defaultAccountId={defaultAccountId}
            onSelect={handleSelectAccount}
          />
        )}

        {archivedAccounts.length > 0 ? (
          <View className="mt-2">
            <Pressable
              onPress={() => setArchivedExpanded((expanded) => !expanded)}
              className="mb-3 min-h-[60px] flex-row items-center justify-between rounded-2xl px-4 py-4"
              style={cardSurfaceStyle}
            >
              <View>
                <Text className="text-base font-bold" style={{ color: colors.text }}>
                  Contas Arquivadas
                </Text>
                <Text className="mt-0.5 text-sm" style={{ color: colors.textMuted }}>
                  {archivedAccounts.length} conta{archivedAccounts.length === 1 ? '' : 's'}
                </Text>
              </View>
              {archivedExpanded ? (
                <ChevronUp size={20} color={colors.textMuted} />
              ) : (
                <ChevronDown size={20} color={colors.textMuted} />
              )}
            </Pressable>
            {archivedExpanded ? (
              <AccountList
                accounts={archivedAccounts}
                defaultAccountId={null}
                onSelect={handleSelectAccount}
              />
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
              isDefault={!accountToShow.is_archived && accountToShow.id === defaultAccountId}
              onToggleDefault={(makeDefault) =>
                handleToggleDefaultAccount(accountToShow.id, makeDefault)
              }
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
  defaultAccountId,
  onSelect,
}: {
  accounts: Account[];
  defaultAccountId: string | null;
  onSelect: (account: Account) => void;
}) {
  const { colors } = useAppTheme();

  return (
    <View
      className="mb-4 overflow-hidden rounded-3xl"
      style={{
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      {accounts.map((account, index) => {
        const isDefault = !account.is_archived && account.id === defaultAccountId;
        return (
          <Animated.View
            key={account.id}
            entering={FadeInDown.delay(Math.min(index, 8) * 40).duration(220)}
            className="min-h-[76px] flex-row items-center px-4 py-4"
            style={
              index < accounts.length - 1
                ? { borderBottomWidth: 1, borderBottomColor: colors.border }
                : undefined
            }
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
              <View className="ml-3.5 flex-1 pr-2">
                <Text
                  className="text-base font-bold"
                  style={{ color: colors.text }}
                  numberOfLines={1}
                >
                  {account.name}
                </Text>
                <View className="mt-1 flex-row flex-wrap items-center gap-1.5">
                  <Text className="text-sm" style={{ color: colors.textMuted }}>
                    {ACCOUNT_TYPE_LABELS[account.type]}
                  </Text>
                  {isDefault ? (
                    <View
                      className="flex-row items-center gap-1 rounded-full px-2.5 py-0.5"
                      style={{ backgroundColor: colors.primarySoft }}
                    >
                      <Star size={11} color={colors.primary} fill={colors.primary} />
                      <Text className="text-xs font-bold" style={{ color: colors.primary }}>
                        Padrão
                      </Text>
                    </View>
                  ) : null}
                  {!account.include_in_total ? (
                    <View
                      className="rounded-full px-2.5 py-0.5"
                      style={{ backgroundColor: colors.background }}
                    >
                      <Text className="text-xs font-medium" style={{ color: colors.textMuted }}>
                        Fora do saldo total
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <Text
                className={`text-lg font-extrabold ${
                  account.current_balance < 0 ? 'text-expense' : ''
                }`}
                style={account.current_balance >= 0 ? { color: colors.text } : undefined}
                numberOfLines={1}
              >
                {formatCurrencyBRL(account.current_balance)}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => onSelect(account)}
              accessibilityLabel={`Ações da conta ${account.name}`}
              hitSlop={8}
              className="ml-2 h-11 w-9 items-center justify-center rounded-full active:opacity-70"
            >
              <Text className="text-2xl leading-7" style={{ color: colors.textMuted }}>
                ⋮
              </Text>
            </Pressable>
          </Animated.View>
        );
      })}
    </View>
  );
}

function AccountDetailsModal({
  account,
  userId,
  isDefault,
  onToggleDefault,
  onClose,
  onUpdated,
}: {
  account: Account;
  userId: string;
  isDefault: boolean;
  onToggleDefault: (makeDefault: boolean) => Promise<void>;
  onClose: () => void;
  onUpdated: () => void | Promise<void>;
}) {
  const { colors } = useAppTheme();
  const router = useRouter();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const [currentAccount, setCurrentAccount] = useState(account);
  const [countsResult, setCountsResult] = useState<{
    total: number | null;
    error: string | null;
  }>({ total: null, error: null });
  const [isBusy, setIsBusy] = useState(false);
  const [isTogglingDefault, setIsTogglingDefault] = useState(false);
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [newBalance, setNewBalance] = useState(numberToCurrencyMaskBRL(account.current_balance));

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

  async function handleDefaultSwitch(nextValue: boolean) {
    if (isTogglingDefault) return;
    setIsTogglingDefault(true);
    try {
      await onToggleDefault(nextValue);
      showToast({
        type: 'success',
        title: nextValue ? 'Conta padrão definida' : 'Conta padrão removida',
        message: nextValue
          ? 'Ela virá pré-selecionada nos lançamentos de despesa e receita.'
          : 'Os lançamentos usarão a conta mais utilizada no mês.',
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Erro ao definir conta padrão',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    } finally {
      setIsTogglingDefault(false);
    }
  }

  async function handleAdjustBalance() {
    if (isBusy) return;
    const balance = parseCurrencyMaskBRL(newBalance);
    if (!Number.isFinite(balance)) {
      showToast({
        type: 'error',
        title: 'Saldo inválido',
        message: 'Informe o saldo atual da conta em reais.',
      });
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
      showToast({
        type: 'success',
        title: 'Saldo reajustado',
        message: 'O saldo da conta foi atualizado.',
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível reajustar o saldo',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    } finally {
      setIsBusy(false);
    }
  }

  async function confirmClearRecords() {
    const accepted = await confirm({
      title: 'Limpar registros da conta?',
      message:
        'Todas as movimentações desta conta serão removidas e o saldo voltará ao valor inicial. Deseja continuar?',
      confirmText: 'Limpar registros',
      cancelText: 'Cancelar',
      destructive: true,
    });
    if (!accepted) return;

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
      showToast({
        type: 'success',
        title: 'Registros limpos',
        message: `${removed} movimentação(ões) removida(s).`,
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível limpar os registros',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    } finally {
      setIsBusy(false);
    }
  }

  async function confirmDelete() {
    const accepted = await confirm({
      title: 'Excluir conta?',
      message:
        'A conta, todos os seus lançamentos, transferências e vínculos serão removidos permanentemente em efeito cascata.',
      confirmText: 'Excluir conta',
      cancelText: 'Cancelar',
      destructive: true,
    });
    if (!accepted) return;

    setIsBusy(true);
    try {
      await deleteAccount(currentAccount.id, userId);
      await onUpdated();
      showToast({
        type: 'success',
        title: 'Conta excluída',
      });
      onClose();
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível excluir a conta',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
      setIsBusy(false);
    }
  }

  function openCard(cardId: string) {
    onClose();
    router.push(`/(app)/cards?cardId=${encodeURIComponent(cardId)}&openInvoices=1`);
  }

  const institutionName = currentAccount.bank_code
    ? getBankPreset(currentAccount.bank_code).name
    : 'Conta manual';

  const cardSurfaceStyle = {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  } as const;

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50 }]}
    >
      <Pressable
        onPress={onClose}
        accessibilityLabel="Fechar detalhes da conta"
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0, 0, 0, 0.65)' }]}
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
                  <Text className="text-xl font-bold" style={{ color: colors.text }}>
                    Detalhes da Conta
                  </Text>
                  <Text className="text-sm" style={{ color: colors.textMuted }} numberOfLines={1}>
                    {currentAccount.name}
                  </Text>
                </View>
                <Pressable
                  onPress={onClose}
                  accessibilityLabel="Fechar detalhes"
                  className="h-11 w-11 items-center justify-center rounded-full"
                  style={cardSurfaceStyle}
                >
                  <Text className="text-xl" style={{ color: colors.textMuted }}>
                    ×
                  </Text>
                </Pressable>
              </View>

              <View className="mb-4 items-center rounded-3xl px-5 py-6" style={cardSurfaceStyle}>
                <Text
                  className="text-xs font-bold uppercase tracking-wide"
                  style={{ color: colors.textMuted }}
                >
                  Saldo atual
                </Text>
                <Text
                  className={`mt-2 text-4xl font-extrabold ${
                    currentAccount.current_balance < 0 ? 'text-expense' : ''
                  }`}
                  style={currentAccount.current_balance >= 0 ? { color: colors.text } : undefined}
                >
                  {formatCurrencyBRL(currentAccount.current_balance)}
                </Text>
              </View>

              {!currentAccount.is_archived ? (
                <View
                  className="mb-4 flex-row items-center justify-between rounded-2xl px-4 py-3.5"
                  style={cardSurfaceStyle}
                >
                  <View className="flex-1 pr-3">
                    <View className="flex-row items-center gap-1.5">
                      <Star
                        size={16}
                        color={isDefault ? colors.primary : colors.textMuted}
                        fill={isDefault ? colors.primary : 'transparent'}
                      />
                      <Text className="text-base font-bold" style={{ color: colors.text }}>
                        Conta padrão principal
                      </Text>
                    </View>
                    <Text className="mt-0.5 text-xs" style={{ color: colors.textMuted }}>
                      Pré-selecionada ao abrir lançamentos de despesa e receita pelo +
                    </Text>
                  </View>
                  <Switch
                    value={isDefault}
                    disabled={isTogglingDefault}
                    onValueChange={(val) => void handleDefaultSwitch(val)}
                    trackColor={{ false: colors.border, true: colors.primary }}
                    thumbColor="#FFFFFF"
                    accessibilityLabel="Definir como conta padrão"
                  />
                </View>
              ) : null}

              <Pressable
                onPress={toggleAdjusting}
                className="mb-4 min-h-[52px] items-center justify-center rounded-2xl bg-primary py-4 active:opacity-80"
              >
                <Text className="text-sm font-extrabold tracking-wide text-white">
                  {isAdjusting ? 'CANCELAR REAJUSTE' : 'REAJUSTAR SALDO'}
                </Text>
              </Pressable>

              {isAdjusting ? (
                <View className="mb-5 rounded-2xl p-4" style={cardSurfaceStyle}>
                  <CalculatorAmountField
                    label="Novo saldo real"
                    value={parseCurrencyMaskBRL(newBalance)}
                    onChangeValue={(value) => setNewBalance(numberToCurrencyMaskBRL(value))}
                    className="rounded-xl border px-4 py-3"
                    valueClassName="text-xl font-bold text-slate-900 dark:text-slate-100"
                  />
                  <Pressable
                    onPress={() => void handleAdjustBalance()}
                    disabled={isBusy}
                    className="mt-3 min-h-[48px] items-center justify-center rounded-xl py-3"
                    style={{ backgroundColor: colors.primarySoft }}
                  >
                    <Text className="text-base font-bold" style={{ color: colors.primary }}>
                      Confirmar reajuste
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              <View className="mb-4 rounded-2xl px-4" style={cardSurfaceStyle}>
                <DetailRow label="Instituição bancária" value={institutionName} />
                <DetailRow label="Tipo da conta" value={ACCOUNT_TYPE_LABELS[currentAccount.type]} />
                <DetailRow
                  label="Saldo inicial"
                  value={formatCurrencyBRL(currentAccount.initial_balance)}
                />
              </View>

              <View className="mb-4 rounded-2xl p-4" style={cardSurfaceStyle}>
                <Text className="mb-3 text-base font-bold" style={{ color: colors.text }}>
                  Movimentações
                </Text>
                {countsResult.error ? (
                  <Text className="text-sm text-expense">{countsResult.error}</Text>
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
                onPress={() => void confirmClearRecords()}
                disabled={isBusy}
                className="mb-3 min-h-[52px] flex-row items-center justify-center gap-2 rounded-2xl border py-3.5"
                style={{ borderColor: colors.border, backgroundColor: colors.card }}
              >
                <RotateCcw size={18} color={colors.primary} />
                <Text className="text-base font-bold" style={{ color: colors.primary }}>
                  Limpar registros da conta
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void confirmDelete()}
                disabled={isBusy}
                className="mb-3 min-h-[52px] items-center justify-center rounded-2xl border border-expense/40 py-3.5"
              >
                <Text className="text-base font-bold text-expense">Excluir conta</Text>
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
    <View
      className="mb-4 rounded-2xl p-4"
      style={{
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      <View className="mb-3 flex-row items-center gap-2">
        <CreditCardIcon size={19} color={colors.primary} />
        <Text className="text-base font-bold" style={{ color: colors.text }}>
          Cartões vinculados a esta conta
        </Text>
      </View>
      {result.loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : result.error ? (
        <Text className="text-sm text-expense">{result.error}</Text>
      ) : result.items.length === 0 ? (
        <Text className="text-sm" style={{ color: colors.textMuted }}>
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
                className="flex-row items-center rounded-2xl border px-3.5 py-3.5 active:opacity-70"
                style={{ borderColor: colors.border }}
              >
                <View
                  className="h-11 w-11 items-center justify-center rounded-full"
                  style={{ backgroundColor: card.color }}
                >
                  <CreditCardIcon size={20} color="#FFFFFF" />
                </View>
                <View className="ml-3 flex-1">
                  <Text className="text-base font-bold" style={{ color: colors.text }}>
                    {card.name}
                  </Text>
                  <Text className="mt-1 text-sm" style={{ color: colors.textMuted }}>
                    Faturas pendentes: {formatCurrencyBRL(usedLimit)}
                  </Text>
                  <Text className="text-sm font-semibold" style={{ color: colors.primary }}>
                    Limite disponível: {formatCurrencyBRL(availableLimit)}
                  </Text>
                </View>
                <ChevronRight size={19} color={colors.textMuted} />
              </Pressable>
            </Animated.View>
          ))}
        </View>
      )}
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const { colors } = useAppTheme();
  return (
    <View
      className="flex-row items-center justify-between py-4"
      style={{ borderBottomWidth: 1, borderBottomColor: colors.border }}
    >
      <Text className="text-sm" style={{ color: colors.textMuted }}>
        {label}
      </Text>
      <Text
        className="ml-4 flex-1 text-right text-sm font-semibold"
        style={{ color: colors.text }}
      >
        {value}
      </Text>
    </View>
  );
}

function CountItem({ label, count }: { label: string; count: number }) {
  const { colors } = useAppTheme();
  return (
    <View className="items-center">
      <Text className="text-xl font-extrabold" style={{ color: colors.text }}>
        {count}
      </Text>
      <Text className="mt-1 text-xs" style={{ color: colors.textMuted }}>
        {label}
      </Text>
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
  const { showToast } = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(account.name);
  const [type, setType] = useState<AccountType>(account.type);
  const [color, setColor] = useState(account.color);
  const [bankCode, setBankCode] = useState<string | null>(account.bank_code);
  const [includeInTotal, setIncludeInTotal] = useState(account.include_in_total);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSave() {
    if (isSaving) return;
    if (!name.trim()) {
      showToast({
        type: 'error',
        title: 'Nome obrigatório',
        message: 'Informe o nome da conta.',
      });
      return;
    }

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
      showToast({
        type: 'success',
        title: 'Conta atualizada',
      });
      onClose();
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível salvar',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function confirmArchiveToggle() {
    const archive = !account.is_archived;
    const accepted = await confirm({
      title: archive ? 'Arquivar conta?' : 'Desarquivar conta?',
      message: archive
        ? 'A conta ficará fora da lista principal. Seus lançamentos serão mantidos.'
        : 'A conta voltará para a lista de contas ativas.',
      confirmText: archive ? 'Arquivar' : 'Desarquivar',
      cancelText: 'Cancelar',
    });
    if (!accepted) return;

    try {
      await toggleArchiveAccount(account.id, userId, archive);
      await onUpdated();
      showToast({
        type: 'success',
        title: archive ? 'Conta arquivada' : 'Conta desarquivada',
      });
      onClose();
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível atualizar a conta',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    }
  }

  return (
    <View
      className="mb-4 rounded-2xl p-4"
      style={{
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      <Text className="mb-4 text-lg font-bold" style={{ color: colors.text }}>
        Editar conta
      </Text>
      <Text className="mb-2 text-sm font-semibold" style={{ color: colors.textMuted }}>
        Nome da conta
      </Text>
      <TextInput
        value={name}
        onChangeText={setName}
        accessibilityLabel="Nome da conta"
        className="mb-4 h-13 rounded-2xl border px-4 text-base"
        style={{
          borderColor: colors.border,
          backgroundColor: colors.background,
          color: colors.text,
        }}
      />

      <Text className="mb-2 text-sm font-semibold" style={{ color: colors.textMuted }}>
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
          className="h-12 flex-row items-center rounded-full border px-4"
          style={{
            borderColor: bankCode === null ? colors.primary : colors.border,
            backgroundColor: bankCode === null ? colors.primarySoft : colors.background,
          }}
        >
          <Text
            className="text-sm font-semibold"
            style={{ color: bankCode === null ? colors.primary : colors.text }}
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
              className="h-12 flex-row items-center gap-2 rounded-full border pl-2 pr-4"
              style={{
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.primarySoft : colors.background,
              }}
            >
              <BankBadge bankPreset={bank.code} fallbackColor={color} size="sm" shape="circle" />
              <Text
                className="text-sm font-semibold"
                style={{ color: selected ? colors.primary : colors.text }}
              >
                {bank.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Text className="mb-2 text-sm font-semibold" style={{ color: colors.textMuted }}>
        Tipo da conta
      </Text>
      <View className="mb-4 flex-row flex-wrap gap-2">
        {ACCOUNT_TYPE_OPTIONS.map((option) => {
          const selected = type === option.value;
          return (
            <Pressable
              key={option.value}
              onPress={() => setType(option.value)}
              className="min-h-[42px] items-center justify-center rounded-full px-4 py-2"
              style={{
                backgroundColor: selected ? colors.primary : colors.background,
                borderWidth: selected ? 0 : 1,
                borderColor: colors.border,
              }}
            >
              <Text
                className="text-sm font-semibold"
                style={{ color: selected ? '#FFFFFF' : colors.text }}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text className="mb-2 text-sm font-semibold" style={{ color: colors.textMuted }}>
        Cor da conta
      </Text>
      <View className="mb-5 flex-row flex-wrap gap-3">
        {ENTITY_COLOR_PALETTE.map((item) => {
          const selected = color.toLowerCase() === item.toLowerCase();
          return (
            <Pressable
              key={item}
              onPress={() => setColor(item)}
              accessibilityLabel={`Selecionar cor ${item}`}
              className="h-11 w-11 items-center justify-center rounded-full"
              style={{
                backgroundColor: item,
                borderWidth: selected ? 3 : 0,
                borderColor: colors.text,
              }}
            >
              {selected ? <View className="h-2.5 w-2.5 rounded-full bg-white" /> : null}
            </Pressable>
          );
        })}
      </View>

      <View
        className="mb-5 flex-row items-center justify-between rounded-2xl px-4 py-3.5"
        style={{ backgroundColor: colors.background }}
      >
        <View className="flex-1 pr-3">
          <Text className="text-base font-semibold" style={{ color: colors.text }}>
            Incluir no saldo total
          </Text>
          <Text className="mt-0.5 text-sm" style={{ color: colors.textMuted }}>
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
        className="mb-4 min-h-[52px] items-center justify-center rounded-2xl bg-primary py-3.5 active:opacity-80"
      >
        <Text className="text-base font-bold text-white">
          {isSaving ? 'Salvando...' : 'Salvar alterações'}
        </Text>
      </Pressable>

      <Pressable
        onPress={() => void confirmArchiveToggle()}
        className="mt-1 min-h-[50px] items-center justify-center rounded-2xl border py-3.5 active:opacity-70"
        style={{ borderColor: colors.border }}
      >
        <Text className="text-base font-semibold" style={{ color: colors.text }}>
          {account.is_archived ? 'Desarquivar conta' : 'Arquivar conta'}
        </Text>
      </Pressable>
    </View>
  );
}
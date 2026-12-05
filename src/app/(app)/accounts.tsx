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
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CalculatorAmountField,
  CalculatorScrollView,
} from '@/components/common/CustomCalculatorKeyboard';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CreditCard as CreditCardIcon,
  Plus,
  RotateCcw,
  Wallet,
} from 'lucide-react-native';
import { BankBadge } from '@/components/accounts/BankBadge';
import { CreateAccountModal } from '@/components/accounts/CreateAccountModal';
import { getBankPreset } from '@/constants/banks';
import {
  adjustAccountBalanceOffline,
  clearAccountRecordsOffline,
  deleteAccountOffline,
  getAllAccountsByUser,
  getAccountTransactionCounts,
  getCreditCardInvoicesAndItems,
  getCreditCardsLinkedToAccount,
  getTransactionsByMonth,
  toggleArchiveAccountOffline,
  updateAccountOffline,
} from '@/database/sqlite';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { Account, AccountType, CreditCard, Transaction } from '@/types/database';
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

function formatCurrencyBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function getLocalMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createVisible, setCreateVisible] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [dismissedRouteAccountId, setDismissedRouteAccountId] = useState('');

  const loadAccounts = useCallback(() => {
    if (!userId) {
      setAccounts([]);
      setMonthTransactions([]);
      setIsLoading(false);
      return;
    }

    setLoadError(null);
    setIsLoading(true);
    try {
      setAccounts(getAllAccountsByUser(userId));
      setMonthTransactions(getTransactionsByMonth(userId, getLocalMonthKey(), null));
    } catch {
      setAccounts([]);
      setMonthTransactions([]);
      setLoadError('Não foi possível carregar as contas. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      loadAccounts();
    }, [loadAccounts])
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
      if (transaction.is_paid || transaction.is_ignored) return total;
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
  const routeAccount =
    requestedAccountId && requestedAccountId !== dismissedRouteAccountId
      ? accounts.find((account) => account.id === requestedAccountId) ?? null
      : null;
  const accountToShow = selectedAccount ?? routeAccount;

  function closeAccountDetails() {
    if (routeAccount && accountToShow?.id === routeAccount.id) {
      setDismissedRouteAccountId(routeAccount.id);
    }
    setSelectedAccount(null);
  }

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
      >
        <View className="mb-5 flex-row gap-3">
          <View className="flex-1 rounded-3xl bg-primary p-4">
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
          </View>
          <View className="flex-1 rounded-3xl bg-card-light p-4 dark:bg-card-dark">
            <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Saldo previsto
            </Text>
            <Text
              className={`mt-3 text-xl font-extrabold ${
                forecastedBalance < 0
                  ? 'text-expense'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
              numberOfLines={1}
            >
              {formatCurrencyBRL(forecastedBalance)}
            </Text>
            <Text className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
              Com pendências do mês
            </Text>
          </View>
        </View>

        {isLoading ? (
          <View className="items-center py-12">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : loadError ? (
          <View className="items-center rounded-3xl bg-card-light px-5 py-8 dark:bg-card-dark">
            <Text className="text-center text-sm font-medium text-expense">{loadError}</Text>
            <Pressable onPress={loadAccounts} className="mt-4 rounded-full bg-primary/10 px-4 py-2">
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
          <AccountList
            accounts={activeAccounts}
            onSelect={setSelectedAccount}
          />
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
              <AccountList
                accounts={archivedAccounts}
                onSelect={setSelectedAccount}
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
            onCreated={loadAccounts}
          />
          {accountToShow ? (
            <AccountDetailsModal
              account={accountToShow}
              userId={userId}
              onClose={closeAccountDetails}
              onUpdated={loadAccounts}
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
        <View
          key={account.id}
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
              bankPreset={account.bank_preset}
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
                account.current_balance < 0
                  ? 'text-expense'
                  : 'text-slate-900 dark:text-slate-100'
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
        </View>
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
  onUpdated: () => void;
}) {
  const { colors } = useAppTheme();
  const [currentAccount, setCurrentAccount] = useState(account);
  const countsResult = useMemo(() => {
    try {
      return { counts: getAccountTransactionCounts(account.id, userId), error: null };
    } catch {
      return { counts: null, error: 'Não foi possível carregar a contagem de movimentações.' };
    }
  }, [account.id, userId]);
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [newBalance, setNewBalance] = useState(numberToCurrencyMaskBRL(account.current_balance));

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });

    return () => subscription.remove();
  }, [onClose]);

  function handleAdjustBalance() {
    const balance = parseCurrencyMaskBRL(newBalance);
    if (!Number.isFinite(balance)) {
      Alert.alert('Saldo inválido', 'Informe o saldo atual da conta em reais.');
      return;
    }
    try {
      adjustAccountBalanceOffline(currentAccount.id, userId, balance);
      setCurrentAccount((previous) => ({
        ...previous,
        current_balance: balance,
        sync_status: 'pending',
      }));
      setNewBalance(numberToCurrencyMaskBRL(balance));
      setIsAdjusting(false);
      onUpdated();
    } catch (error) {
      Alert.alert(
        'Não foi possível reajustar o saldo',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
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
          onPress: () => {
            try {
              const removed = clearAccountRecordsOffline(currentAccount.id, userId);
              setCurrentAccount((current) => ({
                ...current,
                current_balance: current.initial_balance,
              }));
              onUpdated();
              Alert.alert('Registros limpos', `${removed} movimentação(ões) removida(s).`);
            } catch (error) {
              Alert.alert(
                'Não foi possível limpar os registros',
                error instanceof Error ? error.message : 'Tente novamente.'
              );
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
          onPress: () => {
            try {
              deleteAccountOffline(currentAccount.id, userId);
              onUpdated();
              onClose();
            } catch (error) {
              Alert.alert(
                'Não foi possível excluir a conta',
                error instanceof Error ? error.message : 'Tente novamente.'
              );
            }
          },
        },
      ]
    );
  }

  const institutionName = currentAccount.bank_preset
    ? getBankPreset(currentAccount.bank_preset).name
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
                bankPreset={currentAccount.bank_preset}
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
              onPress={() => setIsAdjusting((current) => !current)}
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
                  onPress={handleAdjustBalance}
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
                  <CountItem label="Despesas" count={countsResult.counts?.expenses ?? 0} />
                  <CountItem label="Receitas" count={countsResult.counts?.incomes ?? 0} />
                  <CountItem label="Transferências" count={countsResult.counts?.transfers ?? 0} />
                </View>
              )}
            </View>

            <LinkedCardsSection accountId={currentAccount.id} userId={userId} />

            <AccountActionsSection
              account={currentAccount}
              userId={userId}
              onClose={onClose}
              onUpdated={onUpdated}
            />
            <Pressable
              onPress={confirmClearRecords}
              className="mb-3 flex-row items-center justify-center gap-2 rounded-2xl border border-slate-300 py-3.5 dark:border-slate-700"
            >
              <RotateCcw size={17} color={colors.primary} />
              <Text className="text-sm font-bold text-primary dark:text-primary-light">
                Limpar registros da conta
              </Text>
            </Pressable>
            <Pressable
              onPress={confirmDelete}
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

function LinkedCardsSection({ accountId, userId }: { accountId: string; userId: string }) {
  const { colors } = useAppTheme();
  const result = useMemo(() => {
    try {
      const linkedCards = getCreditCardsLinkedToAccount(accountId, userId);
      const summaries: Record<string, { outstanding: number; availableLimit: number }> = {};
      linkedCards.forEach((card) => {
        const result = getCreditCardInvoicesAndItems(card.id, userId);
        summaries[card.id] = {
          outstanding: result.invoices.reduce(
            (total, { invoice }) =>
              total +
              (invoice.status === 'paid'
                ? 0
                : Math.max(0, invoice.total_amount - invoice.paid_amount)),
            0
          ),
          availableLimit: result.availableLimit,
        };
      });
      return { cards: linkedCards, invoiceSummary: summaries, error: null };
    } catch (error) {
      return {
        cards: [] as CreditCard[],
        invoiceSummary: {} as Record<string, { outstanding: number; availableLimit: number }>,
        error:
          error instanceof Error
            ? error.message
            : 'Não foi possível carregar os cartões vinculados.',
      };
    }
  }, [accountId, userId]);

  return (
    <View className="mb-4 rounded-2xl bg-card-light p-4 dark:bg-card-dark">
      <View className="mb-3 flex-row items-center gap-2">
        <CreditCardIcon size={18} color={colors.primary} />
        <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
          Cartões vinculados a esta conta
        </Text>
      </View>
      {result.error ? (
        <Text className="text-xs text-expense">{result.error}</Text>
      ) : result.cards.length === 0 ? (
        <Text className="text-xs text-slate-500 dark:text-slate-400">
          Nenhum cartão de crédito está vinculado a esta conta.
        </Text>
      ) : (
        <View className="gap-3">
          {result.cards.map((card) => {
            const summary = result.invoiceSummary[card.id];
            return (
              <View
                key={card.id}
                className="flex-row items-center rounded-2xl border px-3 py-3"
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
                    Faturas pendentes: {formatCurrencyBRL(summary?.outstanding ?? 0)}
                  </Text>
                  <Text className="text-xs font-semibold" style={{ color: colors.primary }}>
                    Limite disponível: {formatCurrencyBRL(summary?.availableLimit ?? 0)}
                  </Text>
                </View>
              </View>
            );
          })}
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
  onUpdated: () => void;
}) {
  const { colors } = useAppTheme();
  const [name, setName] = useState(account.name);
  const [type, setType] = useState<AccountType>(account.type);
  const [color, setColor] = useState(account.color);
  const [includeInTotal, setIncludeInTotal] = useState(account.include_in_total);
  const [isSaving, setIsSaving] = useState(false);

  function handleSave() {
    if (!name.trim()) {
      Alert.alert('Nome obrigatório', 'Informe o nome da conta.');
      return;
    }

    setIsSaving(true);
    try {
      updateAccountOffline(account.id, userId, {
        name: name.trim(),
        type,
        bank_preset: account.bank_preset ?? '',
        icon: account.icon,
        color,
        include_in_total: includeInTotal,
      });
      onUpdated();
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
          onPress: () => {
            try {
              toggleArchiveAccountOffline(account.id, userId, archive);
              onUpdated();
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
              onPress={handleSave}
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

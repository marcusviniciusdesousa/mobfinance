import React, { useEffect, useMemo, useState } from 'react';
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
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Animated, {
  FadeIn,
  interpolateColor,
  LinearTransition,
  SlideInDown,
  useDerivedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Tag as TagIcon,
  X,
} from 'lucide-react-native';
import { BankBadge } from '@/components/accounts/BankBadge';
import {
  CalculatorAmountField,
  CalculatorScrollView,
} from '@/components/common/CustomCalculatorKeyboard';
import { getCategoryIcon } from '@/constants/categoryIcons';
import {
  createCardExpense,
  createTransaction,
  deleteCardExpense,
  deleteTransaction,
  getAccountsByUser,
  getCategoriesByUser,
  getCreditCardHomeSummaryByUser,
  getCreditCardsByUser,
  updateCardExpense,
  updateTransaction,
} from '@/services/supabaseRepository';
import { useAppTheme } from '@/theme/ThemeProvider';
import type {
  Account,
  Category,
  CreditCard as CreditCardRecord,
  CreditCardTransaction,
  Transaction,
  TransactionType,
} from '@/types/database';
import {
  numberToCurrencyMaskBRL,
  parseCurrencyMaskBRL,
} from '@/utils/currencyMask';

export type TransactionModalMode = TransactionType | 'card_expense';

interface TransactionModalProps {
  visible: boolean;
  userId: string;
  onClose: () => void;
  onSaved: () => void;
  onOpened?: () => void;
  initialType?: TransactionModalMode;
  initialAccountId?: string | null;
  initialCardId?: string | null;
  transaction?: Transaction | null;
  cardTransaction?: CreditCardTransaction | null;
}

const TRANSACTION_TYPES: { value: TransactionModalMode; label: string }[] = [
  { value: 'expense', label: 'Despesa' },
  { value: 'income', label: 'Receita' },
  { value: 'transfer', label: 'Transferência' },
  { value: 'card_expense', label: 'Despesa cartão' },
];
const TRANSACTION_TYPE_COUNT = TRANSACTION_TYPES.length;

function getLocalDate(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return dateToIso(date);
}

function dateToIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDateForLabel(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString('pt-BR');
}

function getPaymentStatusLabel(type: TransactionModalMode, isPaid: boolean): string {
  if (type === 'income') {
    return isPaid ? 'Recebida' : 'Não recebida';
  }
  return isPaid ? 'Paga' : 'Não paga';
}

function getTransactionColor(type: TransactionModalMode): string {
  if (type === 'expense') return '#DC2626';
  if (type === 'income') return '#16A34A';
  if (type === 'transfer') return '#2563EB';
  return '#7C3AED';
}

export function TransactionModal({
  visible,
  userId,
  onClose,
  onSaved,
  onOpened,
  initialType = 'expense',
  initialAccountId = null,
  initialCardId = null,
  transaction,
  cardTransaction,
}: TransactionModalProps) {
  const { colors } = useAppTheme();
  const isEditing = Boolean(transaction || cardTransaction);
  const currentType: TransactionModalMode =
    cardTransaction
      ? 'card_expense'
      : transaction
        ? transaction.type
        : initialType;

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [cards, setCards] = useState<CreditCardRecord[]>([]);
  const [cardsError, setCardsError] = useState<string | null>(null);
  const [cardLimits, setCardLimits] = useState<Record<string, number>>({});
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!visible) {
      setIsSaving(false);
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    setIsLoadingData(true);
    (async () => {
      const [accountsRes, cardsRes, summariesRes] = await Promise.allSettled([
        getAccountsByUser(userId),
        getCreditCardsByUser(userId),
        getCreditCardHomeSummaryByUser(userId),
      ]);
      if (cancelled) return;
      if (accountsRes.status === 'fulfilled') {
        setAccounts(accountsRes.value);
        setAccountsError(null);
      } else {
        setAccounts([]);
        setAccountsError('Não foi possível carregar as contas.');
      }
      if (cardsRes.status === 'fulfilled') {
        setCards(cardsRes.value);
        setCardsError(null);
      } else {
        setCards([]);
        setCardsError('Não foi possível carregar os cartões.');
      }
      if (summariesRes.status === 'fulfilled') {
        const limits: Record<string, number> = {};
        for (const item of summariesRes.value) limits[item.card.id] = item.availableLimit;
        setCardLimits(limits);
      } else {
        setCardLimits({});
      }
      setIsLoadingData(false);
    })();
    return () => {
      cancelled = true;
      // Na próxima abertura o primeiro quadro já mostra o carregamento (sem formulário vazio).
      setIsLoadingData(true);
    };
  }, [userId, visible]);

  useEffect(() => {
    if (!visible) return;

    onOpened?.();
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSaving) return true;
      onClose();
      return true;
    });

    return () => subscription.remove();
  }, [isSaving, onClose, onOpened, visible]);

  if (!visible) return null;

  if (isLoadingData) {
    return (
      <View
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50 }]}
      >
        <Pressable
          onPress={onClose}
          accessibilityLabel="Fechar lançamento"
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0, 0, 0, 0.6)' }]}
        />
        <View className="flex-1 items-center justify-center" pointerEvents="none">
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      </View>
    );
  }

  return (
    <TransactionForm
      key={`${userId}-${cardTransaction?.id ?? transaction?.id ?? `new-${initialType}-${initialAccountId ?? 'default'}`}`}
      userId={userId}
      initialType={currentType}
      initialAccountId={initialAccountId}
      initialCardId={initialCardId}
      transaction={transaction ?? null}
      cardTransaction={cardTransaction ?? null}
      isEditing={isEditing}
      accounts={accounts}
      accountsError={accountsError}
      cards={cards}
      cardsError={cardsError}
      cardLimits={cardLimits}
      isSaving={isSaving}
      setIsSaving={setIsSaving}
      onClose={onClose}
      onSaved={onSaved}
      colors={colors}
    />
  );
}

function TransactionForm({
  userId,
  initialType,
  initialAccountId,
  initialCardId,
  transaction,
  cardTransaction,
  isEditing,
  accounts,
  accountsError,
  cards,
  cardsError,
  cardLimits,
  isSaving,
  setIsSaving,
  onClose,
  onSaved,
  colors,
}: {
  userId: string;
  initialType: TransactionModalMode;
  initialAccountId: string | null;
  initialCardId: string | null;
  transaction: Transaction | null;
  cardTransaction: CreditCardTransaction | null;
  isEditing: boolean;
  accounts: Account[];
  accountsError: string | null;
  cards: CreditCardRecord[];
  cardsError: string | null;
  cardLimits: Record<string, number>;
  isSaving: boolean;
  setIsSaving: React.Dispatch<React.SetStateAction<boolean>>;
  onClose: () => void;
  onSaved: () => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.is_archived),
    [accounts]
  );
  const activeCards = useMemo(
    () => cards.filter((c) => !c.is_archived),
    [cards]
  );

  const [type, setType] = useState<TransactionModalMode>(initialType);
  const [amount, setAmount] = useState(
    cardTransaction
      ? numberToCurrencyMaskBRL(Math.abs(cardTransaction.amount)).replace(/^R\$\s*/, '')
      : transaction
        ? numberToCurrencyMaskBRL(Math.abs(transaction.amount)).replace(/^R\$\s*/, '')
      : '0'
  );
  const [description, setDescription] = useState(
    cardTransaction?.description ?? transaction?.description ?? ''
  );
  const [accountId, setAccountId] = useState(
    transaction?.account_id ?? initialAccountId ?? activeAccounts[0]?.id ?? ''
  );
  const [cardId, setCardId] = useState(
    cardTransaction?.credit_card_id ?? initialCardId ?? activeCards[0]?.id ?? ''
  );
  const [destinationAccountId, setDestinationAccountId] = useState(
    transaction?.destination_account_id ?? ''
  );
  const [categoryId, setCategoryId] = useState(
    cardTransaction?.category_id ?? transaction?.category_id ?? null
  );
  const [date, setDate] = useState(
    cardTransaction?.purchase_date.slice(0, 10) ??
      transaction?.transaction_date.slice(0, 10) ??
      getLocalDate()
  );
  const [isPaid, setIsPaid] = useState(transaction?.is_paid ?? true);
  const [installments, setInstallments] = useState(1);
  const [repeatCount, setRepeatCount] = useState('2');
  const [repeatMode, setRepeatMode] = useState<'monthly' | 'weekly' | 'installments'>('monthly');
  const [isRepeating, setIsRepeating] = useState(false);
  const [notes, setNotes] = useState(transaction?.notes ?? cardTransaction?.notes ?? '');
  const [isMoreDetailsVisible, setIsMoreDetailsVisible] = useState(false);
  const [pickerSheet, setPickerSheet] = useState<
    'category' | 'account' | 'destination' | 'card' | null
  >(null);
  const [isCalendarVisible, setIsCalendarVisible] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const initialDate =
      cardTransaction?.purchase_date.slice(0, 10) ??
      transaction?.transaction_date.slice(0, 10) ??
      getLocalDate();
    const [year, month] = initialDate.split('-').map(Number);
    return new Date(year, month - 1, 1);
  });
  const [tabsWidth, setTabsWidth] = useState(0);

  const typeIndex = Math.max(0, TRANSACTION_TYPES.findIndex((option) => option.value === type));
  const TRANSACTION_TYPE_COLORS = useMemo(
    () => TRANSACTION_TYPES.map((option) => getTransactionColor(option.value)),
    []
  );
  const tabPosition = useDerivedValue(
    () => withSpring(typeIndex, { damping: 16, stiffness: 180 }),
    [typeIndex]
  );
  const animatedHeaderStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      tabPosition.value,
      [0, 1, 2, 3],
      TRANSACTION_TYPE_COLORS
    ),
  }));
  const animatedTabIndicatorStyle = useAnimatedStyle(() => ({
    width: tabsWidth / TRANSACTION_TYPE_COUNT,
    transform: [{ translateX: tabPosition.value * (tabsWidth / TRANSACTION_TYPE_COUNT) }],
  }));

  useEffect(() => {
    if (!pickerSheet) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setPickerSheet(null);
      return true;
    });
    return () => subscription.remove();
  }, [pickerSheet]);

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  useEffect(() => {
    if (type === 'transfer') {
      setCategories([]);
      setCategoriesError(null);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const list = await getCategoriesByUser(userId, type === 'income' ? 'income' : 'expense');
        if (cancelled) return;
        setCategories(list);
        setCategoriesError(null);
      } catch {
        if (cancelled) return;
        setCategories([]);
        setCategoriesError('Não foi possível carregar as categorias.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [type, userId]);

  const parsedAmount = parseCurrencyMaskBRL(amount);
  const typeColor = getTransactionColor(type);
  const selectedCardId = cardId || activeCards[0]?.id || '';
  const selectedCategory = categories.find(
    (category) => category.id === categoryId
  );
  const selectedCard = cards.find((card) => card.id === selectedCardId);
  const selectedAccount = accounts.find((account) => account.id === accountId);
  const selectedDestinationAccount = accounts.find(
    (account) => account.id === destinationAccountId
  );
  // Ao editar uma compra no cartão, o valor original já está descontado do limite.
  const editingCardAmount =
    cardTransaction && cardTransaction.credit_card_id === selectedCardId
      ? Math.abs(Number(cardTransaction.amount))
      : 0;
  const availableCardLimit = (cardLimits[selectedCardId] ?? 0) + editingCardAmount;
  const calendarCells = useMemo<(number | null)[]>(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const leadingDays = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    return [
      ...Array.from({ length: leadingDays }, () => null),
      ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
    ];
  }, [calendarMonth]);

  function triggerSelectionHaptic() {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => undefined);
    }
  }

  function handleSafeClose() {
    if (isSaving) return;
    onClose();
  }

  function selectType(nextType: TransactionModalMode) {
    triggerSelectionHaptic();
    setType(nextType);
    setCategoryId(null);
  }

  function selectPickerOption(id: string) {
    triggerSelectionHaptic();
    if (pickerSheet === 'category') setCategoryId(id === '__none__' ? null : id);
    if (pickerSheet === 'account') setAccountId(id);
    if (pickerSheet === 'destination') setDestinationAccountId(id);
    if (pickerSheet === 'card') setCardId(id);
    setPickerSheet(null);
  }

  function selectCalendarDate(day: number) {
    setDate(dateToIso(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), day)));
    setIsCalendarVisible(false);
  }

  async function validateAndSave() {
    if (isSaving) return;
    if (type === 'card_expense') {
      if (cardsError) {
        Alert.alert('Cartões indisponíveis', cardsError);
        return;
      }
      if (!cards.some((card) => card.id === selectedCardId)) {
        Alert.alert('Cartão obrigatório', 'Selecione um cartão de crédito.');
        return;
      }
    } else {
      if (accountsError) {
        Alert.alert('Contas indisponíveis', accountsError);
        return;
      }
      if (!accounts.some((account) => account.id === accountId)) {
        Alert.alert('Conta obrigatória', 'Cadastre ou selecione uma conta para continuar.');
        return;
      }
      if (type === 'transfer' && !accounts.some((account) => account.id === destinationAccountId)) {
        Alert.alert('Conta de destino', 'Selecione a conta que receberá a transferência.');
        return;
      }
      if (type === 'transfer' && accountId === destinationAccountId) {
        Alert.alert('Contas iguais', 'A conta de origem e destino devem ser diferentes.');
        return;
      }
    }

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      Alert.alert('Valor inválido', 'Informe um valor válido maior que zero.');
      return;
    }
    if (type === 'card_expense' && parsedAmount > availableCardLimit) {
      Alert.alert(
        'Limite insuficiente',
        `O valor informado excede o limite disponível de ${numberToCurrencyMaskBRL(
          availableCardLimit
        )}.`
      );
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      Alert.alert('Data inválida', 'Selecione uma data válida.');
      return;
    }

    const parsedRepeatCount = isRepeating ? Number(repeatCount) : 1;
    if (
      !isEditing &&
      type !== 'card_expense' &&
      isRepeating &&
      (!Number.isSafeInteger(parsedRepeatCount) ||
        parsedRepeatCount < 2 ||
        parsedRepeatCount > 24)
    ) {
      Alert.alert('Repetição inválida', 'Informe uma quantidade inteira entre 2 e 24.');
      return;
    }

    setIsSaving(true);
    try {
      const fallbackDescription =
        selectedCategory?.name ??
        (type === 'income' ? 'Receita' : type === 'transfer' ? 'Transferência' : 'Despesa');

      if (type === 'card_expense') {
        if (cardTransaction) {
          await updateCardExpense({
            id: cardTransaction.id,
            userId,
            creditCardId: selectedCardId,
            categoryId,
            description: description.trim() || fallbackDescription,
            amount: parsedAmount,
            notes,
            purchaseDate: date,
          });
        } else {
          await createCardExpense({
            userId,
            creditCardId: selectedCardId,
            categoryId,
            description: description.trim() || fallbackDescription,
            amount: parsedAmount,
            notes,
            purchaseDate: date,
            installments,
          });
        }
      } else {
        const input = {
          userId,
          type,
          description: description.trim() || fallbackDescription,
          amount: parsedAmount,
          transactionDate: date,
          accountId,
          destinationAccountId: type === 'transfer' ? destinationAccountId : null,
          categoryId: type === 'transfer' ? null : categoryId,
          isPaid,
          notes,
        };
        if (transaction) {
          await updateTransaction({ id: transaction.id, ...input, isFixed: transaction.is_fixed });
        } else {
          const isInstallmentsRepeat = isRepeating && repeatMode === 'installments';
          const effectiveAmount = isInstallmentsRepeat
            ? Number((parsedAmount / parsedRepeatCount).toFixed(2))
            : parsedAmount;
          const baseDescription = description.trim() || fallbackDescription;
          const effectiveDescription = isInstallmentsRepeat
            ? `${baseDescription} (1/${parsedRepeatCount})`
            : baseDescription;
          await createTransaction({
            ...input,
            amount: effectiveAmount,
            description: effectiveDescription,
            recurrenceType: isRepeating ? (repeatMode === 'weekly' ? 'weekly' : 'monthly') : 'none',
            recurrenceCount: parsedRepeatCount,
          });
        }
      }

      onSaved();
      onClose();
    } catch (error) {
      Alert.alert(
        'Não foi possível salvar',
        error instanceof Error ? error.message : 'Ocorreu um erro ao salvar o lançamento.'
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function runDelete(deleteAllInstallments: boolean) {
    setIsSaving(true);
    try {
      if (cardTransaction) {
        await deleteCardExpense(cardTransaction.id, userId, deleteAllInstallments);
      } else if (transaction) {
        await deleteTransaction(transaction.id, userId);
      }
      onSaved();
      onClose();
    } catch (error) {
      Alert.alert(
        'Não foi possível excluir',
        error instanceof Error ? error.message : 'Ocorreu um erro ao excluir o lançamento.'
      );
    } finally {
      setIsSaving(false);
    }
  }

  function confirmDelete() {
    if (!transaction && !cardTransaction || isSaving) return;
    if (cardTransaction && cardTransaction.installment_total > 1) {
      Alert.alert(
        'Excluir compra parcelada?',
        `Esta compra tem ${cardTransaction.installment_total} parcelas.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Somente esta parcela', style: 'destructive', onPress: () => void runDelete(false) },
          { text: 'Todas as parcelas', style: 'destructive', onPress: () => void runDelete(true) },
        ]
      );
      return;
    }
    Alert.alert(
      'Excluir lançamento?',
      'O saldo da conta será atualizado e esta ação não poderá ser desfeita.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Excluir', style: 'destructive', onPress: () => void runDelete(false) },
      ]
    );
  }

  const quickDates = [
    { label: 'Hoje', value: getLocalDate() },
    { label: 'Ontem', value: getLocalDate(-1) },
  ];
  const isQuickDate = quickDates.some((option) => option.value === date);

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50 }]}
    >
      <Pressable
        onPress={handleSafeClose}
        disabled={isSaving}
        accessibilityLabel="Fechar lançamento"
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0, 0, 0, 0.6)' }]}
      />
      <KeyboardAvoidingView
        style={StyleSheet.absoluteFill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View
          entering={FadeIn.duration(180)}
          className="flex-1"
          style={{ backgroundColor: colors.background }}
        >
          <SafeAreaView className="flex-1" edges={['top', 'bottom']}>
            <Animated.View
              className="px-5 pb-3 pt-2"
              style={animatedHeaderStyle}
            >
              <View className="mb-3 flex-row items-center gap-2">
                <Pressable
                  onPress={handleSafeClose}
                  disabled={isSaving}
                  accessibilityLabel="Fechar lançamento"
                  accessibilityRole="button"
                  className="h-11 w-11 items-center justify-center rounded-full bg-white/15"
                >
                  <X size={20} color="#FFFFFF" />
                </Pressable>
                <View
                  onLayout={(event) => setTabsWidth(event.nativeEvent.layout.width)}
                  className="relative flex-1 flex-row rounded-full bg-white/15 p-1"
                >
                  <Animated.View
                    className="absolute bottom-1 left-1 top-1 rounded-full bg-white"
                    style={animatedTabIndicatorStyle}
                  />
                  {TRANSACTION_TYPES.map((option) => {
                    const selected = type === option.value;
                    return (
                      <Pressable
                        key={option.value}
                        onPress={() => selectType(option.value)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                        className="z-10 flex-1 items-center justify-center rounded-full px-1 py-2.5"
                      >
                        <Text
                          numberOfLines={1}
                          className="text-[10px] font-extrabold"
                          style={{ color: selected ? typeColor : '#FFFFFF' }}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <CalculatorAmountField
                label="Valor"
                value={parsedAmount}
                onChangeValue={(value) =>
                  setAmount(numberToCurrencyMaskBRL(value).replace(/^R\$\s*/, ''))
                }
                autoOpen={!isEditing}
                className="mx-auto min-w-[180px] items-center px-4 py-1"
                labelClassName="text-[11px] font-semibold uppercase tracking-wider text-white/75"
                valueContainerClassName="mt-1 min-h-[54px] flex-row items-center justify-center"
                valueClassName="text-center text-[34px] font-extrabold text-white"
                cursorColor="#FFFFFF"
              />
            </Animated.View>

            <CalculatorScrollView
              className="flex-1 bg-background-light dark:bg-background-dark"
              contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {type !== 'card_expense' ? (
                <View className="mb-4 flex-row items-center justify-between rounded-2xl bg-card-light px-4 py-3.5 dark:bg-card-dark">
                  <View className="flex-1 pr-3">
                    <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {getPaymentStatusLabel(type, isPaid)}
                    </Text>
                    <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {isPaid
                        ? 'Atualiza o saldo da conta'
                        : type === 'income'
                          ? 'Ainda não foi recebida'
                          : 'Ainda não foi paga'}
                    </Text>
                  </View>
                  <Switch
                    value={isPaid}
                    onValueChange={setIsPaid}
                    trackColor={{ false: colors.border, true: typeColor }}
                    thumbColor="#FFFFFF"
                    accessibilityLabel={`Marcar como ${getPaymentStatusLabel(type, !isPaid)}`}
                  />
                </View>
              ) : null}

              <Text className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                Data
              </Text>
              <View className="mb-4 flex-row gap-2">
                {quickDates.map((quickDate) => {
                  const selected = date === quickDate.value;
                  return (
                    <Pressable
                      key={quickDate.label}
                      onPress={() => {
                        setDate(quickDate.value);
                        setIsCalendarVisible(false);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      className="min-h-12 flex-1 items-center justify-center rounded-xl border px-2"
                      style={{
                        backgroundColor: selected ? `${typeColor}18` : colors.card,
                        borderColor: selected ? typeColor : colors.border,
                      }}
                    >
                      <Text
                        className="text-xs font-bold"
                        style={{ color: selected ? typeColor : colors.text }}
                      >
                        {quickDate.label}
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  onPress={() => {
                    const [year, month] = date.split('-').map(Number);
                    setCalendarMonth(new Date(year, month - 1, 1));
                    setIsCalendarVisible((current) => !current);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: !isQuickDate || isCalendarVisible }}
                  className="min-h-12 flex-1 items-center justify-center rounded-xl border px-2"
                  style={{
                    backgroundColor: !isQuickDate || isCalendarVisible ? `${typeColor}18` : colors.card,
                    borderColor: !isQuickDate || isCalendarVisible ? typeColor : colors.border,
                  }}
                >
                  <Text
                    className="text-xs font-bold"
                    style={{ color: !isQuickDate || isCalendarVisible ? typeColor : colors.text }}
                    numberOfLines={1}
                  >
                    {isQuickDate ? 'Outros' : formatDateForLabel(date)}
                  </Text>
                </Pressable>
              </View>

              {isCalendarVisible ? (
                <View
                  className="mb-4 rounded-2xl border p-3"
                  style={{ borderColor: colors.border, backgroundColor: colors.card }}
                >
                  <View className="mb-3 flex-row items-center justify-between">
                    <Pressable
                      onPress={() =>
                        setCalendarMonth(
                          (current) => new Date(current.getFullYear(), current.getMonth() - 1, 1)
                        )
                      }
                      accessibilityLabel="Mês anterior"
                      className="h-10 w-10 items-center justify-center rounded-full"
                    >
                      <ChevronLeft size={19} color={colors.textMuted} />
                    </Pressable>
                    <Text className="text-sm font-bold capitalize" style={{ color: colors.text }}>
                      {calendarMonth.toLocaleDateString('pt-BR', {
                        month: 'long',
                        year: 'numeric',
                      })}
                    </Text>
                    <Pressable
                      onPress={() =>
                        setCalendarMonth(
                          (current) => new Date(current.getFullYear(), current.getMonth() + 1, 1)
                        )
                      }
                      accessibilityLabel="Próximo mês"
                      className="h-10 w-10 items-center justify-center rounded-full"
                    >
                      <ChevronRight size={19} color={colors.textMuted} />
                    </Pressable>
                  </View>
                  <View className="mb-1 flex-row">
                    {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((weekday, index) => (
                      <View key={`${weekday}-${index}`} style={{ width: '14.2857%' }}>
                        <Text className="py-2 text-center text-[10px] font-bold text-slate-400">
                          {weekday}
                        </Text>
                      </View>
                    ))}
                  </View>
                  <View className="flex-row flex-wrap">
                    {calendarCells.map((day, index) => {
                      const cellDate = day
                        ? dateToIso(
                            new Date(
                              calendarMonth.getFullYear(),
                              calendarMonth.getMonth(),
                              day
                            )
                          )
                        : null;
                      const selected = cellDate === date;
                      return (
                        <View key={`calendar-day-${index}`} style={{ width: '14.2857%' }}>
                          {day ? (
                            <Pressable
                              onPress={() => selectCalendarDate(day)}
                              className="my-0.5 h-10 items-center justify-center rounded-full"
                              style={selected ? { backgroundColor: typeColor } : undefined}
                            >
                              <Text
                                className="text-xs font-semibold"
                                style={{ color: selected ? '#FFFFFF' : colors.text }}
                              >
                                {day}
                              </Text>
                            </Pressable>
                          ) : (
                            <View className="my-0.5 h-10" />
                          )}
                        </View>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <Text className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                Descrição
              </Text>
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder={
                  selectedCategory?.name ??
                  (type === 'income' ? 'Receita' : type === 'expense' ? 'Despesa' : 'Transferência')
                }
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Descrição do lançamento"
                returnKeyType="done"
                className="mb-4 min-h-14 rounded-2xl border border-slate-200 bg-card-light px-4 text-base font-semibold text-slate-900 dark:border-slate-700 dark:bg-card-dark dark:text-slate-100"
                maxLength={120}
              />

              {type !== 'transfer' ? (
                <>
                  <Text className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    Categoria
                  </Text>
                  {categoriesError ? (
                    <Text className="mb-3 text-xs text-expense">{categoriesError}</Text>
                  ) : (
                    <Pressable
                      onPress={() => setPickerSheet('category')}
                      accessibilityRole="button"
                      className="mb-4 min-h-14 flex-row items-center rounded-2xl border px-4"
                      style={{ borderColor: colors.border, backgroundColor: colors.card }}
                    >
                      <TagIcon
                        size={20}
                        color={selectedCategory?.color ?? colors.textMuted}
                      />
                      <Text className="ml-3 flex-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {selectedCategory?.name ?? 'Sem categoria'}
                      </Text>
                      <ChevronRight size={18} color={colors.textMuted} />
                    </Pressable>
                  )}
                </>
              ) : null}

              {type === 'card_expense' ? (
                <>
                  <Text className="mb-2 mt-4 text-sm font-bold text-slate-900 dark:text-slate-100">
                    Cartão de crédito
                  </Text>
                  {cardsError ? (
                    <Text className="mb-3 text-sm text-expense">{cardsError}</Text>
                  ) : (
                    <Pressable
                      onPress={() => setPickerSheet('card')}
                      accessibilityRole="button"
                      className="mb-2 min-h-14 flex-row items-center rounded-2xl border px-4"
                      style={{ borderColor: colors.border, backgroundColor: colors.card }}
                    >
                      <CreditCard size={21} color={selectedCard?.color ?? typeColor} />
                      <Text className="ml-3 flex-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {selectedCard?.name ?? 'Selecione um cartão'}
                      </Text>
                      <ChevronRight size={18} color={colors.textMuted} />
                    </Pressable>
                  )}
                  {selectedCard ? (
                    <Text className="mb-3 text-xs font-semibold" style={{ color: typeColor }}>
                      Limite disponível: {numberToCurrencyMaskBRL(availableCardLimit)}
                    </Text>
                  ) : null}
                  <Text className="mb-2 mt-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    Parcelamento
                  </Text>
                  {cardTransaction ? (
                    <View
                      className="mb-2 self-start rounded-full border px-3.5 py-2"
                      style={{
                        borderColor: `${typeColor}40`,
                        backgroundColor: `${typeColor}14`,
                      }}
                    >
                      <Text className="text-xs font-bold" style={{ color: typeColor }}>
                        {cardTransaction.installment_total > 1
                          ? `Parcela ${cardTransaction.installment_number}/${cardTransaction.installment_total}`
                          : 'Compra à vista (1/1)'}
                      </Text>
                    </View>
                  ) : (
                    <>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8, paddingBottom: 8 }}
                      >
                        {Array.from({ length: 24 }, (_, index) => index + 1).map((count) => {
                          const selected = installments === count;
                          return (
                            <Pressable
                              key={count}
                              onPress={() => {
                                triggerSelectionHaptic();
                                setInstallments(count);
                              }}
                              className="min-h-11 items-center justify-center rounded-full border px-4"
                              style={{
                                borderColor: selected ? typeColor : colors.border,
                                backgroundColor: selected ? `${typeColor}18` : colors.card,
                              }}
                            >
                              <Text
                                className="text-sm font-bold"
                                style={{ color: selected ? typeColor : colors.textMuted }}
                              >
                                {count === 1 ? 'À vista (1x)' : `${count}x`}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                      {installments > 1 && parsedAmount > 0 ? (
                        <Text className="mt-1 text-xs font-bold" style={{ color: typeColor }}>
                          {installments}x de {numberToCurrencyMaskBRL(parsedAmount / installments)}
                        </Text>
                      ) : null}
                    </>
                  )}
                  {selectedCard ? (
                    <Text className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      A compra será adicionada à fatura conforme o fechamento do cartão.
                    </Text>
                  ) : null}
                </>
              ) : (
                <>
                  <Text className="mb-2 mt-4 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {type === 'transfer' ? 'Conta de origem' : 'Conta'}
                  </Text>
                  {accountsError ? (
                    <Text className="mb-3 text-sm text-expense">{accountsError}</Text>
                  ) : (
                    <Pressable
                      onPress={() => setPickerSheet('account')}
                      accessibilityRole="button"
                      className="mb-3 min-h-14 flex-row items-center rounded-2xl border px-4"
                      style={{ borderColor: colors.border, backgroundColor: colors.card }}
                    >
                      <BankBadge
                        bankPreset={selectedAccount?.bank_code ?? null}
                        fallbackColor={selectedAccount?.color ?? colors.primary}
                        size="sm"
                        shape="circle"
                      />
                      <Text className="ml-3 flex-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {selectedAccount?.name ?? 'Selecione uma conta'}
                      </Text>
                      <ChevronRight size={18} color={colors.textMuted} />
                    </Pressable>
                  )}

                  {type === 'transfer' ? (
                    <>
                      <Text className="mb-2 mt-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                        Conta de destino
                      </Text>
                      <Pressable
                        onPress={() => setPickerSheet('destination')}
                        accessibilityRole="button"
                        className="mb-3 min-h-14 flex-row items-center rounded-2xl border px-4"
                        style={{ borderColor: colors.border, backgroundColor: colors.card }}
                      >
                        <BankBadge
                          bankPreset={selectedDestinationAccount?.bank_code ?? null}
                          fallbackColor={selectedDestinationAccount?.color ?? colors.primary}
                          size="sm"
                          shape="circle"
                        />
                        <Text className="ml-3 flex-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {selectedDestinationAccount?.name ?? 'Selecione uma conta'}
                        </Text>
                        <ChevronRight size={18} color={colors.textMuted} />
                      </Pressable>
                    </>
                  ) : null}
                </>
              )}

              <Pressable
                onPress={() => setIsMoreDetailsVisible((current) => !current)}
                accessibilityRole="button"
                accessibilityState={{ expanded: isMoreDetailsVisible }}
                className="mb-3 flex-row items-center justify-between rounded-2xl border px-4 py-4"
                style={{ borderColor: colors.border, backgroundColor: colors.card }}
              >
                <View>
                  <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Mais detalhes
                  </Text>
                  <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Repetição e observações
                  </Text>
                </View>
                <ChevronDown
                  size={19}
                  color={colors.textMuted}
                  style={{ transform: [{ rotate: isMoreDetailsVisible ? '180deg' : '0deg' }] }}
                />
              </Pressable>

              {isMoreDetailsVisible ? (
                <Animated.View
                  entering={FadeIn.duration(160)}
                  layout={LinearTransition.springify()}
                  className="mb-4 gap-3 rounded-2xl border p-4"
                  style={{ borderColor: colors.border, backgroundColor: colors.card }}
                >
                  {!isEditing && type !== 'card_expense' ? (
                    <View>
                      <View className="flex-row items-center justify-between">
                        <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Repetir lançamento
                        </Text>
                        <Switch
                          value={isRepeating}
                          onValueChange={setIsRepeating}
                          trackColor={{ false: colors.border, true: typeColor }}
                          thumbColor="#FFFFFF"
                          accessibilityLabel="Repetir lançamento"
                        />
                      </View>
                      {isRepeating ? (
                        <>
                          <View className="mt-3 flex-row gap-2">
                            {([
                              ['monthly', 'Mensal'],
                              ['weekly', 'Semanal'],
                              ['installments', 'Parcelado'],
                            ] as const).map(([mode, label]) => {
                              const selected = repeatMode === mode;
                              return (
                                <Pressable
                                  key={mode}
                                  onPress={() => {
                                    triggerSelectionHaptic();
                                    setRepeatMode(mode);
                                  }}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected }}
                                  className="flex-1 items-center rounded-full border px-2 py-2.5"
                                  style={{
                                    borderColor: selected ? typeColor : colors.border,
                                    backgroundColor: selected ? `${typeColor}18` : colors.background,
                                  }}
                                >
                                  <Text
                                    className="text-xs font-bold"
                                    style={{ color: selected ? typeColor : colors.text }}
                                  >
                                    {label}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                          <View className="mt-3 flex-row items-center justify-between">
                            <Text className="text-xs font-medium text-slate-600 dark:text-slate-300">
                              Ocorrências (2 a 24)
                            </Text>
                            <TextInput
                              value={repeatCount}
                              onChangeText={(value) => setRepeatCount(value.replace(/\D/g, ''))}
                              keyboardType="number-pad"
                              accessibilityLabel="Quantidade de ocorrências"
                              className="h-10 w-16 rounded-xl border border-slate-200 px-3 text-center text-sm font-bold text-slate-900 dark:border-slate-700 dark:text-slate-100"
                            />
                          </View>
                          {parsedAmount > 0 && Number(repeatCount) >= 2 ? (
                            <Text className="mt-2 text-xs font-semibold" style={{ color: typeColor }}>
                              {repeatMode === 'installments'
                                ? `Parcelado em ${repeatCount}x de ${numberToCurrencyMaskBRL(
                                    Number((parsedAmount / Number(repeatCount)).toFixed(2))
                                  )}`
                                : `${repeatMode === 'weekly' ? 'Semanal' : 'Mensal'}: ${repeatCount}x de ${numberToCurrencyMaskBRL(
                                    parsedAmount
                                  )}`}
                            </Text>
                          ) : null}
                        </>
                      ) : null}
                    </View>
                  ) : null}

                  <View>
                    <Text className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                      Observações
                    </Text>
                    <TextInput
                      value={notes}
                      onChangeText={setNotes}
                      placeholder="Adicione uma observação..."
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel="Observações do lançamento"
                      multiline
                      maxLength={500}
                      className="min-h-20 rounded-xl border border-slate-200 px-3 py-3 text-sm text-slate-900 dark:border-slate-700 dark:text-slate-100"
                    />
                  </View>
                </Animated.View>
              ) : null}

              {isEditing ? (
                <Pressable
                  onPress={confirmDelete}
                  disabled={isSaving}
                  className="mb-3 items-center rounded-2xl border border-expense/30 py-3.5 active:opacity-70"
                >
                  <Text className="text-sm font-bold text-expense">Excluir lançamento</Text>
                </Pressable>
              ) : null}
            </CalculatorScrollView>
            <View
              className="border-t px-5 pb-3 pt-3"
              style={{ borderColor: colors.border, backgroundColor: colors.background }}
            >
              <Pressable
                onPress={() => void validateAndSave()}
                disabled={isSaving}
                accessibilityRole="button"
                className="flex-row items-center justify-center gap-2 rounded-2xl py-4 active:opacity-80"
                style={{ backgroundColor: typeColor, opacity: isSaving ? 0.7 : 1 }}
              >
                <Check size={19} color="#FFFFFF" strokeWidth={2.5} />
                <Text className="text-base font-extrabold text-white">
                  {isSaving
                    ? 'Salvando...'
                    : isEditing
                      ? 'Salvar alterações'
                      : `Salvar ${
                          type === 'income'
                            ? 'receita'
                            : type === 'expense'
                              ? 'despesa'
                              : type === 'card_expense'
                                ? 'despesa no cartão'
                                : 'transferência'
                        }`}
                </Text>
              </Pressable>
            </View>
            {pickerSheet ? (
              <View
                pointerEvents="box-none"
                style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', zIndex: 60 }]}
              >
                <Pressable
                  onPress={() => setPickerSheet(null)}
                  accessibilityLabel="Fechar seletor"
                  style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)' }]}
                />
                <Animated.View
                  entering={SlideInDown.duration(220)}
                  className="max-h-[78%] rounded-t-3xl px-5 pb-6 pt-3"
                  style={{ backgroundColor: colors.background }}
                >
                  <View className="mb-3 items-center">
                    <View className="h-1.5 w-12 rounded-full bg-slate-300 dark:bg-slate-600" />
                  </View>
                  <View className="mb-4 flex-row items-center justify-between">
                    <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                      {pickerSheet === 'category'
                        ? 'Selecionar categoria'
                        : pickerSheet === 'card'
                          ? 'Selecionar cartão'
                          : 'Selecionar conta'}
                    </Text>
                    <Pressable
                      onPress={() => setPickerSheet(null)}
                      accessibilityLabel="Fechar seletor"
                      className="h-9 w-9 items-center justify-center rounded-full"
                      style={{ backgroundColor: colors.card }}
                    >
                      <X size={18} color={colors.textMuted} />
                    </Pressable>
                  </View>
                  <ScrollView showsVerticalScrollIndicator={false}>
                    {pickerSheet === 'category' ? (
                      <>
                        <Pressable
                          onPress={() => selectPickerOption('__none__')}
                          accessibilityRole="button"
                          className="mb-2 min-h-14 flex-row items-center rounded-2xl px-3"
                          style={{ backgroundColor: colors.card }}
                        >
                          <View className="h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: colors.background }}>
                            <TagIcon size={19} color={colors.textMuted} />
                          </View>
                          <Text className="ml-3 flex-1 text-sm font-semibold" style={{ color: colors.text }}>
                            Sem categoria
                          </Text>
                          {categoryId === null ? <Check size={18} color={typeColor} /> : null}
                        </Pressable>
                        {categories.map((category) => {
                          const Icon = getCategoryIcon(category.icon);
                          const selected = category.id === categoryId;
                          return (
                            <Pressable
                              key={category.id}
                              onPress={() => selectPickerOption(category.id)}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              className="mb-2 min-h-14 flex-row items-center rounded-2xl px-3"
                              style={{ backgroundColor: colors.card }}
                            >
                              <View
                                className="h-10 w-10 items-center justify-center rounded-full"
                                style={{ backgroundColor: `${category.color}20` }}
                              >
                                <Icon size={19} color={category.color} />
                              </View>
                              <Text className="ml-3 flex-1 text-sm font-semibold" style={{ color: colors.text }}>
                                {category.name}
                              </Text>
                              {selected ? <Check size={18} color={typeColor} /> : null}
                            </Pressable>
                          );
                        })}
                      </>
                    ) : pickerSheet === 'card' ? (
                      activeCards.map((card) => (
                        <Pressable
                          key={card.id}
                          onPress={() => selectPickerOption(card.id)}
                          accessibilityRole="button"
                          className="mb-2 min-h-14 flex-row items-center rounded-2xl px-3"
                          style={{ backgroundColor: colors.card }}
                        >
                          <View className="h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: card.color }}>
                            <CreditCard size={19} color="#FFFFFF" />
                          </View>
                          <View className="ml-3 flex-1">
                            <Text className="text-sm font-semibold" style={{ color: colors.text }}>{card.name}</Text>
                            <Text className="text-xs" style={{ color: colors.textMuted }}>{card.brand || 'Cartão'}</Text>
                          </View>
                          {card.id === selectedCardId ? <Check size={18} color={typeColor} /> : null}
                        </Pressable>
                      ))
                    ) : (
                      activeAccounts.map((account) => (
                        <Pressable
                          key={account.id}
                          onPress={() => selectPickerOption(account.id)}
                          accessibilityRole="button"
                          className="mb-2 min-h-14 flex-row items-center rounded-2xl px-3"
                          style={{ backgroundColor: colors.card }}
                        >
                          <BankBadge
                            bankPreset={account.bank_code}
                            fallbackColor={account.color}
                            size="md"
                            shape="circle"
                          />
                          <Text className="ml-3 flex-1 text-sm font-semibold" style={{ color: colors.text }}>
                            {account.name}
                          </Text>
                          {(pickerSheet === 'destination' ? destinationAccountId : accountId) === account.id
                            ? <Check size={18} color={typeColor} />
                            : null}
                        </Pressable>
                      ))
                    )}
                    {pickerSheet === 'card' && activeCards.length === 0 ? (
                      <Text className="py-6 text-center text-sm" style={{ color: colors.textMuted }}>
                        Nenhum cartão ativo. Cadastre um cartão para continuar.
                      </Text>
                    ) : null}
                    {(pickerSheet === 'account' || pickerSheet === 'destination') && activeAccounts.length === 0 ? (
                      <Text className="py-6 text-center text-sm" style={{ color: colors.textMuted }}>
                        Nenhuma conta cadastrada.
                      </Text>
                    ) : null}
                  </ScrollView>
                </Animated.View>
              </View>
            ) : null}
          </SafeAreaView>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

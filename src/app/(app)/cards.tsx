import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  CreditCard as CreditCardIcon,
  Pencil,
  Plus,
  Receipt,
  ShoppingBag,
  Trash2,
  Undo2,
  X,
} from 'lucide-react-native';
import { useOnDataChanged } from '@/services/dataRefresh';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
// ATENÇÃO: ajuste o caminho/API abaixo se o seu hook tiver outro formato (ver observações na resposta).
import { useTransactionModal } from '@/components/transactions/TransactionModalProvider';
import {
  createCardRefund,
  createCreditCard,
  deleteCardExpense,
  deleteCreditCard,
  getAccountsByUser,
  getCreditCardInvoicesAndItems,
  getCreditCardsByUser,
  payCreditCardInvoice,
  updateCreditCard,
  type CreditCardInvoiceWithItems,
  type EnrichedCreditCardTransaction,
} from '@/services/supabaseRepository';
import type { Account, CreditCard } from '@/types/database';

type Invoice = CreditCardInvoiceWithItems['invoice'];
type CardTransaction = EnrichedCreditCardTransaction;
type CardView = CreditCard & { invoices: Array<Invoice & { items: CardTransaction[] }> };

type CardForm = {
  name: string;
  creditLimit: number;
  closingDay: string;
  dueDay: string;
  color: string;
  defaultAccountId: string | null;
};

const CARD_COLORS = [
  '#820AD1', '#FF7A00', '#0038A8', '#CC092F',
  '#111111', '#059669', '#2563EB', '#D97706',
];

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

const firstParam = (value?: string | string[]): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const currentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const monthKey = (value: string) => value.slice(0, 7);

const todayISO = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** Valida formato AAAA-MM-DD e existência real no calendário (ex.: rejeita 2026-02-31). */
const isValidISODate = (value: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2200) return false;
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
};

const formatCurrency = (value: number) =>
  Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Número -> "1.234,56" (sem símbolo), usado como máscara do input. */
const formatCurrencyMask = (value: number) =>
  Number(value || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatMonthLabel = (key: string) => {
  const [year, month] = key.split('-').map(Number);
  if (!year || !month || month < 1 || month > 12) return key;
  const label = new Date(year, month - 1, 1).toLocaleDateString('pt-BR', {
    month: 'short',
    year: 'numeric',
  });
  return label.charAt(0).toUpperCase() + label.slice(1).replace('.', '');
};

const formatDate = (date: string) => {
  const [year, month, day] = date.split('-');
  return year && month && day ? `${day}/${month}/${year}` : date;
};

const invoiceStatus = (invoice: Invoice, primary: string) => {
  const { status } = invoice;
  if (status === 'paid') return { label: 'Paga', color: '#10B981', background: '#10B98120' };
  if (Number(invoice.paid_amount) > 0) {
    return { label: 'Parcialmente paga', color: '#F59E0B', background: '#F59E0B20' };
  }
  if (status === 'closed') return { label: 'Fechada', color: '#EF4444', background: '#EF444420' };
  return { label: 'Aberta', color: primary, background: `${primary}20` };
};

const initialCardForm = (accountId: string | null = null): CardForm => ({
  name: '',
  creditLimit: 0,
  closingDay: '10',
  dueDay: '17',
  color: CARD_COLORS[0],
  defaultAccountId: accountId,
});

// -----------------------------------------------------------------------------
// Componentes auxiliares
// -----------------------------------------------------------------------------

/**
 * Input monetário com máscara BRL: cada dígito digitado entra pela direita (centavos),
 * então a vírgula nunca é apagada. O valor trafega como número (reais).
 */
function CurrencyInput({
  value,
  onChange,
  style,
  placeholderTextColor,
  accessibilityLabel,
}: {
  value: number;
  onChange: (value: number) => void;
  style: StyleProp<TextStyle>;
  placeholderTextColor: string;
  accessibilityLabel?: string;
}) {
  return (
    <TextInput
      value={value > 0 ? formatCurrencyMask(value) : ''}
      onChangeText={(text) => {
        const digits = text.replace(/\D/g, '').slice(0, 12);
        onChange(digits ? Number(digits) / 100 : 0);
      }}
      keyboardType="number-pad"
      placeholder="0,00"
      placeholderTextColor={placeholderTextColor}
      accessibilityLabel={accessibilityLabel}
      style={style}
    />
  );
}

function BottomSheetModal({
  visible,
  title,
  onClose,
  backgroundColor,
  textColor,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  backgroundColor: string;
  textColor: string;
  children: React.ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar" />
        <View style={[styles.modal, { backgroundColor }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: textColor }]}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityLabel="Fechar">
              <X size={24} color={textColor} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Tela
// -----------------------------------------------------------------------------

export default function CardsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    cardId?: string | string[];
    openInvoices?: string | string[];
  }>();
  const requestedCardId = firstParam(params.cardId);
  const openInvoices = ['1', 'true'].includes(firstParam(params.openInvoices) ?? '');

  const { user } = useAuth();
  const { colors, isDark } = useAppTheme();
  const { openTransactionModal } = useTransactionModal();

  const [cards, setCards] = useState<CardView[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [cardModalVisible, setCardModalVisible] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCard | null>(null);
  const [cardForm, setCardForm] = useState<CardForm>(initialCardForm());
  const [savingCard, setSavingCard] = useState(false);

  const [payModalVisible, setPayModalVisible] = useState(false);
  const [payAccountId, setPayAccountId] = useState('');
  const [payAmount, setPayAmount] = useState(0);
  const [payDate, setPayDate] = useState(todayISO());
  const [payingInvoice, setPayingInvoice] = useState(false);

  const [refundModalVisible, setRefundModalVisible] = useState(false);
  const [refundDescription, setRefundDescription] = useState('');
  const [refundAmount, setRefundAmount] = useState(0);
  const [refundDate, setRefundDate] = useState(todayISO());
  const [savingRefund, setSavingRefund] = useState(false);

  const scrollRef = useRef<ScrollView>(null);
  const invoicePanelYRef = useRef(0);
  const appliedParamRef = useRef<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user?.id) {
      setCards([]);
      setAccounts([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      const [loadedCards, loadedAccounts] = await Promise.all([
        getCreditCardsByUser(user.id),
        getAccountsByUser(user.id),
      ]);
      const detailedCards: CardView[] = await Promise.all(
        loadedCards.map(async (card) => {
          const invoices = await getCreditCardInvoicesAndItems(user.id, card.id);
          return {
            ...card,
            invoices: invoices.map(({ invoice, items }) => ({ ...invoice, items })),
          };
        })
      );

      setCards(detailedCards);
      setAccounts(loadedAccounts);
      setSelectedCardId((previous) => {
        if (previous && detailedCards.some((card) => card.id === previous)) return previous;
        return detailedCards[0]?.id ?? null;
      });
    } catch (error) {
      console.error('Erro ao carregar cartões:', error);
      Alert.alert('Erro', 'Não foi possível carregar os cartões e suas faturas.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useOnDataChanged(() => {
    void loadData();
  });

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadData();
  }, [loadData]);

  // Deep link vindo da Home / Contas: seleciona o cartão (e, opcionalmente, a fatura pendente).
  useEffect(() => {
    if (!requestedCardId || cards.length === 0) return;
    const key = `${requestedCardId}|${openInvoices}`;
    if (appliedParamRef.current === key) return;
    const target = cards.find((card) => card.id === requestedCardId);
    if (!target) return;

    appliedParamRef.current = key;
    setSelectedCardId(target.id);

    if (openInvoices && target.invoices.length > 0) {
      const unpaidOldestFirst = [...target.invoices]
        .filter((invoice) => invoice.status !== 'paid')
        .sort((a, b) => a.reference_month.localeCompare(b.reference_month));
      const current = target.invoices.find(
        (invoice) => monthKey(invoice.reference_month) === currentMonthKey()
      );
      const chosen = unpaidOldestFirst[0] ?? current ?? target.invoices[0];
      setSelectedMonth(monthKey(chosen.reference_month));
      setTimeout(() => {
        scrollRef.current?.scrollTo({ y: Math.max(0, invoicePanelYRef.current - 8), animated: true });
      }, 350);
    }
  }, [cards, requestedCardId, openInvoices]);

  const selectedCard = useMemo(
    () => cards.find((card) => card.id === selectedCardId) ?? cards[0] ?? null,
    [cards, selectedCardId]
  );

  useEffect(() => {
    if (!selectedCard) return;
    if (selectedCard.invoices.length === 0) {
      setSelectedMonth(currentMonthKey());
      return;
    }
    if (!selectedCard.invoices.some((invoice) => monthKey(invoice.reference_month) === selectedMonth)) {
      const current = selectedCard.invoices.find(
        (invoice) => monthKey(invoice.reference_month) === currentMonthKey()
      );
      const unpaid = selectedCard.invoices.find((invoice) => invoice.status !== 'paid');
      const fallback = selectedCard.invoices[0];
      setSelectedMonth(monthKey((current ?? unpaid ?? fallback).reference_month));
    }
  }, [selectedCard, selectedMonth]);

  const activeInvoice = useMemo(
    () =>
      selectedCard?.invoices.find((invoice) => monthKey(invoice.reference_month) === selectedMonth) ??
      null,
    [selectedCard, selectedMonth]
  );

  const activeInvoiceRemaining = activeInvoice
    ? Math.max(0, Number(activeInvoice.total_amount) - Number(activeInvoice.paid_amount))
    : 0;

  const cardMetrics = useMemo(() => {
    if (!selectedCard) return { used: 0, available: 0, percent: 0 };
    const used = selectedCard.invoices.reduce((total, invoice) => {
      if (invoice.status === 'paid') return total;
      return total + Math.max(0, Number(invoice.total_amount) - Number(invoice.paid_amount));
    }, 0);
    const limit = Number(selectedCard.credit_limit || 0);
    return {
      used,
      available: Math.max(0, limit - used),
      percent: limit > 0 ? Math.min(100, (used / limit) * 100) : 0,
    };
  }, [selectedCard]);

  // --------------------------- Cartão (criar/editar/excluir) -------------------

  const openCreateCard = () => {
    setEditingCard(null);
    setCardForm(initialCardForm(accounts[0]?.id ?? null));
    setCardModalVisible(true);
  };

  const openEditCard = (card: CreditCard) => {
    setEditingCard(card);
    setCardForm({
      name: card.name,
      creditLimit: Number(card.credit_limit || 0),
      closingDay: String(card.closing_day),
      dueDay: String(card.due_day),
      color: card.color || CARD_COLORS[0],
      defaultAccountId: card.account_id ?? null,
    });
    setCardModalVisible(true);
  };

  const saveCard = async () => {
    if (!user?.id || savingCard) return;
    if (!cardForm.name.trim()) {
      Alert.alert('Atenção', 'Informe o nome do cartão.');
      return;
    }
    const closingDay = Math.min(31, Math.max(1, parseInt(cardForm.closingDay, 10) || 10));
    const dueDay = Math.min(31, Math.max(1, parseInt(cardForm.dueDay, 10) || 17));
    setSavingCard(true);
    try {
      const input = {
        name: cardForm.name.trim(),
        brand: editingCard?.brand ?? 'Outro',
        lastFourDigits: editingCard?.last_four_digits ?? null,
        color: cardForm.color,
        creditLimit: cardForm.creditLimit,
        closingDay,
        dueDay,
        accountId: cardForm.defaultAccountId,
      };
      if (editingCard) {
        await updateCreditCard({ id: editingCard.id, userId: user.id, ...input });
      } else {
        const created = await createCreditCard({ userId: user.id, ...input });
        setSelectedCardId(created.id);
      }
      setCardModalVisible(false);
      await loadData();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível salvar o cartão.';
      Alert.alert('Erro', message);
    } finally {
      setSavingCard(false);
    }
  };

  const deleteCard = (card: CreditCard) => {
    if (!user?.id) return;
    Alert.alert(
      'Excluir cartão',
      `Deseja excluir o cartão "${card.name}" e suas faturas? Esta ação não pode ser desfeita.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteCreditCard(card.id, user.id);
              await loadData();
            } catch (error) {
              const message =
                error instanceof Error ? error.message : 'Não foi possível excluir o cartão.';
              Alert.alert('Erro', message);
            }
          },
        },
      ]
    );
  };

  // --------------------------- Pagamento de fatura ----------------------------

  const openPayModal = () => {
    if (!selectedCard || !activeInvoice) return;
    if (accounts.length === 0) {
      Alert.alert('Nenhuma conta cadastrada', 'Cadastre uma conta antes de pagar a fatura.');
      return;
    }
    const defaultId = selectedCard.account_id;
    setPayAccountId(
      defaultId && accounts.some((account) => account.id === defaultId) ? defaultId : accounts[0].id
    );
    setPayAmount(Number(activeInvoiceRemaining.toFixed(2)));
    setPayDate(todayISO());
    setPayModalVisible(true);
  };

  const confirmPayment = async () => {
    if (!user?.id || !activeInvoice || payingInvoice) return;
    if (!payAccountId) {
      Alert.alert('Atenção', 'Selecione a conta de origem.');
      return;
    }
    if (payAmount <= 0 || payAmount > activeInvoiceRemaining + 0.001) {
      Alert.alert('Atenção', 'Informe um valor maior que zero e não superior ao saldo da fatura.');
      return;
    }
    const date = payDate.trim();
    if (!isValidISODate(date)) {
      Alert.alert('Data inválida', 'Informe uma data real no formato AAAA-MM-DD.');
      return;
    }
    setPayingInvoice(true);
    try {
      await payCreditCardInvoice({
        userId: user.id,
        invoiceId: activeInvoice.id,
        accountId: payAccountId,
        amount: payAmount,
        paymentDate: date,
      });
      setPayModalVisible(false);
      await loadData();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Não foi possível registrar o pagamento.';
      Alert.alert('Erro', message);
    } finally {
      setPayingInvoice(false);
    }
  };

  // --------------------------- Estorno ----------------------------------------

  const openRefundModal = () => {
    if (!selectedCard) return;
    setRefundDescription('');
    setRefundAmount(0);
    setRefundDate(todayISO());
    setRefundModalVisible(true);
  };

  const confirmRefund = async () => {
    if (!user?.id || !selectedCard || savingRefund) return;
    if (!refundDescription.trim() || refundAmount <= 0) {
      Alert.alert('Atenção', 'Informe a descrição e um valor de estorno maior que zero.');
      return;
    }
    const date = refundDate.trim();
    if (!isValidISODate(date)) {
      Alert.alert('Data inválida', 'Informe uma data real no formato AAAA-MM-DD.');
      return;
    }
    setSavingRefund(true);
    try {
      await createCardRefund({
        userId: user.id,
        creditCardId: selectedCard.id,
        invoiceReferenceMonth: activeInvoice?.reference_month,
        description: refundDescription.trim(),
        amount: refundAmount,
        purchaseDate: date,
      });
      setRefundModalVisible(false);
      await loadData();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Não foi possível registrar o estorno.';
      Alert.alert('Erro', message);
    } finally {
      setSavingRefund(false);
    }
  };

  // --------------------------- Lançamentos ------------------------------------

  const openNewPurchase = () => {
    if (!selectedCard) return;
    openTransactionModal({
      type: 'card_expense',
      cardId: selectedCard.id,
      onSaved: loadData,
    });
  };

  const editItem = (item: CardTransaction) => {
    if (activeInvoice?.status === 'paid') {
      Alert.alert('Fatura paga', 'Não é possível editar lançamentos de uma fatura quitada.');
      return;
    }
    openTransactionModal({
      type: 'card_expense',
      cardId: selectedCard?.id,
      cardTransaction: item,
      onSaved: loadData,
    });
  };

  const deleteItem = (item: CardTransaction) => {
    if (!user?.id) return;
    if (activeInvoice?.status === 'paid') {
      Alert.alert('Fatura paga', 'Não é possível excluir lançamentos de uma fatura quitada.');
      return;
    }
    Alert.alert(
      'Excluir lançamento',
      `Deseja excluir "${item.description}"${item.installment_total > 1 ? ' e as parcelas vinculadas' : ''}?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteCardExpense(item.id, user.id, item.installment_total > 1);
              await loadData();
            } catch (error) {
              const message =
                error instanceof Error ? error.message : 'Não foi possível excluir o lançamento.';
              Alert.alert('Erro', message);
            }
          },
        },
      ]
    );
  };

  const status = activeInvoice ? invoiceStatus(activeInvoice, colors.primary) : null;
  const inputStyle = [
    styles.input,
    { color: colors.text, backgroundColor: colors.background, borderColor: colors.border },
  ];

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityLabel="Voltar"
          style={[styles.iconButton, { backgroundColor: colors.card }]}
        >
          <ArrowLeft size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Cartões de Crédito</Text>
        <TouchableOpacity
          onPress={openCreateCard}
          accessibilityLabel="Novo cartão"
          style={[styles.iconButton, { backgroundColor: colors.primary }]}
        >
          <Plus size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >
        {cards.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <CreditCardIcon size={46} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>Nenhum cartão cadastrado</Text>
            <Text style={[styles.mutedText, { color: colors.textMuted }]}>
              Adicione um cartão para acompanhar limites, faturas, pagamentos e estornos.
            </Text>
            <TouchableOpacity
              onPress={openCreateCard}
              style={[styles.primaryButton, { backgroundColor: colors.primary }]}
            >
              <Plus size={19} color="#FFFFFF" />
              <Text style={styles.buttonText}>Novo cartão</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.cardsRow}
            >
              {cards.map((card) => {
                const selected = card.id === selectedCard?.id;
                return (
                  <TouchableOpacity
                    key={card.id}
                    onPress={() => setSelectedCardId(card.id)}
                    style={[
                      styles.creditCard,
                      {
                        backgroundColor: card.color || CARD_COLORS[0],
                        borderWidth: selected ? 3 : 0,
                        borderColor: isDark ? '#FFFFFF' : '#111827',
                      },
                    ]}
                  >
                    <View style={styles.cardTop}>
                      <View style={styles.cardNameRow}>
                        <CreditCardIcon size={21} color="#FFFFFF" />
                        <Text style={styles.cardName} numberOfLines={1}>
                          {card.name}
                        </Text>
                      </View>
                      <View style={styles.actionsRow}>
                        <TouchableOpacity
                          onPress={() => openEditCard(card)}
                          hitSlop={8}
                          accessibilityLabel={`Editar cartão ${card.name}`}
                        >
                          <Pencil size={17} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => deleteCard(card)}
                          hitSlop={8}
                          accessibilityLabel={`Excluir cartão ${card.name}`}
                        >
                          <Trash2 size={17} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                    </View>
                    <View style={styles.cardBottom}>
                      <View>
                        <Text style={styles.cardLabel}>Limite total</Text>
                        <Text style={styles.cardLimit}>{formatCurrency(card.credit_limit)}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.cardLabel}>
                          Fecha dia {String(card.closing_day).padStart(2, '0')}
                        </Text>
                        <Text style={styles.cardLabel}>
                          Vence dia {String(card.due_day).padStart(2, '0')}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {selectedCard && (
              <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.betweenRow}>
                  <View>
                    <Text style={[styles.smallLabel, { color: colors.textMuted }]}>Limite utilizado</Text>
                    <Text style={[styles.metric, { color: colors.text }]}>
                      {formatCurrency(cardMetrics.used)}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.smallLabel, { color: colors.textMuted }]}>Limite disponível</Text>
                    <Text style={[styles.metric, { color: '#10B981' }]}>
                      {formatCurrency(cardMetrics.available)}
                    </Text>
                  </View>
                </View>
                <View
                  style={[styles.progressTrack, { backgroundColor: isDark ? '#374151' : '#E5E7EB' }]}
                >
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${cardMetrics.percent}%`,
                        backgroundColor:
                          cardMetrics.percent > 85 ? '#EF4444' : selectedCard.color || colors.primary,
                      },
                    ]}
                  />
                </View>
              </View>
            )}

            {selectedCard && selectedCard.invoices.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.monthsRow}
              >
                {selectedCard.invoices.map((invoice) => {
                  const active = monthKey(invoice.reference_month) === selectedMonth;
                  const accent = selectedCard.color || colors.primary;
                  return (
                    <TouchableOpacity
                      key={invoice.id}
                      onPress={() => setSelectedMonth(monthKey(invoice.reference_month))}
                      style={[
                        styles.monthChip,
                        {
                          backgroundColor: active ? accent : colors.card,
                          borderColor: active ? accent : colors.border,
                        },
                      ]}
                    >
                      <Text style={{ color: active ? '#FFFFFF' : colors.text, fontWeight: '600' }}>
                        {formatMonthLabel(invoice.reference_month)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {selectedCard && (
              <View
                onLayout={(event) => {
                  invoicePanelYRef.current = event.nativeEvent.layout.y;
                }}
                style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={styles.betweenRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.smallLabel, { color: colors.textMuted }]}>
                      Fatura de {formatMonthLabel(selectedMonth)}
                    </Text>
                    <Text style={[styles.invoiceAmount, { color: colors.text }]}>
                      {formatCurrency(activeInvoice?.total_amount ?? 0)}
                    </Text>
                  </View>
                  {status && (
                    <View style={[styles.statusBadge, { backgroundColor: status.background }]}>
                      <Text style={{ color: status.color, fontWeight: '700', fontSize: 12 }}>
                        {status.label}
                      </Text>
                    </View>
                  )}
                </View>
                {activeInvoice && Number(activeInvoice.paid_amount) > 0 && (
                  <View
                    style={[styles.paidInfo, { backgroundColor: colors.background, borderColor: colors.border }]}
                  >
                    <View style={styles.betweenRow}>
                      <Text style={{ color: colors.textMuted }}>Valor já pago</Text>
                      <Text style={{ color: '#10B981', fontWeight: '700' }}>
                        {formatCurrency(activeInvoice.paid_amount)}
                      </Text>
                    </View>
                    {activeInvoice.status !== 'paid' && (
                      <View style={[styles.betweenRow, { marginTop: 6 }]}>
                        <Text style={{ color: colors.textMuted }}>Saldo restante</Text>
                        <Text style={{ color: '#F59E0B', fontWeight: '700' }}>
                          {formatCurrency(activeInvoiceRemaining)}
                        </Text>
                      </View>
                    )}
                  </View>
                )}
                {activeInvoice?.due_date && (
                  <Text style={[styles.mutedText, { color: colors.textMuted, marginTop: 10 }]}>
                    Vencimento em {formatDate(activeInvoice.due_date)}
                  </Text>
                )}
                <View style={styles.actionButtons}>
                  {activeInvoice && activeInvoice.status !== 'paid' && activeInvoiceRemaining > 0 && (
                    <TouchableOpacity
                      onPress={openPayModal}
                      style={[styles.actionButton, { backgroundColor: '#10B981' }]}
                    >
                      <CheckCircle2 size={18} color="#FFFFFF" />
                      <Text style={styles.buttonText}>Pagar fatura</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={openRefundModal}
                    style={[
                      styles.actionButton,
                      {
                        backgroundColor: isDark ? '#374151' : '#F3F4F6',
                        borderWidth: 1,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Undo2 size={18} color={colors.text} />
                    <Text style={[styles.buttonText, { color: colors.text }]}>Registrar estorno</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {selectedCard && (
              <View style={styles.itemsSection}>
                <View style={[styles.betweenRow, { marginBottom: 10 }]}>
                  <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0 }]}>
                    Lançamentos ({activeInvoice?.items.length ?? 0})
                  </Text>
                  <TouchableOpacity
                    onPress={openNewPurchase}
                    accessibilityLabel="Registrar nova compra no cartão"
                    style={[styles.newPurchaseButton, { backgroundColor: colors.primary }]}
                  >
                    <Plus size={16} color="#FFFFFF" />
                    <Text style={styles.newPurchaseText}>Nova compra</Text>
                  </TouchableOpacity>
                </View>
                {!activeInvoice || activeInvoice.items.length === 0 ? (
                  <View
                    style={[styles.emptyItems, { backgroundColor: colors.card, borderColor: colors.border }]}
                  >
                    <Receipt size={30} color={colors.textMuted} />
                    <Text style={[styles.mutedText, { color: colors.textMuted }]}>
                      Nenhum lançamento nesta fatura.
                    </Text>
                  </View>
                ) : (
                  activeInvoice.items.map((item) => {
                    const refund = Number(item.amount) < 0;
                    const amount = Math.abs(Number(item.amount || 0));
                    const accent = selectedCard.color || colors.primary;
                    return (
                      <Pressable
                        key={item.id}
                        onPress={() => editItem(item)}
                        onLongPress={() => deleteItem(item)}
                        accessibilityLabel={`Editar lançamento ${item.description}`}
                        style={[styles.itemRow, { backgroundColor: colors.card, borderColor: colors.border }]}
                      >
                        <View
                          style={[
                            styles.itemIcon,
                            { backgroundColor: refund ? '#10B98120' : `${accent}20` },
                          ]}
                        >
                          {refund ? (
                            <Undo2 size={18} color="#10B981" />
                          ) : (
                            <ShoppingBag size={18} color={accent} />
                          )}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.itemDescription, { color: colors.text }]} numberOfLines={1}>
                            {item.description}
                          </Text>
                          <Text style={[styles.smallLabel, { color: colors.textMuted }]}>
                            {formatDate(item.purchase_date)}
                            {!refund && item.installment_total > 1
                              ? ` · Parcela ${item.installment_number}/${item.installment_total}`
                              : ''}
                            {refund ? ' · Estorno' : ''}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={{ color: refund ? '#10B981' : colors.text, fontWeight: '700' }}>
                            {refund ? '- ' : ''}
                            {formatCurrency(amount)}
                          </Text>
                          {activeInvoice.status !== 'paid' && (
                            <TouchableOpacity
                              onPress={() => deleteItem(item)}
                              hitSlop={8}
                              accessibilityLabel={`Excluir lançamento ${item.description}`}
                              style={{ marginTop: 5 }}
                            >
                              <Trash2 size={15} color={colors.textMuted} />
                            </TouchableOpacity>
                          )}
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Modal: criar/editar cartão */}
      <BottomSheetModal
        visible={cardModalVisible}
        title={editingCard ? 'Editar cartão' : 'Novo cartão'}
        onClose={() => setCardModalVisible(false)}
        backgroundColor={colors.card}
        textColor={colors.text}
      >
        <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Nome do cartão</Text>
        <TextInput
          value={cardForm.name}
          onChangeText={(name) => setCardForm((form) => ({ ...form, name }))}
          placeholder="Ex.: Nubank, Inter, Itaú"
          placeholderTextColor={colors.textMuted}
          style={inputStyle}
        />
        <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Limite de crédito (R$)</Text>
        <CurrencyInput
          value={cardForm.creditLimit}
          onChange={(creditLimit) => setCardForm((form) => ({ ...form, creditLimit }))}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Limite de crédito"
          style={inputStyle}
        />
        <View style={styles.twoColumns}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Dia de fechamento</Text>
            <TextInput
              value={cardForm.closingDay}
              onChangeText={(closingDay) =>
                setCardForm((form) => ({ ...form, closingDay: closingDay.replace(/\D/g, '') }))
              }
              keyboardType="number-pad"
              maxLength={2}
              style={inputStyle}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Dia de vencimento</Text>
            <TextInput
              value={cardForm.dueDay}
              onChangeText={(dueDay) =>
                setCardForm((form) => ({ ...form, dueDay: dueDay.replace(/\D/g, '') }))
              }
              keyboardType="number-pad"
              maxLength={2}
              style={inputStyle}
            />
          </View>
        </View>
        {accounts.length > 0 && (
          <>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
              Conta padrão para pagamento
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsRow}
              keyboardShouldPersistTaps="handled"
            >
              {accounts.map((account) => {
                const active = cardForm.defaultAccountId === account.id;
                return (
                  <TouchableOpacity
                    key={account.id}
                    onPress={() => setCardForm((form) => ({ ...form, defaultAccountId: account.id }))}
                    style={[
                      styles.accountChip,
                      {
                        backgroundColor: active ? colors.primary : colors.background,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? '#FFFFFF' : colors.text, fontWeight: '600' }}>
                      {account.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </>
        )}
        <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Cor do cartão</Text>
        <View style={styles.colorsRow}>
          {CARD_COLORS.map((color) => (
            <TouchableOpacity
              key={color}
              onPress={() => setCardForm((form) => ({ ...form, color }))}
              accessibilityLabel={`Selecionar cor ${color}`}
              style={[
                styles.colorDot,
                {
                  backgroundColor: color,
                  borderWidth: cardForm.color === color ? 3 : 0,
                  borderColor: '#FFFFFF',
                },
              ]}
            >
              {cardForm.color === color && <Check size={17} color="#FFFFFF" />}
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity
          onPress={saveCard}
          disabled={savingCard}
          style={[styles.submitButton, { backgroundColor: colors.primary }]}
        >
          {savingCard ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Salvar cartão</Text>
          )}
        </TouchableOpacity>
      </BottomSheetModal>

      {/* Modal: pagar fatura */}
      <BottomSheetModal
        visible={payModalVisible}
        title="Pagar fatura"
        onClose={() => setPayModalVisible(false)}
        backgroundColor={colors.card}
        textColor={colors.text}
      >
        <Text style={[styles.mutedText, { color: colors.textMuted }]}>
          Saldo restante: {formatCurrency(activeInvoiceRemaining)}
        </Text>
        <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Valor a pagar (R$)</Text>
        <CurrencyInput
          value={payAmount}
          onChange={setPayAmount}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Valor a pagar"
          style={inputStyle}
        />
        <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Conta de origem</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
          keyboardShouldPersistTaps="handled"
        >
          {accounts.map((account) => {
            const active = payAccountId === account.id;
            return (
              <TouchableOpacity
                key={account.id}
                onPress={() => setPayAccountId(account.id)}
                style={[
                  styles.accountChip,
                  {
                    backgroundColor: active ? '#10B981' : colors.background,
                    borderColor: active ? '#10B981' : colors.border,
                  },
                ]}
              >
                <Text style={{ color: active ? '#FFFFFF' : colors.text, fontWeight: '600' }}>
                  {account.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
          Data do pagamento (AAAA-MM-DD)
        </Text>
        <TextInput
          value={payDate}
          onChangeText={(value) => setPayDate(value.replace(/[^\d-]/g, '').slice(0, 10))}
          placeholder="AAAA-MM-DD"
          placeholderTextColor={colors.textMuted}
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          style={inputStyle}
        />
        <TouchableOpacity
          onPress={confirmPayment}
          disabled={payingInvoice}
          style={[styles.submitButton, { backgroundColor: '#10B981' }]}
        >
          {payingInvoice ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Confirmar pagamento</Text>
          )}
        </TouchableOpacity>
      </BottomSheetModal>

      {/* Modal: registrar estorno */}
      <BottomSheetModal
        visible={refundModalVisible}
        title="Registrar estorno"
        onClose={() => setRefundModalVisible(false)}
        backgroundColor={colors.card}
        textColor={colors.text}
      >
        <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Descrição</Text>
        <TextInput
          value={refundDescription}
          onChangeText={setRefundDescription}
          placeholder="Ex.: Estorno de compra"
          placeholderTextColor={colors.textMuted}
          style={inputStyle}
        />
        <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Valor do estorno (R$)</Text>
        <CurrencyInput
          value={refundAmount}
          onChange={setRefundAmount}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Valor do estorno"
          style={inputStyle}
        />
        <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
          Data do estorno (AAAA-MM-DD)
        </Text>
        <TextInput
          value={refundDate}
          onChangeText={(value) => setRefundDate(value.replace(/[^\d-]/g, '').slice(0, 10))}
          placeholder="AAAA-MM-DD"
          placeholderTextColor={colors.textMuted}
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          style={inputStyle}
        />
        <TouchableOpacity
          onPress={confirmRefund}
          disabled={savingRefund}
          style={[styles.submitButton, { backgroundColor: colors.primary }]}
        >
          {savingRefund ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Salvar estorno</Text>
          )}
        </TouchableOpacity>
      </BottomSheetModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  iconButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { paddingBottom: 32 },
  emptyCard: { margin: 16, padding: 26, borderRadius: 16, borderWidth: 1, alignItems: 'center' },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  mutedText: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 18,
  },
  buttonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  cardsRow: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, gap: 12 },
  creditCard: {
    width: 280,
    height: 156,
    borderRadius: 18,
    padding: 17,
    justifyContent: 'space-between',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8 },
      android: { elevation: 4 },
    }),
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  cardName: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', flex: 1 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginLeft: 8 },
  cardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  cardLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 3 },
  cardLimit: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginTop: 2 },
  panel: { marginHorizontal: 16, marginTop: 12, padding: 16, borderRadius: 15, borderWidth: 1 },
  betweenRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  smallLabel: { fontSize: 12 },
  metric: { fontSize: 16, fontWeight: '700', marginTop: 3 },
  progressTrack: { height: 8, borderRadius: 4, overflow: 'hidden', marginTop: 12 },
  progressFill: { height: '100%', borderRadius: 4 },
  monthsRow: { paddingHorizontal: 16, paddingVertical: 14, gap: 8 },
  monthChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  invoiceAmount: { fontSize: 26, fontWeight: '800', marginTop: 4 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
  paidInfo: { marginTop: 12, padding: 10, borderRadius: 10, borderWidth: 1 },
  actionButtons: { flexDirection: 'row', gap: 9, marginTop: 14 },
  actionButton: {
    flex: 1,
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRadius: 11,
  },
  itemsSection: { marginTop: 18, paddingHorizontal: 16 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 10 },
  newPurchaseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
  },
  newPurchaseText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  emptyItems: { padding: 22, borderRadius: 14, borderWidth: 1, alignItems: 'center', gap: 8 },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    borderRadius: 13,
    borderWidth: 1,
    marginBottom: 9,
    gap: 11,
  },
  itemIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  itemDescription: { fontSize: 14, fontWeight: '600', marginBottom: 4 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modal: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '90%' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  inputLabel: { fontSize: 13, fontWeight: '600', marginTop: 12, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15 },
  twoColumns: { flexDirection: 'row', gap: 12 },
  chipsRow: { flexDirection: 'row', gap: 8, paddingVertical: 5 },
  accountChip: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 11, borderWidth: 1 },
  colorsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 5 },
  colorDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  submitButton: {
    marginTop: 20,
    marginBottom: 8,
    paddingVertical: 14,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

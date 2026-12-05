import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  createCardRefundOffline,
  createCreditCardOffline,
  deleteCardExpenseOffline,
  deleteCreditCardOffline,
  getAccountsByUser,
  getCreditCardInvoicesAndItems,
  getCreditCardsByUser,
  payCreditCardInvoiceOffline,
  updateCreditCardOffline,
} from '@/database/sqlite';

type CreditCard = ReturnType<typeof getCreditCardsByUser>[number];
type Account = ReturnType<typeof getAccountsByUser>[number];
type CardDetails = ReturnType<typeof getCreditCardInvoicesAndItems>;
type InvoiceEntry = CardDetails['invoices'][number];
type Invoice = InvoiceEntry['invoice'];
type CardTransaction = InvoiceEntry['cardTransactions'][number];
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

const currentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const todayISO = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const parseAmount = (value: string) => {
  const normalized = value.trim().replace(/\./g, '').replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatCurrency = (value: number) =>
  Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const formatMonthLabel = (monthKey: string) => {
  const [year, month] = monthKey.split('-').map(Number);
  if (!year || !month || month < 1 || month > 12) return monthKey;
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

const invoiceStatus = (status: Invoice['status'], primary: string) => {
  if (status === 'paid') return { label: 'Paga', color: '#10B981', background: '#10B98120' };
  if (status === 'partial') return { label: 'Parcialmente paga', color: '#F59E0B', background: '#F59E0B20' };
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

export default function CardsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { colors, isDark } = useAppTheme();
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
  const [payAmountText, setPayAmountText] = useState('');
  const [payDate, setPayDate] = useState(todayISO());
  const [payingInvoice, setPayingInvoice] = useState(false);

  const [refundModalVisible, setRefundModalVisible] = useState(false);
  const [refundDescription, setRefundDescription] = useState('');
  const [refundAmountText, setRefundAmountText] = useState('');
  const [refundDate, setRefundDate] = useState(todayISO());
  const [savingRefund, setSavingRefund] = useState(false);

  const loadData = useCallback(() => {
    if (!user?.id) {
      setCards([]);
      setAccounts([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      const loadedCards = getCreditCardsByUser(user.id);
      const loadedAccounts = getAccountsByUser(user.id);
      const detailedCards: CardView[] = loadedCards.map((card) => {
        const details = getCreditCardInvoicesAndItems(card.id, user.id);
        return {
          ...details.card,
          invoices: details.invoices.map(({ invoice, cardTransactions }) => ({
            ...invoice,
            items: cardTransactions,
          })),
        };
      });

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
    loadData();
  }, [loadData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, [loadData]);

  const selectedCard = useMemo(
    () => cards.find((card) => card.id === selectedCardId) ?? cards[0] ?? null,
    [cards, selectedCardId],
  );

  useEffect(() => {
    if (!selectedCard) return;
    if (selectedCard.invoices.length === 0) {
      setSelectedMonth(currentMonthKey());
      return;
    }
    if (!selectedCard.invoices.some((invoice) => invoice.reference_month === selectedMonth)) {
      const current = selectedCard.invoices.find((invoice) => invoice.reference_month === currentMonthKey());
      const unpaid = selectedCard.invoices.find((invoice) => invoice.status !== 'paid');
      const fallback = selectedCard.invoices[0];
      setSelectedMonth((current ?? unpaid ?? fallback).reference_month);
    }
  }, [selectedCard, selectedMonth]);

  const activeInvoice = useMemo(
    () => selectedCard?.invoices.find((invoice) => invoice.reference_month === selectedMonth) ?? null,
    [selectedCard, selectedMonth],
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
      defaultAccountId: card.default_payment_account_id ?? null,
    });
    setCardModalVisible(true);
  };

  const saveCard = async () => {
    if (!user?.id) return;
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
        brand: 'other',
        color: cardForm.color,
        creditLimit: cardForm.creditLimit,
        closingDay,
        dueDay,
        defaultAccountId: cardForm.defaultAccountId,
      };
      if (editingCard) {
        updateCreditCardOffline(editingCard.id, user.id, input);
      } else {
        const created = createCreditCardOffline({ userId: user.id, ...input });
        setSelectedCardId(created.id);
      }
      setCardModalVisible(false);
      loadData();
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
          onPress: () => {
            try {
              deleteCreditCardOffline(card.id, user.id);
              loadData();
            } catch (error) {
              const message = error instanceof Error ? error.message : 'Não foi possível excluir o cartão.';
              Alert.alert('Erro', message);
            }
          },
        },
      ],
    );
  };

  const openPayModal = () => {
    if (!selectedCard || !activeInvoice) return;
    if (accounts.length === 0) {
      Alert.alert('Nenhuma conta cadastrada', 'Cadastre uma conta antes de pagar a fatura.');
      return;
    }
    const defaultId = selectedCard.default_payment_account_id;
    setPayAccountId(defaultId && accounts.some((account) => account.id === defaultId) ? defaultId : accounts[0].id);
    setPayAmountText(activeInvoiceRemaining.toFixed(2).replace('.', ','));
    setPayDate(todayISO());
    setPayModalVisible(true);
  };

  const confirmPayment = () => {
    if (!user?.id || !activeInvoice) return;
    const amount = parseAmount(payAmountText);
    if (!payAccountId) {
      Alert.alert('Atenção', 'Selecione a conta de origem.');
      return;
    }
    if (amount <= 0 || amount > activeInvoiceRemaining + 0.001) {
      Alert.alert('Atenção', 'Informe um valor maior que zero e não superior ao saldo da fatura.');
      return;
    }
    setPayingInvoice(true);
    try {
      payCreditCardInvoiceOffline(activeInvoice.id, user.id, payAccountId, payDate, amount);
      setPayModalVisible(false);
      loadData();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível registrar o pagamento.';
      Alert.alert('Erro', message);
    } finally {
      setPayingInvoice(false);
    }
  };

  const openRefundModal = () => {
    if (!selectedCard) return;
    setRefundDescription('');
    setRefundAmountText('');
    setRefundDate(todayISO());
    setRefundModalVisible(true);
  };

  const confirmRefund = () => {
    if (!user?.id || !selectedCard) return;
    const amount = parseAmount(refundAmountText);
    if (!refundDescription.trim() || amount <= 0) {
      Alert.alert('Atenção', 'Informe a descrição e um valor de estorno maior que zero.');
      return;
    }
    setSavingRefund(true);
    try {
      createCardRefundOffline({
        userId: user.id,
        cardId: selectedCard.id,
        invoiceId: activeInvoice?.id,
        description: refundDescription.trim(),
        amount,
        date: refundDate,
      });
      setRefundModalVisible(false);
      loadData();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível registrar o estorno.';
      Alert.alert('Erro', message);
    } finally {
      setSavingRefund(false);
    }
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
          onPress: () => {
            try {
              deleteCardExpenseOffline(item.id, user.id);
              loadData();
            } catch (error) {
              const message = error instanceof Error ? error.message : 'Não foi possível excluir o lançamento.';
              Alert.alert('Erro', message);
            }
          },
        },
      ],
    );
  };

  const status = activeInvoice ? invoiceStatus(activeInvoice.status, colors.primary) : null;
  const inputStyle = [styles.input, { color: colors.text, backgroundColor: colors.background, borderColor: colors.border }];

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.centered}><ActivityIndicator size="large" color={colors.primary} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={[styles.iconButton, { backgroundColor: colors.card }]}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Cartões de Crédito</Text>
        <TouchableOpacity onPress={openCreateCard} style={[styles.iconButton, { backgroundColor: colors.primary }]}>
          <Ionicons name="add" size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        {cards.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Ionicons name="card-outline" size={46} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>Nenhum cartão cadastrado</Text>
            <Text style={[styles.mutedText, { color: colors.textMuted }]}>Adicione um cartão para acompanhar limites, faturas, pagamentos e estornos.</Text>
            <TouchableOpacity onPress={openCreateCard} style={[styles.primaryButton, { backgroundColor: colors.primary }]}>
              <Ionicons name="add" size={19} color="#FFFFFF" />
              <Text style={styles.buttonText}>Novo cartão</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cardsRow}>
              {cards.map((card) => {
                const selected = card.id === selectedCard?.id;
                return (
                  <TouchableOpacity
                    key={card.id}
                    onPress={() => setSelectedCardId(card.id)}
                    style={[styles.creditCard, { backgroundColor: card.color || CARD_COLORS[0], borderWidth: selected ? 3 : 0, borderColor: isDark ? '#FFFFFF' : '#111827' }]}
                  >
                    <View style={styles.cardTop}>
                      <View style={styles.cardNameRow}>
                        <Ionicons name="card" size={21} color="#FFFFFF" />
                        <Text style={styles.cardName} numberOfLines={1}>{card.name}</Text>
                      </View>
                      <View style={styles.actionsRow}>
                        <TouchableOpacity onPress={() => openEditCard(card)} hitSlop={8}>
                          <Ionicons name="pencil" size={17} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => deleteCard(card)} hitSlop={8}>
                          <Ionicons name="trash-outline" size={17} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                    </View>
                    <View style={styles.cardBottom}>
                      <View>
                        <Text style={styles.cardLabel}>Limite total</Text>
                        <Text style={styles.cardLimit}>{formatCurrency(card.credit_limit)}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.cardLabel}>Fecha dia {String(card.closing_day).padStart(2, '0')}</Text>
                        <Text style={styles.cardLabel}>Vence dia {String(card.due_day).padStart(2, '0')}</Text>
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
                    <Text style={[styles.metric, { color: colors.text }]}>{formatCurrency(cardMetrics.used)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.smallLabel, { color: colors.textMuted }]}>Limite disponível</Text>
                    <Text style={[styles.metric, { color: '#10B981' }]}>{formatCurrency(cardMetrics.available)}</Text>
                  </View>
                </View>
                <View style={[styles.progressTrack, { backgroundColor: isDark ? '#374151' : '#E5E7EB' }]}>
                  <View style={[styles.progressFill, { width: `${cardMetrics.percent}%`, backgroundColor: cardMetrics.percent > 85 ? '#EF4444' : selectedCard.color || colors.primary }]} />
                </View>
              </View>
            )}

            {selectedCard && selectedCard.invoices.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.monthsRow}>
                {selectedCard.invoices.map((invoice) => {
                  const active = invoice.reference_month === selectedMonth;
                  return (
                    <TouchableOpacity key={invoice.id} onPress={() => setSelectedMonth(invoice.reference_month)} style={[styles.monthChip, { backgroundColor: active ? selectedCard.color || colors.primary : colors.card, borderColor: active ? selectedCard.color || colors.primary : colors.border }]}>
                      <Text style={{ color: active ? '#FFFFFF' : colors.text, fontWeight: '600' }}>{formatMonthLabel(invoice.reference_month)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {selectedCard && (
              <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.betweenRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.smallLabel, { color: colors.textMuted }]}>Fatura de {formatMonthLabel(selectedMonth)}</Text>
                    <Text style={[styles.invoiceAmount, { color: colors.text }]}>{formatCurrency(activeInvoice?.total_amount ?? 0)}</Text>
                  </View>
                  {status && <View style={[styles.statusBadge, { backgroundColor: status.background }]}><Text style={{ color: status.color, fontWeight: '700', fontSize: 12 }}>{status.label}</Text></View>}
                </View>
                {activeInvoice && Number(activeInvoice.paid_amount) > 0 && (
                  <View style={[styles.paidInfo, { backgroundColor: colors.background, borderColor: colors.border }]}>
                    <View style={styles.betweenRow}><Text style={{ color: colors.textMuted }}>Valor já pago</Text><Text style={{ color: '#10B981', fontWeight: '700' }}>{formatCurrency(activeInvoice.paid_amount)}</Text></View>
                    {activeInvoice.status !== 'paid' && <View style={[styles.betweenRow, { marginTop: 6 }]}><Text style={{ color: colors.textMuted }}>Saldo restante</Text><Text style={{ color: '#F59E0B', fontWeight: '700' }}>{formatCurrency(activeInvoiceRemaining)}</Text></View>}
                  </View>
                )}
                {activeInvoice?.due_date && <Text style={[styles.mutedText, { color: colors.textMuted, marginTop: 10 }]}>Vencimento em {formatDate(activeInvoice.due_date)}</Text>}
                <View style={styles.actionButtons}>
                  {activeInvoice && activeInvoice.status !== 'paid' && activeInvoiceRemaining > 0 && (
                    <TouchableOpacity onPress={openPayModal} style={[styles.actionButton, { backgroundColor: '#10B981' }]}>
                      <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" /><Text style={styles.buttonText}>Pagar fatura</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={openRefundModal} style={[styles.actionButton, { backgroundColor: isDark ? '#374151' : '#F3F4F6', borderWidth: 1, borderColor: colors.border }]}>
                    <Ionicons name="return-down-back-outline" size={18} color={colors.text} /><Text style={[styles.buttonText, { color: colors.text }]}>Registrar estorno</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.itemsSection}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Lançamentos ({activeInvoice?.items.length ?? 0})</Text>
              {!activeInvoice || activeInvoice.items.length === 0 ? (
                <View style={[styles.emptyItems, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Ionicons name="receipt-outline" size={30} color={colors.textMuted} />
                  <Text style={[styles.mutedText, { color: colors.textMuted }]}>Nenhum lançamento nesta fatura.</Text>
                </View>
              ) : activeInvoice.items.map((item) => {
                const refund = item.type === 'refund';
                const amount = Math.abs(Number(item.amount || 0));
                return (
                  <Pressable key={item.id} onLongPress={() => deleteItem(item)} style={[styles.itemRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <View style={[styles.itemIcon, { backgroundColor: refund ? '#10B98120' : `${selectedCard.color || colors.primary}20` }]}>
                      <Ionicons name={refund ? 'return-down-back' : 'bag-handle-outline'} size={18} color={refund ? '#10B981' : selectedCard.color || colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.itemDescription, { color: colors.text }]} numberOfLines={1}>{item.description}</Text>
                      <Text style={[styles.smallLabel, { color: colors.textMuted }]}>
                        {formatDate(item.purchase_date)}{!refund && item.installment_total > 1 ? ` · Parcela ${item.installment_current}/${item.installment_total}` : ''}{refund ? ' · Estorno' : ''}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={{ color: refund ? '#10B981' : colors.text, fontWeight: '700' }}>{refund ? '- ' : ''}{formatCurrency(amount)}</Text>
                      {activeInvoice.status !== 'paid' && <TouchableOpacity onPress={() => deleteItem(item)} hitSlop={8} style={{ marginTop: 5 }}><Ionicons name="trash-outline" size={15} color={colors.textMuted} /></TouchableOpacity>}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>

      <Modal visible={cardModalVisible} transparent animationType="slide" onRequestClose={() => setCardModalVisible(false)}>
        <Pressable style={styles.backdrop} onPress={() => setCardModalVisible(false)}>
          <Pressable style={[styles.modal, { backgroundColor: colors.card }]} onPress={(event) => event.stopPropagation()}>
            <View style={styles.modalHeader}><Text style={[styles.modalTitle, { color: colors.text }]}>{editingCard ? 'Editar cartão' : 'Novo cartão'}</Text><TouchableOpacity onPress={() => setCardModalVisible(false)}><Ionicons name="close" size={24} color={colors.text} /></TouchableOpacity></View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Nome do cartão</Text>
              <TextInput value={cardForm.name} onChangeText={(name) => setCardForm((form) => ({ ...form, name }))} placeholder="Ex.: Nubank, Inter, Itaú" placeholderTextColor={colors.textMuted} style={inputStyle} />
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Limite de crédito (R$)</Text>
              <TextInput value={String(cardForm.creditLimit).replace('.', ',')} onChangeText={(value) => setCardForm((form) => ({ ...form, creditLimit: parseAmount(value) }))} keyboardType="decimal-pad" placeholder="0,00" placeholderTextColor={colors.textMuted} style={inputStyle} />
              <View style={styles.twoColumns}>
                <View style={{ flex: 1 }}><Text style={[styles.inputLabel, { color: colors.textMuted }]}>Dia de fechamento</Text><TextInput value={cardForm.closingDay} onChangeText={(closingDay) => setCardForm((form) => ({ ...form, closingDay }))} keyboardType="number-pad" maxLength={2} style={inputStyle} /></View>
                <View style={{ flex: 1 }}><Text style={[styles.inputLabel, { color: colors.textMuted }]}>Dia de vencimento</Text><TextInput value={cardForm.dueDay} onChangeText={(dueDay) => setCardForm((form) => ({ ...form, dueDay }))} keyboardType="number-pad" maxLength={2} style={inputStyle} /></View>
              </View>
              {accounts.length > 0 && <>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Conta padrão para pagamento</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
                  {accounts.map((account) => {
                    const active = cardForm.defaultAccountId === account.id;
                    return <TouchableOpacity key={account.id} onPress={() => setCardForm((form) => ({ ...form, defaultAccountId: account.id }))} style={[styles.accountChip, { backgroundColor: active ? colors.primary : colors.background, borderColor: active ? colors.primary : colors.border }]}><Text style={{ color: active ? '#FFFFFF' : colors.text, fontWeight: '600' }}>{account.name}</Text></TouchableOpacity>;
                  })}
                </ScrollView>
              </>}
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Cor do cartão</Text>
              <View style={styles.colorsRow}>{CARD_COLORS.map((color) => <TouchableOpacity key={color} onPress={() => setCardForm((form) => ({ ...form, color }))} style={[styles.colorDot, { backgroundColor: color, borderWidth: cardForm.color === color ? 3 : 0, borderColor: '#FFFFFF' }]}>{cardForm.color === color && <Ionicons name="checkmark" size={17} color="#FFFFFF" />}</TouchableOpacity>)}</View>
              <TouchableOpacity onPress={saveCard} disabled={savingCard} style={[styles.submitButton, { backgroundColor: colors.primary }]}>{savingCard ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Salvar cartão</Text>}</TouchableOpacity>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={payModalVisible} transparent animationType="slide" onRequestClose={() => setPayModalVisible(false)}>
        <Pressable style={styles.backdrop} onPress={() => setPayModalVisible(false)}>
          <Pressable style={[styles.modal, { backgroundColor: colors.card }]} onPress={(event) => event.stopPropagation()}>
            <View style={styles.modalHeader}><Text style={[styles.modalTitle, { color: colors.text }]}>Pagar fatura</Text><TouchableOpacity onPress={() => setPayModalVisible(false)}><Ionicons name="close" size={24} color={colors.text} /></TouchableOpacity></View>
            <Text style={[styles.mutedText, { color: colors.textMuted }]}>Saldo restante: {formatCurrency(activeInvoiceRemaining)}</Text>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Valor a pagar (R$)</Text>
            <TextInput value={payAmountText} onChangeText={setPayAmountText} keyboardType="decimal-pad" placeholder="0,00" placeholderTextColor={colors.textMuted} style={inputStyle} />
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Conta de origem</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>{accounts.map((account) => { const active = payAccountId === account.id; return <TouchableOpacity key={account.id} onPress={() => setPayAccountId(account.id)} style={[styles.accountChip, { backgroundColor: active ? '#10B981' : colors.background, borderColor: active ? '#10B981' : colors.border }]}><Text style={{ color: active ? '#FFFFFF' : colors.text, fontWeight: '600' }}>{account.name}</Text></TouchableOpacity>; })}</ScrollView>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Data do pagamento (AAAA-MM-DD)</Text>
            <TextInput value={payDate} onChangeText={setPayDate} placeholder="AAAA-MM-DD" placeholderTextColor={colors.textMuted} style={inputStyle} />
            <TouchableOpacity onPress={confirmPayment} disabled={payingInvoice} style={[styles.submitButton, { backgroundColor: '#10B981' }]}>{payingInvoice ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Confirmar pagamento</Text>}</TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={refundModalVisible} transparent animationType="slide" onRequestClose={() => setRefundModalVisible(false)}>
        <Pressable style={styles.backdrop} onPress={() => setRefundModalVisible(false)}>
          <Pressable style={[styles.modal, { backgroundColor: colors.card }]} onPress={(event) => event.stopPropagation()}>
            <View style={styles.modalHeader}><Text style={[styles.modalTitle, { color: colors.text }]}>Registrar estorno</Text><TouchableOpacity onPress={() => setRefundModalVisible(false)}><Ionicons name="close" size={24} color={colors.text} /></TouchableOpacity></View>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Descrição</Text>
            <TextInput value={refundDescription} onChangeText={setRefundDescription} placeholder="Ex.: Estorno de compra" placeholderTextColor={colors.textMuted} style={inputStyle} />
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Valor do estorno (R$)</Text>
            <TextInput value={refundAmountText} onChangeText={setRefundAmountText} keyboardType="decimal-pad" placeholder="0,00" placeholderTextColor={colors.textMuted} style={inputStyle} />
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Data do estorno (AAAA-MM-DD)</Text>
            <TextInput value={refundDate} onChangeText={setRefundDate} placeholder="AAAA-MM-DD" placeholderTextColor={colors.textMuted} style={inputStyle} />
            <TouchableOpacity onPress={confirmRefund} disabled={savingRefund} style={[styles.submitButton, { backgroundColor: colors.primary }]}>{savingRefund ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Salvar estorno</Text>}</TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  iconButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { paddingBottom: 32 },
  emptyCard: { margin: 16, padding: 26, borderRadius: 16, borderWidth: 1, alignItems: 'center' },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  mutedText: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  primaryButton: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, marginTop: 18 },
  buttonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  cardsRow: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, gap: 12 },
  creditCard: { width: 280, height: 156, borderRadius: 18, padding: 17, justifyContent: 'space-between', ...Platform.select({ ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8 }, android: { elevation: 4 } }) },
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
  actionButton: { flex: 1, minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 10, borderRadius: 11 },
  itemsSection: { marginTop: 18, paddingHorizontal: 16 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 10 },
  emptyItems: { padding: 22, borderRadius: 14, borderWidth: 1, alignItems: 'center', gap: 8 },
  itemRow: { flexDirection: 'row', alignItems: 'center', padding: 13, borderRadius: 13, borderWidth: 1, marginBottom: 9, gap: 11 },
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
  submitButton: { marginTop: 20, marginBottom: 8, paddingVertical: 14, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});

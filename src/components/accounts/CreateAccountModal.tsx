import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { ArrowLeft, Building2, Check, ChevronRight, Search, X } from 'lucide-react-native';
import { BankBadge } from '@/components/accounts/BankBadge';
import {
  CalculatorAmountField,
  CalculatorScrollView,
} from '@/components/common/CustomCalculatorKeyboard';
import { useToast } from '@/components/common/FeedbackProvider';
import { BRAZILIAN_BANKS, type BankPreset } from '@/constants/banks';
import { ENTITY_COLOR_PALETTE } from '@/constants/categoryIcons';
import { createAccount } from '@/services/supabaseRepository';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { AccountType } from '@/types/database';
import {
  formatCurrencyMaskBRL,
  numberToCurrencyMaskBRL,
  parseCurrencyMaskBRL,
} from '@/utils/currencyMask';

interface CreateAccountModalProps {
  visible: boolean;
  userId: string;
  onClose: () => void;
  onCreated: () => void;
}

const ACCOUNT_TYPES: { label: string; value: AccountType }[] = [
  { label: 'Corrente', value: 'checking' },
  { label: 'Poupança', value: 'savings' },
  { label: 'Carteira', value: 'wallet' },
  { label: 'Investimento', value: 'investment' },
];

const DEFAULT_ACCOUNT_COLOR = ENTITY_COLOR_PALETTE[0];

export function CreateAccountModal({
  visible,
  userId,
  onClose,
  onCreated,
}: CreateAccountModalProps) {
  const { colors } = useAppTheme();
  const { showToast } = useToast();

  const [step, setStep] = useState<1 | 2>(1);
  const [selectedBank, setSelectedBank] = useState<BankPreset | null>(null);
  const [search, setSearch] = useState('');
  const [customName, setCustomName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('checking');
  const [accountColor, setAccountColor] = useState<string>(DEFAULT_ACCOUNT_COLOR);
  const [initialBalance, setInitialBalance] = useState(formatCurrencyMaskBRL(''));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setStep(1);
      setSelectedBank(null);
      setSearch('');
      setAccountType('checking');
      setAccountColor(DEFAULT_ACCOUNT_COLOR);
      setCustomName('');
      setInitialBalance(formatCurrencyMaskBRL(''));
      setErrorMessage(null);
    }
  }, [visible]);

  const filteredBanks = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR');
    if (!query) return BRAZILIAN_BANKS;
    return BRAZILIAN_BANKS.filter(
      (bank) =>
        bank.name.toLocaleLowerCase('pt-BR').includes(query) ||
        bank.shortName.toLocaleLowerCase('pt-BR').includes(query)
    );
  }, [search]);

  useEffect(() => {
    if (!visible) return;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSubmitting) return true;
      if (step === 2) {
        setErrorMessage(null);
        setStep(1);
        return true;
      }
      onClose();
      return true;
    });

    return () => subscription.remove();
  }, [isSubmitting, onClose, step, visible]);

  if (!visible) return null;

  function handleSafeClose() {
    if (isSubmitting) return;
    onClose();
  }

  function handleSelectBank(bank: BankPreset | null) {
    setSelectedBank(bank);
    setAccountType(bank?.defaultAccountType ?? 'checking');
    setAccountColor(bank?.primaryColor ?? DEFAULT_ACCOUNT_COLOR);
    setCustomName('');
    setInitialBalance(formatCurrencyMaskBRL(''));
    setErrorMessage(null);
    setStep(2);
  }

  async function handleSave() {
    if (isSubmitting) return;
    const finalName = customName.trim() || selectedBank?.name || '';
    if (!finalName) {
      setErrorMessage('Informe o nome da conta.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await createAccount({
        userId,
        name: finalName,
        type: accountType,
        bankCode: selectedBank?.id ?? null,
        icon: selectedBank?.icon ?? 'building',
        color: accountColor,
        initialBalance: parseCurrencyMaskBRL(initialBalance),
      });

      showToast({
        type: 'success',
        title: 'Conta criada',
        message: `${finalName} foi adicionada com sucesso.`,
      });
      onCreated();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível criar a conta.';
      setErrorMessage(message);
      showToast({
        type: 'error',
        title: 'Não foi possível criar a conta',
        message,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50 }]}
    >
      <Pressable
        onPress={handleSafeClose}
        disabled={isSubmitting}
        accessibilityLabel="Fechar criação de conta"
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0, 0, 0, 0.6)' }]}
      />
      <KeyboardAvoidingView
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end' }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View
          entering={SlideInDown.duration(240)}
          className="rounded-t-[32px] bg-card-light dark:bg-card-dark"
          style={{
            height: '88%',
            flexShrink: 1,
            overflow: 'hidden',
          }}
        >
          <SafeAreaView className="flex-1 px-5 pt-4" edges={['bottom']}>
            <View className="mb-4 items-center">
              <View className="h-1.5 w-12 rounded-full bg-slate-300 dark:bg-slate-600" />
            </View>

            <View className="mb-4 flex-row items-center justify-between">
              {step === 2 ? (
                <Pressable
                  onPress={() => {
                    if (isSubmitting) return;
                    setErrorMessage(null);
                    setStep(1);
                  }}
                  disabled={isSubmitting}
                  accessibilityLabel="Voltar para instituições"
                  className="mr-3 h-11 w-11 items-center justify-center rounded-full bg-background-light dark:bg-background-dark"
                >
                  <ArrowLeft size={20} color={colors.primary} />
                </Pressable>
              ) : null}
              <View className="flex-1">
                <Text className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {step === 1 ? 'Criar conta' : selectedBank?.name ?? 'Conta manual'}
                </Text>
                <Text className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                  {step === 1
                    ? 'Selecione uma instituição ou crie manualmente'
                    : 'Informe o saldo inicial e os detalhes'}
                </Text>
              </View>
              <Pressable
                onPress={handleSafeClose}
                disabled={isSubmitting}
                accessibilityLabel="Fechar criação de conta"
                className="h-11 w-11 items-center justify-center rounded-full bg-background-light dark:bg-background-dark"
              >
                <X size={20} color={colors.textMuted} />
              </Pressable>
            </View>

            {step === 1 ? (
              <ScrollView
                className="flex-1"
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <Pressable
                  onPress={() => handleSelectBank(null)}
                  className="mb-4 min-h-[68px] flex-row items-center rounded-2xl border border-primary/30 bg-primary/10 px-4 py-4 active:opacity-80"
                >
                  <View className="mr-3.5 h-12 w-12 items-center justify-center rounded-full bg-primary">
                    <Building2 size={22} color="#FFFFFF" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-base font-bold text-primary dark:text-primary-light">
                      Criar conta manualmente
                    </Text>
                    <Text className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                      Sem instituição bancária
                    </Text>
                  </View>
                  <ChevronRight size={21} color={colors.primary} />
                </Pressable>

                <View className="mb-3 flex-row items-center rounded-2xl border border-slate-200 bg-background-light px-3.5 dark:border-slate-700 dark:bg-background-dark">
                  <Search size={19} color={colors.textMuted} />
                  <TextInput
                    value={search}
                    onChangeText={setSearch}
                    placeholder="Buscar banco"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="Buscar instituição financeira"
                    className="h-13 flex-1 px-3 text-base text-slate-900 dark:text-slate-100"
                  />
                  {search ? (
                    <Pressable
                      onPress={() => setSearch('')}
                      accessibilityLabel="Limpar busca"
                      className="p-2"
                    >
                      <X size={18} color={colors.textMuted} />
                    </Pressable>
                  ) : null}
                </View>

                {filteredBanks.length > 0 ? (
                  <View className="overflow-hidden rounded-2xl bg-background-light dark:bg-background-dark">
                    {filteredBanks.map((bank, index) => (
                      <Pressable
                        key={bank.id}
                        onPress={() => handleSelectBank(bank)}
                        className={`min-h-[64px] flex-row items-center px-4 py-3.5 active:bg-primary/5 ${
                          index < filteredBanks.length - 1
                            ? 'border-b border-slate-200 dark:border-slate-700'
                            : ''
                        }`}
                      >
                        <BankBadge bankPreset={bank.id} size="md" shape="circle" />
                        <View className="ml-3.5 flex-1">
                          <Text className="text-base font-semibold text-slate-900 dark:text-slate-100">
                            {bank.name}
                          </Text>
                          <Text className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                            {bank.shortName}
                          </Text>
                        </View>
                        <ChevronRight size={20} color={colors.textMuted} />
                      </Pressable>
                    ))}
                  </View>
                ) : (
                  <Text className="py-8 text-center text-base text-slate-500 dark:text-slate-400">
                    Nenhuma instituição encontrada.
                  </Text>
                )}
              </ScrollView>
            ) : (
              <>
                <CalculatorScrollView
                  className="flex-1"
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ paddingBottom: 16 }}
                >
                  <View className="mb-5 flex-row items-center rounded-2xl bg-background-light p-3.5 dark:bg-background-dark">
                    <BankBadge
                      bankPreset={selectedBank?.id}
                      fallbackColor={accountColor}
                      colorOverride={accountColor}
                      size="md"
                      shape="circle"
                    />
                    <View className="ml-3.5 flex-1">
                      <Text className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Instituição
                      </Text>
                      <Text className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                        {selectedBank?.name ?? 'Conta manual'}
                      </Text>
                    </View>
                  </View>

                  <CalculatorAmountField
                    label="Saldo inicial"
                    value={parseCurrencyMaskBRL(initialBalance)}
                    onChangeValue={(value) =>
                      setInitialBalance(numberToCurrencyMaskBRL(value))
                    }
                    className="mb-5 rounded-2xl border border-slate-200 bg-background-light px-4 py-5 dark:border-slate-700 dark:bg-background-dark"
                    labelClassName="text-center text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    valueContainerClassName="mt-1 min-h-10 flex-row items-center justify-center"
                    valueClassName="text-center text-3xl font-extrabold text-slate-900 dark:text-slate-100"
                  />

                  {errorMessage ? (
                    <View className="mb-4 rounded-xl border border-expense/30 bg-expense/10 px-4 py-3">
                      <Text className="text-sm font-medium text-expense">{errorMessage}</Text>
                    </View>
                  ) : null}

                  <Text className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Nome da conta
                  </Text>
                  <TextInput
                    value={customName}
                    onChangeText={setCustomName}
                    placeholder={selectedBank?.name ?? 'Ex.: Minha carteira'}
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="Nome da conta"
                    className="mb-5 h-13 rounded-2xl border border-slate-200 bg-background-light px-4 text-base text-slate-900 dark:border-slate-700 dark:bg-background-dark dark:text-slate-100"
                  />

                  <Text className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Tipo da conta
                  </Text>
                  <View className="mb-5 flex-row flex-wrap gap-2">
                    {ACCOUNT_TYPES.map((item) => {
                      const active = accountType === item.value;
                      return (
                        <Pressable
                          key={item.value}
                          onPress={() => setAccountType(item.value)}
                          className={`min-h-[42px] items-center justify-center rounded-xl px-4 py-2.5 ${
                            active
                              ? 'bg-primary'
                              : 'border border-slate-200 bg-background-light dark:border-slate-700 dark:bg-background-dark'
                          }`}
                        >
                          <Text
                            className={`text-sm font-semibold ${
                              active ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {item.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Cor da conta
                  </Text>
                  <View className="mb-4 flex-row flex-wrap gap-3">
                    {ENTITY_COLOR_PALETTE.map((itemColor) => {
                      const selected = accountColor.toLowerCase() === itemColor.toLowerCase();
                      return (
                        <Pressable
                          key={itemColor}
                          onPress={() => setAccountColor(itemColor)}
                          accessibilityRole="button"
                          accessibilityLabel={`Selecionar cor ${itemColor}`}
                          accessibilityState={{ selected }}
                          className="h-11 w-11 items-center justify-center rounded-full"
                          style={{
                            backgroundColor: itemColor,
                            borderWidth: selected ? 3 : 0,
                            borderColor: colors.text,
                          }}
                        >
                          {selected ? <Check size={18} color="#FFFFFF" /> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </CalculatorScrollView>

                <View className="border-t border-slate-200 pt-4 dark:border-slate-700">
                  <Pressable
                    onPress={() => void handleSave()}
                    disabled={isSubmitting}
                    className="min-h-[54px] items-center justify-center rounded-2xl bg-primary py-4 active:opacity-85 disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text className="text-base font-extrabold tracking-wide text-white">
                        SALVAR CONTA
                      </Text>
                    )}
                  </Pressable>
                </View>
              </>
            )}
          </SafeAreaView>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}
import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { Check, X } from 'lucide-react-native';
import { BankBadge } from '@/components/accounts/BankBadge';
import { BRAZILIAN_BANKS, type BankPreset } from '@/constants/banks';
import { createAccountOffline } from '@/database/sqlite';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { AccountType } from '@/types/database';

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

export function CreateAccountModal({
  visible,
  userId,
  onClose,
  onCreated,
}: CreateAccountModalProps) {
  const { colors } = useAppTheme();

  const [selectedBank, setSelectedBank] = useState<BankPreset>(BRAZILIAN_BANKS[0]);
  const [customName, setCustomName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('checking');
  const [initialBalance, setInitialBalance] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setSelectedBank(BRAZILIAN_BANKS[0]);
      setAccountType(BRAZILIAN_BANKS[0].defaultAccountType);
      setCustomName('');
      setInitialBalance('');
      setErrorMessage(null);
    }
  }, [visible]);

  function handleSelectBank(bank: BankPreset) {
    setSelectedBank(bank);
    setAccountType(bank.defaultAccountType);
    setErrorMessage(null);
  }

  function handleSave() {
    const finalName = customName.trim() || selectedBank.name;
    if (!finalName) {
      setErrorMessage('Informe o nome da conta.');
      return;
    }

    const sanitizedBalance = initialBalance.replace(/\s/g, '').replace(',', '.');
    const parsedBalance = sanitizedBalance ? Number.parseFloat(sanitizedBalance) : 0;
    if (Number.isNaN(parsedBalance)) {
      setErrorMessage('Informe um saldo inicial numérico válido.');
      return;
    }

    createAccountOffline({
      userId,
      name: finalName,
      type: accountType,
      bankPreset: selectedBank.id,
      icon: selectedBank.icon,
      color: selectedBank.primaryColor,
      initialBalance: parsedBalance,
    });

    onCreated();
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        className="flex-1 justify-end bg-black/55"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable className="flex-1" onPress={onClose} />

        <Animated.View
          entering={SlideInDown.duration(220)}
          className="max-h-[88%] rounded-t-[32px] bg-card-light px-5 pb-8 pt-4 dark:bg-card-dark"
        >
          {/* Indicador de Bottom Sheet */}
          <View className="mb-4 items-center">
            <View className="h-1.5 w-12 rounded-full bg-slate-300 dark:bg-slate-600" />
          </View>

          <View className="mb-4 flex-row items-center justify-between">
            <View>
              <Text className="text-xl font-bold text-slate-900 dark:text-slate-100">
                Nova Conta
              </Text>
              <Text className="text-xs text-slate-500 dark:text-slate-400">
                Escolha o banco ou carteira e informe o saldo atual
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              className="h-9 w-9 items-center justify-center rounded-full bg-background-light dark:bg-background-dark"
            >
              <X size={18} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {errorMessage ? (
              <View className="mb-4 rounded-xl border border-expense/30 bg-expense/10 px-4 py-2.5">
                <Text className="text-xs font-medium text-expense">{errorMessage}</Text>
              </View>
            ) : null}

            {/* Grade de Bancos Brasileiros */}
            <Text className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Instituição Financeira
            </Text>
            <View className="mb-5 flex-row flex-wrap gap-2">
              {BRAZILIAN_BANKS.map((bank) => {
                const isSelected = selectedBank.id === bank.id;
                return (
                  <Pressable
                    key={bank.id}
                    onPress={() => handleSelectBank(bank)}
                    className={`w-[31.5%] items-center rounded-2xl border p-2.5 ${
                      isSelected
                        ? 'border-primary bg-primary/10'
                        : 'border-slate-200 bg-background-light dark:border-slate-700 dark:bg-background-dark'
                    }`}
                  >
                    <View className="relative">
                      <BankBadge bankPreset={bank.id} size="sm" />
                      {isSelected ? (
                        <View className="absolute -right-1 -top-1 h-4 w-4 items-center justify-center rounded-full bg-primary">
                          <Check size={10} color="#FFFFFF" />
                        </View>
                      ) : null}
                    </View>
                    <Text
                      className={`mt-1.5 text-center text-[11px] font-semibold ${
                        isSelected
                          ? 'text-primary dark:text-primary-light'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                      numberOfLines={1}
                    >
                      {bank.shortName}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Nome Personalizado */}
            <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Nome personalizado (opcional)
            </Text>
            <TextInput
              value={customName}
              onChangeText={setCustomName}
              placeholder={selectedBank.name}
              placeholderTextColor={colors.textMuted}
              className="mb-4 rounded-2xl border border-slate-200 bg-background-light px-4 py-3 text-base text-slate-900 dark:border-slate-700 dark:bg-background-dark dark:text-slate-100"
            />

            {/* Tipo da Conta */}
            <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Tipo de conta
            </Text>
            <View className="mb-4 flex-row flex-wrap gap-2">
              {ACCOUNT_TYPES.map((item) => {
                const active = accountType === item.value;
                return (
                  <Pressable
                    key={item.value}
                    onPress={() => setAccountType(item.value)}
                    className={`rounded-xl px-3.5 py-2 ${
                      active
                        ? 'bg-primary'
                        : 'border border-slate-200 bg-background-light dark:border-slate-700 dark:bg-background-dark'
                    }`}
                  >
                    <Text
                      className={`text-xs font-semibold ${
                        active ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Saldo Inicial */}
            <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Saldo inicial (R$)
            </Text>
            <TextInput
              value={initialBalance}
              onChangeText={setInitialBalance}
              placeholder="0,00"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              className="mb-6 rounded-2xl border border-slate-200 bg-background-light px-4 py-3 text-base text-slate-900 dark:border-slate-700 dark:bg-background-dark dark:text-slate-100"
            />

            <Pressable
              onPress={handleSave}
              className="items-center justify-center rounded-2xl bg-primary py-4 active:opacity-85"
            >
              <Text className="text-base font-bold text-white">Adicionar Conta</Text>
            </Pressable>
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

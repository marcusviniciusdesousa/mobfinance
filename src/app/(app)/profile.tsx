import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, LogOut, Mail, Save, Trash2, User } from 'lucide-react-native';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';

function getInitials(fullName: string | null | undefined, email: string | null | undefined): string {
  const source = (fullName ?? '').trim();
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }
  return (email ?? 'MF').slice(0, 2).toUpperCase();
}

export default function ProfileScreen() {
  const { user, profile, updateProfileName, signOut, deleteAccount } = useAuth();
  const { colors } = useAppTheme();
  const router = useRouter();

  const initialName =
    profile?.full_name ??
    (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '');

  const [fullName, setFullName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const isDeletingRef = useRef(false);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setFullName(initialName);
  }, [initialName]);

  const initials = useMemo(() => getInitials(fullName, user?.email), [fullName, user?.email]);

  const trimmedName = fullName.trim();
  const savedName = (profile?.full_name ?? '').trim();
  const canSaveName = trimmedName.length > 0 && trimmedName !== savedName && !saving && !isDeleting;

  async function handleSaveName() {
    if (savingRef.current || isDeleting) return;

    if (trimmedName.length === 0) {
      Alert.alert('Perfil', 'Informe seu nome para salvar.');
      return;
    }
    if (trimmedName === savedName) return;

    savingRef.current = true;
    setSaving(true);
    try {
      await updateProfileName(trimmedName);
      Alert.alert('Perfil atualizado', 'Seu nome foi salvo com sucesso.');
    } catch (error) {
      Alert.alert(
        'Perfil',
        error instanceof Error ? error.message : 'Não foi possível salvar. Tente novamente.'
      );
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  function handleConfirmSignOut() {
    if (isDeleting) return;
    Alert.alert(
      'Sair da conta',
      'Deseja encerrar sua sessão neste aparelho? Seus dados permanecem salvos na nuvem.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sair',
          style: 'destructive',
          onPress: () => {
            void signOut();
          },
        },
      ]
    );
  }

  function handleConfirmDeleteAccount() {
    // Bloqueia cliques duplos / reabertura do fluxo enquanto a exclusão está em andamento.
    if (isDeletingRef.current) return;

    Alert.alert(
      'Excluir conta permanentemente?',
      'Todos os dados desta conta serão removidos permanentemente em efeito cascata. Esta ação não poderá ser desfeita.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Continuar',
          style: 'destructive',
          onPress: () => {
            if (isDeletingRef.current) return;
            Alert.alert(
              'Confirmação final',
              'Confirmar a exclusão total da conta e de todos os registros financeiros?',
              [
                { text: 'Cancelar', style: 'cancel' },
                {
                  text: 'Excluir permanentemente',
                  style: 'destructive',
                  onPress: () => {
                    if (isDeletingRef.current) return;
                    isDeletingRef.current = true;
                    setIsDeleting(true);

                    deleteAccount()
                      .catch((error: unknown) => {
                        Alert.alert(
                          'Não foi possível excluir a conta',
                          error instanceof Error ? error.message : 'Tente novamente.'
                        );
                      })
                      .finally(() => {
                        isDeletingRef.current = false;
                        if (mountedRef.current) setIsDeleting(false);
                      });
                  },
                },
              ]
            );
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark">
      {/* Barra superior */}
      <View className="flex-row items-center justify-between px-5 py-3">
        <Pressable
          onPress={() => router.back()}
          disabled={isDeleting}
          className="flex-row items-center gap-1.5 rounded-full bg-card-light px-3 py-2 shadow-xs active:opacity-80 dark:bg-card-dark"
          style={{ opacity: isDeleting ? 0.5 : 1 }}
        >
          <ArrowLeft size={18} color={colors.primary} />
          <Text className="text-sm font-semibold text-primary dark:text-primary-light">
            Voltar
          </Text>
        </Pressable>

        <Text className="text-lg font-bold text-slate-900 dark:text-slate-100">Perfil</Text>
        <View className="w-16" />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Avatar e Resumo */}
        <View className="mb-6 items-center">
          <View className="mb-3 h-24 w-24 items-center justify-center rounded-full bg-primary shadow-md">
            <Text className="text-3xl font-extrabold text-white">{initials}</Text>
          </View>
          <Text className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {trimmedName || 'Usuário MobFinance'}
          </Text>
          <Text className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {user?.email ?? ''}
          </Text>
        </View>

        {/* Edição de Nome e Visualização de E-mail */}
        <View
          className="mb-6 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
          style={{ borderWidth: 1, borderColor: colors.border }}
        >
          <Text className="mb-4 text-base font-bold text-slate-900 dark:text-slate-100">
            Dados da Conta
          </Text>

          <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Nome de exibição
          </Text>
          <View className="mb-4 flex-row items-center rounded-2xl border border-slate-200 bg-background-light px-4 py-3 dark:border-slate-700 dark:bg-background-dark">
            <User size={18} color={colors.textMuted} />
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Seu nome completo"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="words"
              editable={!isDeleting}
              returnKeyType="done"
              onSubmitEditing={() => void handleSaveName()}
              className="ml-3 flex-1 text-base text-slate-900 dark:text-slate-100"
            />
          </View>

          <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            E-mail cadastrado
          </Text>
          <View className="mb-5 flex-row items-center rounded-2xl border border-slate-200 bg-background-light/60 px-4 py-3 opacity-80 dark:border-slate-700 dark:bg-background-dark/60">
            <Mail size={18} color={colors.textMuted} />
            <Text className="ml-3 flex-1 text-base text-slate-600 dark:text-slate-300">
              {user?.email ?? 'Sem e-mail'}
            </Text>
          </View>

          <Pressable
            onPress={() => void handleSaveName()}
            disabled={!canSaveName}
            accessibilityState={{ disabled: !canSaveName }}
            className={`flex-row items-center justify-center gap-2 rounded-2xl py-3.5 ${
              canSaveName ? 'bg-primary active:opacity-85' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Save size={18} color={canSaveName ? '#FFFFFF' : colors.textMuted} />
                <Text
                  className={`text-sm font-bold ${
                    canSaveName ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Salvar nome
                </Text>
              </>
            )}
          </Pressable>
        </View>

        {/* Botão de Sair */}
        <Pressable
          onPress={handleConfirmSignOut}
          disabled={isDeleting}
          className="flex-row items-center justify-center gap-2 rounded-2xl border border-expense/30 bg-expense/10 py-4 active:opacity-80"
          style={{ opacity: isDeleting ? 0.5 : 1 }}
        >
          <LogOut size={18} color={colors.expense} />
          <Text className="text-sm font-bold text-expense">Sair da conta</Text>
        </Pressable>
        <Pressable
          onPress={handleConfirmDeleteAccount}
          disabled={isDeleting}
          accessibilityState={{ disabled: isDeleting, busy: isDeleting }}
          className="mt-3 flex-row items-center justify-center gap-2 rounded-2xl bg-expense py-4 active:opacity-80"
          style={{ opacity: isDeleting ? 0.8 : 1 }}
        >
          {isDeleting ? (
            <>
              <ActivityIndicator color="#FFFFFF" />
              <Text className="text-sm font-bold text-white">Excluindo conta...</Text>
            </>
          ) : (
            <>
              <Trash2 size={18} color="#FFFFFF" />
              <Text className="text-sm font-bold text-white">Excluir conta permanentemente</Text>
            </>
          )}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

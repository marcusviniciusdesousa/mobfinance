import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, LogOut, Mail, Save, Trash2, User } from 'lucide-react-native';
import { useConfirm, useToast } from '@/components/common/FeedbackProvider';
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
  const { showToast } = useToast();
  const confirm = useConfirm();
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
      showToast({
        type: 'error',
        title: 'Nome obrigatório',
        message: 'Informe seu nome para salvar.',
      });
      return;
    }
    if (trimmedName === savedName) return;

    savingRef.current = true;
    setSaving(true);
    try {
      await updateProfileName(trimmedName);
      showToast({
        type: 'success',
        title: 'Perfil atualizado',
        message: 'Seu nome foi salvo com sucesso.',
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível salvar',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  async function handleConfirmSignOut() {
    if (isDeleting) return;
    const accepted = await confirm({
      title: 'Sair da conta',
      message: 'Deseja encerrar sua sessão neste aparelho? Seus dados permanecem salvos na nuvem.',
      confirmText: 'Sair',
      cancelText: 'Cancelar',
      destructive: true,
    });
    if (!accepted) return;
    void signOut();
  }

  async function handleConfirmDeleteAccount() {
    // Bloqueia cliques duplos / reabertura do fluxo enquanto a exclusão está em andamento.
    if (isDeletingRef.current) return;

    const firstAccepted = await confirm({
      title: 'Excluir conta permanentemente?',
      message:
        'Todos os dados desta conta serão removidos permanentemente em efeito cascata. Esta ação não poderá ser desfeita.',
      confirmText: 'Continuar',
      cancelText: 'Cancelar',
      destructive: true,
    });
    if (!firstAccepted || isDeletingRef.current) return;

    const finalAccepted = await confirm({
      title: 'Confirmação final',
      message: 'Confirmar a exclusão total da conta e de todos os registros financeiros?',
      confirmText: 'Excluir permanentemente',
      cancelText: 'Cancelar',
      destructive: true,
    });
    if (!finalAccepted || isDeletingRef.current) return;

    isDeletingRef.current = true;
    setIsDeleting(true);

    try {
      await deleteAccount();
    } catch (error: unknown) {
      showToast({
        type: 'error',
        title: 'Não foi possível excluir a conta',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    } finally {
      isDeletingRef.current = false;
      if (mountedRef.current) setIsDeleting(false);
    }
  }

  const cardSurfaceStyle = {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  } as const;

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: colors.background }}>
      {/* Barra superior integrada ao fundo neutro */}
      <View className="flex-row items-center justify-between px-5 py-3">
        <Pressable
          onPress={() => router.back()}
          disabled={isDeleting}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          className="h-12 w-12 items-center justify-center rounded-full active:opacity-80"
          style={[cardSurfaceStyle, { opacity: isDeleting ? 0.5 : 1 }]}
        >
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>

        <Text className="text-2xl font-extrabold" style={{ color: colors.text }}>
          Perfil
        </Text>
        <View className="w-12" />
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
          <Text className="text-xl font-bold" style={{ color: colors.text }}>
            {trimmedName || 'Usuário MobFinance'}
          </Text>
          <Text className="mt-1 text-base" style={{ color: colors.textMuted }}>
            {user?.email ?? ''}
          </Text>
        </View>

        {/* Edição de Nome e Visualização de E-mail */}
        <View className="mb-6 rounded-3xl p-5" style={cardSurfaceStyle}>
          <Text className="mb-4 text-lg font-bold" style={{ color: colors.text }}>
            Dados da Conta
          </Text>

          <Text
            className="mb-2 text-xs font-bold uppercase tracking-wider"
            style={{ color: colors.textMuted }}
          >
            Nome de exibição
          </Text>
          <View
            className="mb-4 min-h-[54px] flex-row items-center rounded-2xl border px-4 py-3"
            style={{ borderColor: colors.border, backgroundColor: colors.background }}
          >
            <User size={20} color={colors.textMuted} />
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Seu nome completo"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="words"
              editable={!isDeleting}
              returnKeyType="done"
              onSubmitEditing={() => void handleSaveName()}
              className="ml-3 flex-1 text-base"
              style={{ color: colors.text }}
            />
          </View>

          <Text
            className="mb-2 text-xs font-bold uppercase tracking-wider"
            style={{ color: colors.textMuted }}
          >
            E-mail cadastrado
          </Text>
          <View
            className="mb-5 min-h-[54px] flex-row items-center rounded-2xl border px-4 py-3 opacity-80"
            style={{ borderColor: colors.border, backgroundColor: colors.background }}
          >
            <Mail size={20} color={colors.textMuted} />
            <Text className="ml-3 flex-1 text-base" style={{ color: colors.textMuted }}>
              {user?.email ?? 'Sem e-mail'}
            </Text>
          </View>

          <Pressable
            onPress={() => void handleSaveName()}
            disabled={!canSaveName}
            accessibilityState={{ disabled: !canSaveName }}
            className={`min-h-[54px] flex-row items-center justify-center gap-2 rounded-2xl py-4 ${
              canSaveName ? 'bg-primary active:opacity-85' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Save size={20} color={canSaveName ? '#FFFFFF' : colors.textMuted} />
                <Text
                  className={`text-base font-bold ${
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
          onPress={() => void handleConfirmSignOut()}
          disabled={isDeleting}
          className="min-h-[54px] flex-row items-center justify-center gap-2 rounded-2xl border border-expense/30 bg-expense/10 py-4 active:opacity-80"
          style={{ opacity: isDeleting ? 0.5 : 1 }}
        >
          <LogOut size={20} color={colors.expense} />
          <Text className="text-base font-bold text-expense">Sair da conta</Text>
        </Pressable>
        <Pressable
          onPress={() => void handleConfirmDeleteAccount()}
          disabled={isDeleting}
          accessibilityState={{ disabled: isDeleting, busy: isDeleting }}
          className="mt-3 min-h-[54px] flex-row items-center justify-center gap-2 rounded-2xl bg-expense py-4 active:opacity-80"
          style={{ opacity: isDeleting ? 0.8 : 1 }}
        >
          {isDeleting ? (
            <>
              <ActivityIndicator color="#FFFFFF" />
              <Text className="text-base font-bold text-white">Excluindo conta...</Text>
            </>
          ) : (
            <>
              <Trash2 size={20} color="#FFFFFF" />
              <Text className="text-base font-bold text-white">Excluir conta permanentemente</Text>
            </>
          )}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
import React, { useEffect, useMemo, useState } from 'react';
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
import {
  ArrowLeft,
  ChevronRight,
  LogOut,
  Mail,
  Save,
  Settings,
  User,
} from 'lucide-react-native';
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
  const { user, profile, updateProfileName, signOut } = useAuth();
  const { colors } = useAppTheme();
  const router = useRouter();

  const initialName =
    profile?.full_name ??
    (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '');

  const [fullName, setFullName] = useState(initialName);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFullName(initialName);
  }, [initialName]);

  const initials = useMemo(() => getInitials(fullName, user?.email), [fullName, user?.email]);

  async function handleSaveName() {
    setSaving(true);
    try {
      const { error } = await updateProfileName(fullName);
      if (error) {
        Alert.alert('Perfil', error);
      } else {
        Alert.alert('Perfil atualizado', 'Seu nome foi salvo com sucesso.');
      }
    } finally {
      setSaving(false);
    }
  }

  function handleConfirmSignOut() {
    Alert.alert(
      'Sair da conta',
      'Deseja encerrar sua sessão neste aparelho? Seus dados sincronizados permanecerão salvos na nuvem.',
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

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark">
      {/* Barra superior */}
      <View className="flex-row items-center justify-between px-5 py-3">
        <Pressable
          onPress={() => router.back()}
          className="flex-row items-center gap-1.5 rounded-full bg-card-light px-3 py-2 shadow-xs active:opacity-80 dark:bg-card-dark"
        >
          <ArrowLeft size={18} color="#5E35B1" />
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
            {fullName.trim() || 'Usuário MobFinance'}
          </Text>
          <Text className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {user?.email ?? ''}
          </Text>
        </View>

        {/* Edição de Nome e Visualização de E-mail */}
        <View
          className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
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
            disabled={saving}
            className="flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 active:opacity-85"
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Save size={18} color="#FFFFFF" />
                <Text className="text-sm font-bold text-white">Salvar nome</Text>
              </>
            )}
          </Pressable>
        </View>

        {/* Acesso às Configurações */}
        <Pressable
          onPress={() => router.push('/(app)/settings')}
          className="mb-5 flex-row items-center justify-between rounded-3xl bg-card-light p-5 shadow-sm active:opacity-85 dark:bg-card-dark"
          style={{ borderWidth: 1, borderColor: colors.border }}
        >
          <View className="flex-row items-center gap-3">
            <View className="h-11 w-11 items-center justify-center rounded-2xl bg-primary/15">
              <Settings size={20} color="#5E35B1" />
            </View>
            <View>
              <Text className="text-base font-bold text-slate-900 dark:text-slate-100">
                Configurações
              </Text>
              <Text className="text-xs text-slate-500 dark:text-slate-400">
                Tema, Bloqueio do App (Biometria/PIN/Desenho) e Sync
              </Text>
            </View>
          </View>
          <ChevronRight size={20} color={colors.textMuted} />
        </Pressable>

        {/* Botão de Sair */}
        <Pressable
          onPress={handleConfirmSignOut}
          className="flex-row items-center justify-center gap-2 rounded-2xl border border-expense/30 bg-expense/10 py-4 active:opacity-80"
        >
          <LogOut size={18} color="#EF4444" />
          <Text className="text-sm font-bold text-expense">Sair da conta</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

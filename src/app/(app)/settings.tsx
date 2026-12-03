import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Check,
  Cloud,
  Fingerprint,
  Grid3X3,
  Hash,
  Moon,
  RefreshCw,
  Shield,
  ShieldOff,
  Smartphone,
  Sun,
  X,
} from 'lucide-react-native';
import { PatternLockGrid } from '@/components/security/PatternLockGrid';
import { PinPad } from '@/components/security/PinPad';
import { useAuth } from '@/services/auth/AuthProvider';
import type { LockMethod } from '@/services/security/appLockStorage';
import { syncEngine } from '@/services/syncEngine';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { ThemeMode } from '@/types/database';

const THEME_OPTIONS: { label: string; value: ThemeMode; Icon: typeof Sun }[] = [
  { label: 'Claro', value: 'light', Icon: Sun },
  { label: 'Escuro', value: 'dark', Icon: Moon },
  { label: 'Sistema', value: 'system', Icon: Smartphone },
];

export default function SettingsScreen() {
  const {
    user,
    lockMethod,
    configureBiometricLock,
    configurePinLock,
    configurePatternLock,
    disableAppLock,
    lockApp,
  } = useAuth();
  const { themeMode, setThemeMode, colors } = useAppTheme();
  const router = useRouter();

  const [syncingNow, setSyncingNow] = useState(false);

  // Estado do Modal de Configuração de PIN
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [pinSize, setPinSize] = useState<4 | 6>(4);
  const [pinStep, setPinStep] = useState<'create' | 'confirm'>('create');
  const [firstPin, setFirstPin] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  // Estado do Modal de Configuração de Padrão 3x3
  const [patternModalVisible, setPatternModalVisible] = useState(false);
  const [patternStep, setPatternStep] = useState<'create' | 'confirm'>('create');
  const [firstPattern, setFirstPattern] = useState<number[]>([]);
  const [patternError, setPatternError] = useState(false);
  const [patternHint, setPatternHint] = useState('Desenhe um padrão conectando ao menos 4 pontos');

  async function handleSelectLockMethod(method: LockMethod) {
    if (method === 'none') {
      await disableAppLock();
      return;
    }

    if (method === 'biometric') {
      const { error } = await configureBiometricLock();
      if (error) {
        Alert.alert('Biometria', error);
      } else {
        Alert.alert('Segurança ativada', 'Bloqueio por biometria / senha do aparelho ativado.');
      }
      return;
    }

    if (method === 'pin') {
      setPinStep('create');
      setFirstPin('');
      setPinInput('');
      setPinError(false);
      setPinModalVisible(true);
      return;
    }

    if (method === 'pattern') {
      setPatternStep('create');
      setFirstPattern([]);
      setPatternError(false);
      setPatternHint('Desenhe um padrão conectando ao menos 4 pontos');
      setPatternModalVisible(true);
    }
  }

  async function handlePinComplete(pin: string) {
    if (pinStep === 'create') {
      setFirstPin(pin);
      setPinInput('');
      setPinStep('confirm');
      return;
    }

    if (pin !== firstPin) {
      setPinError(true);
      setTimeout(() => {
        setPinError(false);
        setPinInput('');
      }, 450);
      return;
    }

    const { error } = await configurePinLock(pin);
    setPinModalVisible(false);
    if (error) {
      Alert.alert('Erro ao salvar PIN', error);
    } else {
      Alert.alert('PIN configurado', `Bloqueio por PIN de ${pin.length} dígitos ativado.`);
    }
  }

  async function handlePatternComplete(pattern: number[]) {
    if (pattern.length < 4) {
      setPatternError(true);
      setPatternHint('Conecte pelo menos 4 pontos na grade.');
      setTimeout(() => setPatternError(false), 450);
      return;
    }

    if (patternStep === 'create') {
      setFirstPattern(pattern);
      setPatternStep('confirm');
      setPatternHint('Desenhe o mesmo padrão novamente para confirmar');
      return;
    }

    const matches =
      pattern.length === firstPattern.length &&
      pattern.every((node, index) => node === firstPattern[index]);

    if (!matches) {
      setPatternError(true);
      setPatternHint('Os padrões não coincidem. Tente novamente.');
      setTimeout(() => setPatternError(false), 450);
      return;
    }

    const { error } = await configurePatternLock(pattern);
    setPatternModalVisible(false);
    if (error) {
      Alert.alert('Erro ao salvar padrão', error);
    } else {
      Alert.alert('Padrão configurado', 'Bloqueio por desenho na grade 3x3 ativado.');
    }
  }

  async function handleForceSync() {
    if (!user?.id) return;
    setSyncingNow(true);
    try {
      const pushResult = await syncEngine.syncPendingQueue();
      const pullResult = await syncEngine.pullFromSupabase(user.id);
      const snapshot = syncEngine.getSnapshot();

      if (!snapshot.isOnline) {
        Alert.alert(
          'Sem conexão',
          'Você está offline no momento. Suas alterações serão enviadas automaticamente ao reconectar.'
        );
        return;
      }

      if (snapshot.lastError || pushResult.failed > 0) {
        Alert.alert(
          'Sincronização incompleta',
          'Alguns dados não puderam ser enviados agora. Verifique sua conexão ou tente novamente em instantes.'
        );
        return;
      }

      Alert.alert(
        'Tudo sincronizado',
        `Enviados: ${pushResult.synced} • Atualizados da nuvem: ${pullResult.pulled}.`
      );
    } finally {
      setSyncingNow(false);
    }
  }

  const lockOptions: {
    id: LockMethod;
    title: string;
    subtitle: string;
    Icon: typeof Shield;
  }[] = [
    {
      id: 'none',
      title: 'Desativado',
      subtitle: 'Abrir o aplicativo diretamente sem bloqueio',
      Icon: ShieldOff,
    },
    {
      id: 'biometric',
      title: 'Biometria nativa',
      subtitle: 'Digital, reconhecimento facial ou senha do aparelho',
      Icon: Fingerprint,
    },
    {
      id: 'pin',
      title: 'PIN numérico',
      subtitle: 'Senha numérica customizada de 4 ou 6 dígitos',
      Icon: Hash,
    },
    {
      id: 'pattern',
      title: 'Desenho (Padrão 3x3)',
      subtitle: 'Grade interativa de 9 pontos com gesto contínuo',
      Icon: Grid3X3,
    },
  ];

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

        <Text className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Configurações
        </Text>
        <View className="w-16" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        {/* Tema do Aplicativo */}
        <View
          className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
          style={{ borderWidth: 1, borderColor: colors.border }}
        >
          <Text className="mb-1 text-base font-bold text-slate-900 dark:text-slate-100">
            Aparência
          </Text>
          <Text className="mb-4 text-xs text-slate-500 dark:text-slate-400">
            Escolha entre tema claro, escuro ou acompanhar o sistema
          </Text>

          <View className="flex-row gap-2.5">
            {THEME_OPTIONS.map(({ label, value, Icon }) => {
              const selected = themeMode === value;
              return (
                <Pressable
                  key={value}
                  onPress={() => void setThemeMode(value)}
                  className={`flex-1 items-center rounded-2xl border py-3 ${
                    selected
                      ? 'border-primary bg-primary/10'
                      : 'border-slate-200 bg-background-light dark:border-slate-700 dark:bg-background-dark'
                  }`}
                >
                  <Icon size={18} color={selected ? '#5E35B1' : colors.textMuted} />
                  <Text
                    className={`mt-1.5 text-xs font-bold ${
                      selected
                        ? 'text-primary dark:text-primary-light'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Bloqueio do App */}
        <View
          className="mb-5 rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
          style={{ borderWidth: 1, borderColor: colors.border }}
        >
          <View className="mb-4 flex-row items-center justify-between">
            <View className="flex-1 pr-2">
              <Text className="text-base font-bold text-slate-900 dark:text-slate-100">
                Bloqueio do App
              </Text>
              <Text className="text-xs text-slate-500 dark:text-slate-400">
                Protege o acesso ao abrir ou voltar do segundo plano
              </Text>
            </View>
            {lockMethod !== 'none' ? (
              <Pressable
                onPress={lockApp}
                className="rounded-full bg-primary/10 px-3 py-1.5 active:opacity-75"
              >
                <Text className="text-xs font-bold text-primary dark:text-primary-light">
                  Testar
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View className="gap-2.5">
            {lockOptions.map(({ id, title, subtitle, Icon }) => {
              const active = lockMethod === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => void handleSelectLockMethod(id)}
                  className={`flex-row items-center justify-between rounded-2xl border p-3.5 ${
                    active
                      ? 'border-primary bg-primary/10'
                      : 'border-slate-200 bg-background-light dark:border-slate-700 dark:bg-background-dark'
                  }`}
                >
                  <View className="flex-1 flex-row items-center gap-3 pr-2">
                    <View
                      className={`h-10 w-10 items-center justify-center rounded-xl ${
                        active ? 'bg-primary' : 'bg-slate-200/70 dark:bg-slate-800'
                      }`}
                    >
                      <Icon size={18} color={active ? '#FFFFFF' : colors.textMuted} />
                    </View>
                    <View className="flex-1">
                      <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {title}
                      </Text>
                      <Text className="text-xs text-slate-500 dark:text-slate-400">
                        {subtitle}
                      </Text>
                    </View>
                  </View>

                  {active ? (
                    <View className="h-6 w-6 items-center justify-center rounded-full bg-primary">
                      <Check size={14} color="#FFFFFF" />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Sincronização Manual */}
        <View
          className="rounded-3xl bg-card-light p-5 shadow-sm dark:bg-card-dark"
          style={{ borderWidth: 1, borderColor: colors.border }}
        >
          <View className="mb-4 flex-row items-center gap-3">
            <View className="h-10 w-10 items-center justify-center rounded-xl bg-income/15">
              <Cloud size={20} color="#26A69A" />
            </View>
            <View className="flex-1">
              <Text className="text-base font-bold text-slate-900 dark:text-slate-100">
                Sincronização em Nuvem
              </Text>
              <Text className="text-xs text-slate-500 dark:text-slate-400">
                O MobFinance sincroniza automaticamente quando há internet
              </Text>
            </View>
          </View>

          <Pressable
            onPress={() => void handleForceSync()}
            disabled={syncingNow}
            className="flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 active:opacity-85"
          >
            {syncingNow ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <RefreshCw size={18} color="#FFFFFF" />
                <Text className="text-sm font-bold text-white">Forçar Sincronização</Text>
              </>
            )}
          </Pressable>
        </View>
      </ScrollView>

      {/* Modal de Criação de PIN */}
      <Modal
        visible={pinModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPinModalVisible(false)}
        statusBarTranslucent
      >
        <View className="flex-1 items-center justify-center bg-black/60 px-6">
          <View className="w-full max-w-sm rounded-3xl bg-card-light p-6 dark:bg-card-dark">
            <View className="mb-4 flex-row items-center justify-between">
              <Text className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {pinStep === 'create' ? 'Criar PIN' : 'Confirmar PIN'}
              </Text>
              <Pressable onPress={() => setPinModalVisible(false)}>
                <X size={20} color={colors.textMuted} />
              </Pressable>
            </View>

            {pinStep === 'create' ? (
              <View className="mb-5 flex-row gap-2">
                {([4, 6] as const).map((len) => (
                  <Pressable
                    key={len}
                    onPress={() => {
                      setPinSize(len);
                      setPinInput('');
                    }}
                    className={`flex-1 items-center rounded-xl py-2 ${
                      pinSize === len
                        ? 'bg-primary'
                        : 'bg-background-light dark:bg-background-dark'
                    }`}
                  >
                    <Text
                      className={`text-xs font-bold ${
                        pinSize === len ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {len} dígitos
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <Text className="mb-5 text-center text-xs text-slate-500 dark:text-slate-400">
              {pinError
                ? 'Os PINs não coincidem. Tente novamente.'
                : pinStep === 'create'
                  ? `Digite um PIN de ${pinSize} dígitos`
                  : 'Digite o mesmo PIN novamente para confirmar'}
            </Text>

            <PinPad
              length={pinSize}
              value={pinInput}
              onChange={setPinInput}
              onComplete={(pin) => void handlePinComplete(pin)}
              error={pinError}
            />
          </View>
        </View>
      </Modal>

      {/* Modal de Criação de Padrão 3x3 */}
      <Modal
        visible={patternModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPatternModalVisible(false)}
        statusBarTranslucent
      >
        <View className="flex-1 items-center justify-center bg-black/60 px-6">
          <View className="w-full max-w-sm items-center rounded-3xl bg-card-light p-6 dark:bg-card-dark">
            <View className="mb-2 w-full flex-row items-center justify-between">
              <Text className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {patternStep === 'create' ? 'Definir Padrão' : 'Confirmar Padrão'}
              </Text>
              <Pressable onPress={() => setPatternModalVisible(false)}>
                <X size={20} color={colors.textMuted} />
              </Pressable>
            </View>

            <Text
              className={`mb-5 text-center text-xs font-medium ${
                patternError ? 'text-expense' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {patternHint}
            </Text>

            <PatternLockGrid
              error={patternError}
              onComplete={(pattern) => void handlePatternComplete(pattern)}
            />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

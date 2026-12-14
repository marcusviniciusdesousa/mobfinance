import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as LocalAuthentication from 'expo-local-authentication';
import {
  ArrowLeft,
  Check,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  Fingerprint,
  Grid3X3,
  Hash,
  Moon,
  RotateCcw,
  Shield,
  ShieldOff,
  Smartphone,
  Sun,
  Upload,
  X,
} from 'lucide-react-native';
import { useConfirm, useToast } from '@/components/common/FeedbackProvider';
import { PatternLockGrid } from '@/components/security/PatternLockGrid';
import { PinPad } from '@/components/security/PinPad';
import { useAuth } from '@/services/auth/AuthProvider';
import { notifyDataChanged } from '@/services/dataRefresh';
import {
  exportFullBackupFile,
  pickAndImportMobillsCsv,
  pickAndRestoreFullBackup,
} from '@/services/migration/backupService';
import {
  isWeakPin,
  setHideBalancesPreference,
} from '@/services/security/appLockStorage';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { ThemeMode } from '@/types/database';
import { clearAllUserRecords } from '@/services/supabaseRepository';

type LockMethod = 'none' | 'pin' | 'pattern';
type BiometricStatus = 'checking' | 'available' | 'not_enrolled' | 'unavailable';

const THEME_OPTIONS: { label: string; value: ThemeMode; Icon: typeof Sun }[] = [
  { label: 'Claro', value: 'light', Icon: Sun },
  { label: 'Escuro', value: 'dark', Icon: Moon },
  { label: 'Sistema', value: 'system', Icon: Smartphone },
];

function getBiometricAvailabilityText(status: BiometricStatus): string {
  switch (status) {
    case 'available':
      return 'Biometria disponível neste aparelho';
    case 'not_enrolled':
      return 'Nenhuma biometria cadastrada neste aparelho';
    case 'unavailable':
      return 'Biometria indisponível neste aparelho';
    default:
      return 'Verificando biometria do aparelho...';
  }
}

export default function SettingsScreen() {
  const {
    user,
    lockSettings,
    refreshProfile,
    updateBiometricLock,
    configurePinLock,
    configurePatternLock,
    disableAppLock,
  } = useAuth();
  const lockMethod: LockMethod =
    lockSettings.enabled && (lockSettings.type === 'pin' || lockSettings.type === 'pattern')
      ? lockSettings.type
      : 'none';
  const hasPin = lockMethod === 'pin';
  const hasPattern = lockMethod === 'pattern';
  const { themeMode, setThemeMode, colors } = useAppTheme();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const params = useLocalSearchParams<{ action?: string }>();
  const handledActionRef = useRef<string | null>(null);

  const [clearingRecords, setClearingRecords] = useState(false);
  const [migratingAction, setMigratingAction] = useState<'csv' | 'export' | 'restore' | null>(null);
  const [biometricStatus, setBiometricStatus] = useState<BiometricStatus>('checking');

  // Estado do Modal de Configuração de PIN
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [pinSize, setPinSize] = useState<4 | 6>(4);
  const [pinStep, setPinStep] = useState<'create' | 'confirm'>('create');
  const [firstPin, setFirstPin] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [pinHint, setPinHint] = useState<string | null>(null);

  // Estado do Modal de Configuração de Padrão 3x3
  const [patternModalVisible, setPatternModalVisible] = useState(false);
  const [patternStep, setPatternStep] = useState<'create' | 'confirm'>('create');
  const [firstPattern, setFirstPattern] = useState<number[]>([]);
  const [patternError, setPatternError] = useState(false);
  const [patternHint, setPatternHint] = useState('Desenhe um padrão conectando ao menos 4 pontos');

  // Disponibilidade de biometria no dispositivo
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const hasHardware = await LocalAuthentication.hasHardwareAsync();
        if (!hasHardware) {
          if (active) setBiometricStatus('unavailable');
          return;
        }
        const enrolled = await LocalAuthentication.isEnrolledAsync();
        if (active) setBiometricStatus(enrolled ? 'available' : 'not_enrolled');
      } catch {
        if (active) setBiometricStatus('unavailable');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleImportMobillsCsv = useCallback(async () => {
    if (!user?.id) return;
    setMigratingAction('csv');
    try {
      const summary = await pickAndImportMobillsCsv(user.id);
      if (!summary) return;

      notifyDataChanged();

      showToast({
        type: 'success',
        title: 'Importação concluída!',
        message: `${summary.importedCount} transações importadas (${summary.createdAccounts} contas e ${summary.createdCategories} categorias criadas; ${summary.skippedCount} ignoradas).`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Erro ao importar CSV',
        message: err instanceof Error ? err.message : 'Não foi possível ler o arquivo selecionado.',
      });
    } finally {
      setMigratingAction(null);
    }
  }, [showToast, user?.id]);

  const handleExportBackup = useCallback(async () => {
    if (!user?.id) return;
    setMigratingAction('export');
    try {
      await exportFullBackupFile(user.id);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Erro ao exportar backup',
        message: err instanceof Error ? err.message : 'Não foi possível gerar o arquivo de backup.',
      });
    } finally {
      setMigratingAction(null);
    }
  }, [showToast, user?.id]);

  useEffect(() => {
    const action = typeof params.action === 'string' ? params.action : null;

    if (!action) {
      // Parâmetro limpo: permite que o mesmo deep link seja disparado novamente no futuro.
      handledActionRef.current = null;
      return;
    }
    if (!user?.id || handledActionRef.current === action) return;
    handledActionRef.current = action;

    // Consome o parâmetro para não reexecutar ao voltar/rerenderizar a tela.
    router.setParams({ action: undefined });

    if (action === 'import-csv') {
      void handleImportMobillsCsv();
    } else if (action === 'export-backup') {
      void handleExportBackup();
    }
  }, [params.action, user?.id, router, handleImportMobillsCsv, handleExportBackup]);

  async function handleToggleBiometric() {
    if (!lockSettings.biometricEnabled && biometricStatus !== 'available') {
      showToast({
        type: 'info',
        title: 'Biometria',
        message:
          biometricStatus === 'not_enrolled'
            ? 'Cadastre uma digital ou reconhecimento facial nas configurações do aparelho para usar este recurso.'
            : biometricStatus === 'checking'
              ? 'Verificando a disponibilidade da biometria. Tente novamente em instantes.'
              : 'Este aparelho não possui hardware de biometria compatível.',
      });
      return;
    }

    try {
      await updateBiometricLock(!lockSettings.biometricEnabled);
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Biometria',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    }
  }

  async function handleSelectLockMethod(method: LockMethod) {
    if (method === 'none') {
      try {
        await disableAppLock();
        showToast({
          type: 'success',
          title: 'Bloqueio desativado',
        });
      } catch (error) {
        showToast({
          type: 'error',
          title: 'Não foi possível desativar o bloqueio',
          message: error instanceof Error ? error.message : 'Tente novamente.',
        });
      }
      return;
    }

    if (method === 'pin') {
      setPinStep('create');
      setFirstPin('');
      setPinInput('');
      setPinError(false);
      setPinHint(null);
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
      if (isWeakPin(pin)) {
        setPinError(true);
        setPinHint('Evite sequências simples (ex.: 1234) ou dígitos repetidos.');
        setTimeout(() => {
          setPinError(false);
          setPinInput('');
        }, 450);
        return;
      }

      setPinHint(null);
      setFirstPin(pin);
      setPinInput('');
      setPinStep('confirm');
      return;
    }

    if (pin !== firstPin) {
      setPinError(true);
      setPinHint('Os PINs não coincidem. Tente novamente.');
      setTimeout(() => {
        setPinError(false);
        setPinInput('');
      }, 450);
      return;
    }

    try {
      await configurePinLock(pin, lockSettings.biometricEnabled);
      setPinModalVisible(false);
      showToast({
        type: 'success',
        title: 'PIN configurado',
        message: `Bloqueio por PIN de ${pin.length} dígitos ativado.`,
      });
    } catch (error) {
      setPinModalVisible(false);
      showToast({
        type: 'error',
        title: 'Erro ao salvar PIN',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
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

    try {
      await configurePatternLock(pattern, lockSettings.biometricEnabled);
      setPatternModalVisible(false);
      showToast({
        type: 'success',
        title: 'Padrão configurado',
        message: 'Bloqueio por desenho na grade 3x3 ativado.',
      });
    } catch (error) {
      setPatternModalVisible(false);
      showToast({
        type: 'error',
        title: 'Erro ao salvar padrão',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    }
  }

  async function handleRestoreBackup() {
    if (!user?.id) return;
    const accepted = await confirm({
      title: 'Restaurar Backup Completo',
      message:
        'Os registros do arquivo de backup serão mesclados/atualizados na sua conta na nuvem. Deseja continuar?',
      confirmText: 'Selecionar arquivo',
      cancelText: 'Cancelar',
    });
    if (!accepted) return;

    setMigratingAction('restore');
    try {
      const summary = await pickAndRestoreFullBackup(user.id);
      if (!summary) return;

      notifyDataChanged();

      showToast({
        type: 'success',
        title: 'Backup restaurado!',
        message: `${summary.accountsCount} contas, ${summary.categoriesCount} categorias, ${summary.transactionsCount} transações e ${summary.cardsCount} cartões restaurados.`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Erro na restauração',
        message: err instanceof Error ? err.message : 'Arquivo de backup inválido.',
      });
    } finally {
      setMigratingAction(null);
    }
  }

  async function handleClearAllRecords() {
    if (!user?.id || clearingRecords) return;
    const currentUserId = user.id;

    const accepted = await confirm({
      title: 'Limpar todos os registros?',
      message:
        'Todos os lançamentos, contas, cartões, faturas, categorias, metas, orçamentos e marcadores serão removidos permanentemente da nuvem, deixando o app como um novo usuário. Deseja continuar?',
      confirmText: 'Limpar tudo',
      cancelText: 'Cancelar',
      destructive: true,
    });
    if (!accepted) return;

    setClearingRecords(true);
    try {
      await clearAllUserRecords(currentUserId);
      await setHideBalancesPreference(false, currentUserId);
      await refreshProfile();
      notifyDataChanged();
      showToast({
        type: 'success',
        title: 'Registros limpos',
        message: 'Todos os dados foram removidos da sua conta com sucesso.',
      });
    } catch (error) {
      // Mesmo em falha parcial, atualiza as telas para refletir o estado real da nuvem.
      notifyDataChanged();
      showToast({
        type: 'error',
        title: 'Não foi possível limpar os registros',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    } finally {
      setClearingRecords(false);
    }
  }

  const lockOptions: {
    id: LockMethod;
    title: string;
    subtitle: string;
    badge?: string;
    Icon: typeof Shield;
  }[] = [
    {
      id: 'none',
      title: 'Desativado',
      subtitle: 'Abrir o aplicativo diretamente sem bloqueio',
      Icon: ShieldOff,
    },
    {
      id: 'pin',
      title: 'PIN numérico',
      subtitle: 'Senha numérica customizada de 4 ou 6 dígitos',
      badge: hasPin ? 'Alterar' : undefined,
      Icon: Hash,
    },
    {
      id: 'pattern',
      title: 'Desenho (Padrão 3x3)',
      subtitle: 'Grade interativa de 9 pontos com gesto contínuo',
      badge: hasPattern ? 'Alterar' : undefined,
      Icon: Grid3X3,
    },
  ];

  const biometricBlocked = !lockSettings.biometricEnabled && biometricStatus !== 'available';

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
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          className="h-12 w-12 items-center justify-center rounded-full active:opacity-80"
          style={cardSurfaceStyle}
        >
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>

        <Text className="text-2xl font-extrabold" style={{ color: colors.text }}>
          Configurações
        </Text>
        <View className="w-12" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        {/* Tema do Aplicativo */}
        <View className="mb-5 rounded-3xl p-5" style={cardSurfaceStyle}>
          <Text className="mb-1 text-lg font-bold" style={{ color: colors.text }}>
            Aparência
          </Text>
          <Text className="mb-4 text-sm" style={{ color: colors.textMuted }}>
            Escolha entre tema claro, escuro ou acompanhar o sistema
          </Text>

          <View className="flex-row gap-2.5">
            {THEME_OPTIONS.map(({ label, value, Icon }) => {
              const selected = themeMode === value;
              return (
                <Pressable
                  key={value}
                  onPress={() => void setThemeMode(value)}
                  className={`min-h-[64px] flex-1 items-center justify-center rounded-2xl border py-3.5 ${
                    selected
                      ? 'border-primary bg-primary/10'
                      : 'border-slate-200 bg-background-light dark:border-slate-700 dark:bg-background-dark'
                  }`}
                >
                  <Icon size={20} color={selected ? colors.primary : colors.textMuted} />
                  <Text
                    className={`mt-1.5 text-sm font-bold ${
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
        <View className="mb-5 rounded-3xl p-5" style={cardSurfaceStyle}>
          <View className="mb-4 flex-row items-center justify-between">
            <View className="flex-1 pr-2">
              <Text className="text-lg font-bold" style={{ color: colors.text }}>
                Bloqueio do App
              </Text>
              <Text className="mt-0.5 text-sm" style={{ color: colors.textMuted }}>
                Protege o acesso ao abrir ou voltar do segundo plano
              </Text>
            </View>
          </View>

          <View className="gap-2.5">
            {lockOptions.map(({ id, title, subtitle, badge, Icon }) => {
              const active = lockMethod === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => void handleSelectLockMethod(id)}
                  className={`min-h-[68px] flex-row items-center justify-between rounded-2xl border p-4 ${
                    active
                      ? 'border-primary bg-primary/10'
                      : 'border-slate-200 bg-background-light dark:border-slate-700 dark:bg-background-dark'
                  }`}
                >
                  <View className="flex-1 flex-row items-center gap-3.5 pr-2">
                    <View
                      className={`h-11 w-11 items-center justify-center rounded-xl ${
                        active ? 'bg-primary' : 'bg-slate-200/70 dark:bg-slate-800'
                      }`}
                    >
                      <Icon size={20} color={active ? '#FFFFFF' : colors.textMuted} />
                    </View>
                    <View className="flex-1">
                      <View className="flex-row items-center gap-2">
                        <Text className="text-base font-bold" style={{ color: colors.text }}>
                          {title}
                        </Text>
                        {badge ? (
                          <View className="rounded-full bg-primary/15 px-2.5 py-0.5">
                            <Text className="text-xs font-bold text-primary dark:text-primary-light">
                              {badge}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text className="mt-0.5 text-sm" style={{ color: colors.textMuted }}>
                        {subtitle}
                      </Text>
                    </View>
                  </View>

                  {active ? (
                    <View className="h-7 w-7 items-center justify-center rounded-full bg-primary">
                      <Check size={15} color="#FFFFFF" />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}

            {lockMethod !== 'none' ? (
              <Pressable
                onPress={() => void handleToggleBiometric()}
                accessibilityState={{ disabled: biometricBlocked }}
                style={{ opacity: biometricBlocked ? 0.6 : 1 }}
                className={`min-h-[68px] flex-row items-center justify-between rounded-2xl border p-4 ${
                  lockSettings.biometricEnabled
                    ? 'border-primary bg-primary/10'
                    : 'border-slate-200 bg-background-light dark:border-slate-700 dark:bg-background-dark'
                }`}
              >
                <View className="flex-1 flex-row items-center gap-3.5 pr-2">
                  <View
                    className={`h-11 w-11 items-center justify-center rounded-xl ${
                      lockSettings.biometricEnabled
                        ? 'bg-primary'
                        : 'bg-slate-200/70 dark:bg-slate-800'
                    }`}
                  >
                    <Fingerprint
                      size={20}
                      color={lockSettings.biometricEnabled ? '#FFFFFF' : colors.textMuted}
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="text-base font-bold" style={{ color: colors.text }}>
                      Desbloquear com biometria
                    </Text>
                    <Text className="mt-0.5 text-sm" style={{ color: colors.textMuted }}>
                      {getBiometricAvailabilityText(biometricStatus)} • Digital ou reconhecimento
                      facial como alternativa ao {lockMethod === 'pin' ? 'PIN' : 'padrão'}
                    </Text>
                  </View>
                </View>
                {lockSettings.biometricEnabled ? (
                  <View className="h-7 w-7 items-center justify-center rounded-full bg-primary">
                    <Check size={15} color="#FFFFFF" />
                  </View>
                ) : null}
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Migração & Backup Completo */}
        <View className="rounded-3xl p-5" style={cardSurfaceStyle}>
          <View className="mb-4 flex-row items-center gap-3.5">
            <View className="h-11 w-11 items-center justify-center rounded-xl bg-primary/15">
              <DatabaseBackup size={22} color={colors.primary} />
            </View>
            <View className="flex-1">
              <Text className="text-lg font-bold" style={{ color: colors.text }}>
                Migração & Backup
              </Text>
              <Text className="mt-0.5 text-sm" style={{ color: colors.textMuted }}>
                Importe seu histórico do Mobills (.csv) ou faça backup total (.json)
              </Text>
            </View>
          </View>

          <View className="gap-3">
            <Pressable
              onPress={() => void handleImportMobillsCsv()}
              disabled={migratingAction !== null}
              className="min-h-[54px] flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-4 active:opacity-85"
            >
              {migratingAction === 'csv' ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <FileSpreadsheet size={20} color="#FFFFFF" />
                  <Text className="text-base font-bold text-white">
                    Importar CSV do Mobills
                  </Text>
                </>
              )}
            </Pressable>

            <View className="flex-row gap-2.5">
              <Pressable
                onPress={() => void handleExportBackup()}
                disabled={migratingAction !== null}
                className="min-h-[50px] flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-background-light py-3.5 active:opacity-80 dark:border-slate-700 dark:bg-background-dark"
              >
                {migratingAction === 'export' ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <>
                    <Download size={18} color={colors.primary} />
                    <Text className="text-sm font-bold text-primary dark:text-primary-light">
                      Exportar Backup
                    </Text>
                  </>
                )}
              </Pressable>

              <Pressable
                onPress={() => void handleRestoreBackup()}
                disabled={migratingAction !== null}
                className="min-h-[50px] flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-background-light py-3.5 active:opacity-80 dark:border-slate-700 dark:bg-background-dark"
              >
                {migratingAction === 'restore' ? (
                  <ActivityIndicator color={colors.income} />
                ) : (
                  <>
                    <Upload size={18} color={colors.income} />
                    <Text className="text-sm font-bold" style={{ color: colors.text }}>
                      Restaurar Backup
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </View>

        <Pressable
          onPress={() => void handleClearAllRecords()}
          disabled={clearingRecords}
          className="mt-5 min-h-[54px] flex-row items-center justify-center gap-2 rounded-2xl border border-expense/40 bg-expense/10 py-4 active:opacity-80 disabled:opacity-60"
        >
          {clearingRecords ? (
            <>
              <ActivityIndicator color={colors.expense} />
              <Text className="text-base font-bold text-expense">
                Limpando registros...
              </Text>
            </>
          ) : (
            <>
              <RotateCcw size={20} color={colors.expense} />
              <Text className="text-base font-bold text-expense">Limpar todos os registros</Text>
            </>
          )}
        </Pressable>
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
          <View className="w-full max-w-sm rounded-3xl p-6" style={{ backgroundColor: colors.card }}>
            <View className="mb-4 flex-row items-center justify-between">
              <Text className="text-xl font-bold" style={{ color: colors.text }}>
                {pinStep === 'create' ? 'Criar PIN' : 'Confirmar PIN'}
              </Text>
              <Pressable onPress={() => setPinModalVisible(false)} className="p-1">
                <X size={22} color={colors.textMuted} />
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
                      setPinHint(null);
                    }}
                    className={`min-h-[42px] flex-1 items-center justify-center rounded-xl py-2.5 ${
                      pinSize === len
                        ? 'bg-primary'
                        : 'bg-background-light dark:bg-background-dark'
                    }`}
                  >
                    <Text
                      className={`text-sm font-bold ${
                        pinSize === len ? 'text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {len} dígitos
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <Text
              className={`mb-5 text-center text-sm ${
                pinError
                  ? 'font-semibold text-expense'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {pinHint
                ? pinHint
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
          <View
            className="w-full max-w-sm items-center rounded-3xl p-6"
            style={{ backgroundColor: colors.card }}
          >
            <View className="mb-2 w-full flex-row items-center justify-between">
              <Text className="text-xl font-bold" style={{ color: colors.text }}>
                {patternStep === 'create' ? 'Definir Padrão' : 'Confirmar Padrão'}
              </Text>
              <Pressable onPress={() => setPatternModalVisible(false)} className="p-1">
                <X size={22} color={colors.textMuted} />
              </Pressable>
            </View>

            <Text
              className={`mb-5 text-center text-sm font-medium ${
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
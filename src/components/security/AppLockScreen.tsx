import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Pressable, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Fingerprint, Grid3X3, Hash, Lock, ShieldCheck } from 'lucide-react-native';
import { PatternLockGrid } from '@/components/security/PatternLockGrid';
import { PinPad } from '@/components/security/PinPad';
import { useAuth } from '@/services/auth/AuthProvider';
import {
  getLockoutState,
  recordFailedLockAttempt,
  resetLockAttempts,
  type LockMethod,
} from '@/services/security/appLockStorage';
import { useAppTheme } from '@/theme/ThemeProvider';

export function AppLockScreen() {
  const {
    user,
    lockMethod,
    pinLength,
    hasPin,
    hasPattern,
    biometricAvailable,
    isAuthenticatingBiometrics,
    unlockWithBiometrics,
    verifyPin,
    verifyPattern,
    unlockDirect,
    signOut,
  } = useAuth();
  const { colors } = useAppTheme();

  const [activeMode, setActiveMode] = useState<LockMethod>(
    lockMethod === 'none' ? 'biometric' : lockMethod
  );
  const [pinValue, setPinValue] = useState('');
  const [errorState, setErrorState] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const promptedRef = useRef(false);

  useEffect(() => {
    setActiveMode(lockMethod === 'none' ? 'biometric' : lockMethod);
  }, [lockMethod]);

  // Impede que o botão Voltar do Android navegue por baixo da tela de bloqueio.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);

  // Carrega bloqueio temporário persistido no dispositivo (anti-força bruta)
  useEffect(() => {
    let mounted = true;
    void getLockoutState(user?.id ?? null).then((state) => {
      if (!mounted) return;
      if (state.remainingSeconds > 0) {
        setCooldownSeconds(state.remainingSeconds);
        setErrorMessage(
          `Muitas tentativas incorretas. Aguarde ${state.remainingSeconds}s para tentar novamente.`
        );
      }
    });
    return () => {
      mounted = false;
    };
  }, [user?.id]);

  // Contagem regressiva em tempo real quando bloqueado temporariamente
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => {
        if (prev <= 1) {
          setErrorMessage(null);
          return 0;
        }
        const next = prev - 1;
        setErrorMessage(
          `Muitas tentativas incorretas. Aguarde ${next}s para tentar novamente.`
        );
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (biometricAvailable && !promptedRef.current) {
      promptedRef.current = true;
      void unlockWithBiometrics();
    }
  }, [biometricAvailable, unlockWithBiometrics]);

  const isTemporarilyLocked = cooldownSeconds > 0;

  async function handlePinComplete(pin: string) {
    if (isTemporarilyLocked) return;
    setErrorMessage(null);
    const uid = user?.id ?? null;
    const valid = await verifyPin(pin);
    if (valid) {
      await resetLockAttempts(uid);
      setPinValue('');
      unlockDirect();
      return;
    }

    const lockout = await recordFailedLockAttempt(uid);
    setErrorState(true);
    if (lockout.remainingSeconds > 0) {
      setCooldownSeconds(lockout.remainingSeconds);
      setErrorMessage(
        `Muitas tentativas incorretas. Aguarde ${lockout.remainingSeconds}s para tentar novamente.`
      );
    } else {
      setErrorMessage(`PIN incorreto (${lockout.failedAttempts}/5 tentativas).`);
    }
    setTimeout(() => {
      setErrorState(false);
      setPinValue('');
    }, 450);
  }

  async function handlePatternComplete(pattern: number[]) {
    if (isTemporarilyLocked) return;
    setErrorMessage(null);
    if (pattern.length < 4) {
      setErrorState(true);
      setErrorMessage('Conecte pelo menos 4 pontos.');
      setTimeout(() => setErrorState(false), 450);
      return;
    }

    const uid = user?.id ?? null;
    const valid = await verifyPattern(pattern);
    if (valid) {
      await resetLockAttempts(uid);
      unlockDirect();
      return;
    }

    const lockout = await recordFailedLockAttempt(uid);
    setErrorState(true);
    if (lockout.remainingSeconds > 0) {
      setCooldownSeconds(lockout.remainingSeconds);
      setErrorMessage(
        `Muitas tentativas incorretas. Aguarde ${lockout.remainingSeconds}s para tentar novamente.`
      );
    } else {
      setErrorMessage(`Padrão incorreto (${lockout.failedAttempts}/5 tentativas).`);
    }
    setTimeout(() => setErrorState(false), 450);
  }

  async function handleBiometricUnlock() {
    setErrorMessage(null);
    const ok = await unlockWithBiometrics();
    if (ok) {
      await resetLockAttempts(user?.id ?? null);
      setCooldownSeconds(0);
    } else {
      setErrorMessage('Autenticação não concluída. Tente novamente ou use outro método.');
    }
  }

  function handleConfirmSignOut() {
    Alert.alert(
      'Sair da conta?',
      'Para acessar seus dados novamente será necessário informar seu e-mail e senha. Deseja sair?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sair da conta',
          style: 'destructive',
          onPress: () => {
            void signOut();
          },
        },
      ]
    );
  }

  const canSwitchToPin = hasPin && activeMode !== 'pin';
  const canSwitchToPattern = hasPattern && activeMode !== 'pattern';
  const canSwitchToBio = biometricAvailable && activeMode !== 'biometric';

  return (
    <Animated.View
      entering={FadeIn.duration(180)}
      exiting={FadeOut.duration(150)}
      className="absolute inset-0 z-50 flex-1 items-center justify-center px-6"
      style={{ backgroundColor: colors.background }}
    >
      <View className="w-full max-w-sm items-center">
        <View className="mb-4 h-16 w-16 items-center justify-center rounded-2xl bg-primary shadow-md">
          <ShieldCheck size={32} color="#FFFFFF" />
        </View>

        <Text className="mb-1 text-center text-2xl font-bold text-slate-900 dark:text-slate-100">
          MobFinance Protegido
        </Text>
        <Text className="mb-6 text-center text-sm text-slate-500 dark:text-slate-400">
          {activeMode === 'pin'
            ? `Digite seu PIN de ${pinLength} dígitos para continuar`
            : activeMode === 'pattern'
              ? 'Desenhe o seu padrão de desbloqueio'
              : 'Confirme sua identidade para acessar suas finanças'}
        </Text>

        {errorMessage ? (
          <View className="mb-4 w-full rounded-2xl border border-expense/30 bg-expense/10 px-4 py-2.5">
            <Text className="text-center text-xs font-semibold text-expense">{errorMessage}</Text>
          </View>
        ) : null}

        {activeMode === 'pin' ? (
          <PinPad
            length={pinLength}
            value={pinValue}
            onChange={setPinValue}
            onComplete={(pin) => void handlePinComplete(pin)}
            error={errorState}
            disabled={isTemporarilyLocked}
            showBiometricButton={biometricAvailable}
            onBiometricPress={() => void handleBiometricUnlock()}
          />
        ) : activeMode === 'pattern' ? (
          <PatternLockGrid
            error={errorState}
            disabled={isTemporarilyLocked}
            onComplete={(pattern) => void handlePatternComplete(pattern)}
          />
        ) : (
          <View className="w-full rounded-3xl bg-card-light p-6 shadow-sm dark:bg-card-dark">
            <Pressable
              onPress={() => void handleBiometricUnlock()}
              disabled={isAuthenticatingBiometrics}
              className="flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-4 active:opacity-85"
            >
              {isAuthenticatingBiometrics ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Lock size={18} color="#FFFFFF" />
                  <Text className="text-base font-semibold text-white">
                    Desbloquear com Biometria
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        )}

        {/* Opções de fallback caso outros métodos estejam configurados */}
        {(canSwitchToPin || canSwitchToPattern || canSwitchToBio) ? (
          <View className="mt-6 flex-row flex-wrap items-center justify-center gap-3">
            {canSwitchToBio ? (
              <Pressable
                onPress={() => {
                  setActiveMode('biometric');
                  void handleBiometricUnlock();
                }}
                className="flex-row items-center gap-1.5 rounded-full bg-primary/10 px-3.5 py-2"
              >
                <Fingerprint size={14} color={colors.primary} />
                <Text className="text-xs font-semibold text-primary dark:text-primary-light">
                  Biometria
                </Text>
              </Pressable>
            ) : null}

            {canSwitchToPin ? (
              <Pressable
                onPress={() => {
                  if (!isTemporarilyLocked) setErrorMessage(null);
                  setPinValue('');
                  setActiveMode('pin');
                }}
                className="flex-row items-center gap-1.5 rounded-full bg-primary/10 px-3.5 py-2"
              >
                <Hash size={14} color={colors.primary} />
                <Text className="text-xs font-semibold text-primary dark:text-primary-light">
                  Usar PIN
                </Text>
              </Pressable>
            ) : null}

            {canSwitchToPattern ? (
              <Pressable
                onPress={() => {
                  if (!isTemporarilyLocked) setErrorMessage(null);
                  setActiveMode('pattern');
                }}
                className="flex-row items-center gap-1.5 rounded-full bg-primary/10 px-3.5 py-2"
              >
                <Grid3X3 size={14} color={colors.primary} />
                <Text className="text-xs font-semibold text-primary dark:text-primary-light">
                  Usar Padrão
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <Pressable onPress={handleConfirmSignOut} className="mt-6 py-2">
          <Text className="text-sm font-medium text-primary-light">Sair da conta</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Fingerprint, Grid3X3, Hash, Lock, ShieldCheck } from 'lucide-react-native';
import { PatternLockGrid } from '@/components/security/PatternLockGrid';
import { PinPad } from '@/components/security/PinPad';
import { useAuth } from '@/services/auth/AuthProvider';
import type { LockMethod } from '@/services/security/appLockStorage';
import { useAppTheme } from '@/theme/ThemeProvider';

export function AppLockScreen() {
  const {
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
  const promptedRef = useRef(false);

  useEffect(() => {
    setActiveMode(lockMethod === 'none' ? 'biometric' : lockMethod);
  }, [lockMethod]);

  useEffect(() => {
    if (lockMethod === 'biometric' && !promptedRef.current) {
      promptedRef.current = true;
      void unlockWithBiometrics();
    }
  }, [lockMethod, unlockWithBiometrics]);

  async function handlePinComplete(pin: string) {
    setErrorMessage(null);
    const valid = await verifyPin(pin);
    if (valid) {
      setPinValue('');
      unlockDirect();
      return;
    }

    setErrorState(true);
    setErrorMessage('PIN incorreto. Tente novamente.');
    setTimeout(() => {
      setErrorState(false);
      setPinValue('');
    }, 450);
  }

  async function handlePatternComplete(pattern: number[]) {
    setErrorMessage(null);
    if (pattern.length < 4) {
      setErrorState(true);
      setErrorMessage('Conecte pelo menos 4 pontos.');
      setTimeout(() => setErrorState(false), 450);
      return;
    }

    const valid = await verifyPattern(pattern);
    if (valid) {
      unlockDirect();
      return;
    }

    setErrorState(true);
    setErrorMessage('Padrão incorreto. Tente novamente.');
    setTimeout(() => setErrorState(false), 450);
  }

  async function handleBiometricUnlock() {
    setErrorMessage(null);
    const ok = await unlockWithBiometrics();
    if (!ok) {
      setErrorMessage('Autenticação não concluída. Tente novamente ou use outro método.');
    }
  }

  const canSwitchToPin = hasPin && activeMode !== 'pin';
  const canSwitchToPattern = hasPattern && activeMode !== 'pattern';
  const canSwitchToBio = biometricAvailable && activeMode !== 'biometric';

  return (
    <Animated.View
      entering={FadeIn.duration(180)}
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
            showBiometricButton={biometricAvailable}
            onBiometricPress={() => void handleBiometricUnlock()}
          />
        ) : activeMode === 'pattern' ? (
          <PatternLockGrid
            error={errorState}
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
                <Fingerprint size={14} color="#5E35B1" />
                <Text className="text-xs font-semibold text-primary dark:text-primary-light">
                  Biometria
                </Text>
              </Pressable>
            ) : null}

            {canSwitchToPin ? (
              <Pressable
                onPress={() => {
                  setErrorMessage(null);
                  setPinValue('');
                  setActiveMode('pin');
                }}
                className="flex-row items-center gap-1.5 rounded-full bg-primary/10 px-3.5 py-2"
              >
                <Hash size={14} color="#5E35B1" />
                <Text className="text-xs font-semibold text-primary dark:text-primary-light">
                  Usar PIN
                </Text>
              </Pressable>
            ) : null}

            {canSwitchToPattern ? (
              <Pressable
                onPress={() => {
                  setErrorMessage(null);
                  setActiveMode('pattern');
                }}
                className="flex-row items-center gap-1.5 rounded-full bg-primary/10 px-3.5 py-2"
              >
                <Grid3X3 size={14} color="#5E35B1" />
                <Text className="text-xs font-semibold text-primary dark:text-primary-light">
                  Usar Padrão
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <Pressable onPress={() => void signOut()} className="mt-6 py-2">
          <Text className="text-sm font-medium text-primary-light">Sair da conta</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}

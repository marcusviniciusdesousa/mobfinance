import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import type { Session, User } from '@supabase/supabase-js';
import {
  deleteUserAccountCascadeOffline,
  getLocalProfile,
  initializeDatabase,
  upsertLocalProfile,
} from '@/database/sqlite';
import {
  clearAllAppLockSecrets,
  getAppLockConfig,
  isWeakPin,
  saveLockMethod,
  savePatternSecret,
  savePinSecret,
  verifyPatternSecret,
  verifyPinSecret,
  type LockMethod,
} from '@/services/security/appLockStorage';
import { supabase } from '@/services/supabase';
import { syncEngine } from '@/services/syncEngine';
import { DEFAULT_HOME_CARDS_CONFIG, type Profile } from '@/types/database';
import { translateAuthError } from '@/utils/authErrors';

interface AuthActionResult {
  error: string | null;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  isLoading: boolean;
  lockMethod: LockMethod;
  pinLength: 4 | 6;
  hasPin: boolean;
  hasPattern: boolean;
  biometricAvailable: boolean;
  biometricEnabled: boolean;
  isLocked: boolean;
  isAuthenticatingBiometrics: boolean;
  signIn: (email: string, password: string) => Promise<AuthActionResult>;
  signUp: (fullName: string, email: string, password: string) => Promise<AuthActionResult>;
  resetPassword: (email: string) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<AuthActionResult>;
  refreshProfile: () => void;
  updateProfileName: (fullName: string) => Promise<AuthActionResult>;
  configureBiometricLock: () => Promise<AuthActionResult>;
  configurePinLock: (pin: string) => Promise<AuthActionResult>;
  configurePatternLock: (pattern: number[]) => Promise<AuthActionResult>;
  disableAppLock: () => Promise<void>;
  verifyPin: (pin: string) => Promise<boolean>;
  verifyPattern: (pattern: number[]) => Promise<boolean>;
  unlockWithBiometrics: () => Promise<boolean>;
  unlockDirect: () => void;
  lockApp: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function checkBiometricAvailability(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    return level !== LocalAuthentication.SecurityLevel.NONE;
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lockMethod, setLockMethod] = useState<LockMethod>('none');
  const [pinLength, setPinLength] = useState<4 | 6>(4);
  const [hasPin, setHasPin] = useState(false);
  const [hasPattern, setHasPattern] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [isAuthenticatingBiometrics, setIsAuthenticatingBiometrics] = useState(false);

  const appStateRef = useRef<string | null | undefined>(AppState.currentState);
  const isAuthenticatingRef = useRef(false);
  const lockMethodRef = useRef<LockMethod>('none');
  const hasSessionRef = useRef(false);

  useEffect(() => {
    lockMethodRef.current = lockMethod;
  }, [lockMethod]);

  useEffect(() => {
    hasSessionRef.current = Boolean(session);
  }, [session]);

  const refreshProfile = useCallback(() => {
    if (!session?.user?.id) {
      setProfile(null);
      return;
    }
    setProfile(getLocalProfile(session.user.id));
  }, [session?.user?.id]);

  const ensureLocalProfileAndSync = useCallback(async (currentUser: User, lockActive?: boolean) => {
    try {
      initializeDatabase();
      let local = getLocalProfile(currentUser.id);
      if (!local) {
        const fullName =
          typeof currentUser.user_metadata?.full_name === 'string'
            ? currentUser.user_metadata.full_name
            : null;

        local = upsertLocalProfile(
          {
            id: currentUser.id,
            email: currentUser.email ?? '',
            full_name: fullName,
            default_account_id: null,
            planning_cc_mode: 'due_date',
            biometric_enabled: lockActive ?? false,
            theme_mode: 'system',
            home_cards_config: DEFAULT_HOME_CARDS_CONFIG,
          },
          true
        );
      }

      setProfile(local);

      // 1º: Envia alterações/exclusões pendentes locais para a nuvem antes de baixar dados
      await syncEngine.syncPendingQueue();
      // 2º: Só depois sincroniza registros atualizados do Supabase
      await syncEngine.pullFromSupabase(currentUser.id);
      setProfile(getLocalProfile(currentUser.id));
    } catch {
      // Operação offline-first: falhas de rede durante bootstrap não impedem o uso local
    }
  }, []);

  const syncLockStateToProfile = useCallback(
    (enabled: boolean) => {
      if (!session?.user) return;
      const existing = getLocalProfile(session.user.id);
      const updated = upsertLocalProfile(
        {
          id: session.user.id,
          email: existing?.email ?? session.user.email ?? '',
          full_name:
            existing?.full_name ??
            (typeof session.user.user_metadata?.full_name === 'string'
              ? session.user.user_metadata.full_name
              : null),
          default_account_id: existing?.default_account_id ?? null,
          planning_cc_mode: existing?.planning_cc_mode ?? 'due_date',
          biometric_enabled: enabled,
          theme_mode: existing?.theme_mode ?? 'system',
          home_cards_config: existing?.home_cards_config ?? DEFAULT_HOME_CARDS_CONFIG,
        },
        true
      );
      setProfile(updated);
    },
    [session]
  );

  const unlockWithBiometrics = useCallback(async (): Promise<boolean> => {
    if (Platform.OS === 'web') {
      setIsLocked(false);
      return true;
    }

    if (isAuthenticatingRef.current) {
      return false;
    }

    isAuthenticatingRef.current = true;
    setIsAuthenticatingBiometrics(true);

    try {
      const enrolledLevel = await LocalAuthentication.getEnrolledLevelAsync();
      if (enrolledLevel === LocalAuthentication.SecurityLevel.NONE) {
        setIsLocked(false);
        return true;
      }

      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Desbloquear o MobFinance',
        cancelLabel: 'Cancelar',
        disableDeviceFallback: false,
      });

      if (result.success) {
        setIsLocked(false);
        return true;
      }

      return false;
    } catch {
      return false;
    } finally {
      isAuthenticatingRef.current = false;
      setIsAuthenticatingBiometrics(false);
    }
  }, []);

  const unlockDirect = useCallback(() => {
    setIsLocked(false);
  }, []);

  useEffect(() => {
    let mounted = true;

    async function bootstrapAuth() {
      try {
        initializeDatabase();
        const [bioAvail, sessionResult] = await Promise.all([
          checkBiometricAvailability(),
          supabase.auth.getSession(),
        ]);

        if (!mounted) return;

        const activeSession = sessionResult.data.session;
        const lockConfig = await getAppLockConfig(activeSession?.user?.id ?? null);
        if (!mounted) return;

        setLockMethod(lockConfig.method);
        lockMethodRef.current = lockConfig.method;
        setPinLength(lockConfig.pinLength);
        setHasPin(lockConfig.hasPin);
        setHasPattern(lockConfig.hasPattern);
        setBiometricAvailable(bioAvail);

        setSession(activeSession);
        hasSessionRef.current = Boolean(activeSession);

        if (activeSession?.user) {
          if (lockConfig.method !== 'none') {
            setIsLocked(true);
          }
          void ensureLocalProfileAndSync(activeSession.user, lockConfig.method !== 'none');
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    }

    void bootstrapAuth();

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      hasSessionRef.current = Boolean(nextSession);

      if (!nextSession) {
        setIsLocked(false);
        setProfile(null);
        setLockMethod('none');
        lockMethodRef.current = 'none';
        setHasPin(false);
        setHasPattern(false);
      } else if (nextSession.user) {
        void getAppLockConfig(nextSession.user.id).then((cfg) => {
          setLockMethod(cfg.method);
          lockMethodRef.current = cfg.method;
          setPinLength(cfg.pinLength);
          setHasPin(cfg.hasPin);
          setHasPattern(cfg.hasPattern);
          void ensureLocalProfileAndSync(nextSession.user, cfg.method !== 'none');
        });
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [ensureLocalProfileAndSync]);

  // Bloqueia o aplicativo ao voltar do segundo plano quando algum método de App Lock estiver ativo
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      const leftForeground =
        prevState === 'active' && (nextState === 'background' || nextState === 'inactive');
      const returnedToForeground = prevState === 'background' && nextState === 'active';

      if (
        (leftForeground || returnedToForeground) &&
        hasSessionRef.current &&
        lockMethodRef.current !== 'none' &&
        !isAuthenticatingRef.current
      ) {
        setIsLocked(true);
      }
    });

    return () => {
      subscription.remove();
    };
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) {
          return { error: translateAuthError(error.message) };
        }

        if (data.user) {
          void ensureLocalProfileAndSync(data.user, lockMethodRef.current !== 'none');
        }

        return { error: null };
      } catch (err) {
        return { error: translateAuthError(err instanceof Error ? err.message : null) };
      }
    },
    [ensureLocalProfileAndSync]
  );

  const signUp = useCallback(
    async (fullName: string, email: string, password: string): Promise<AuthActionResult> => {
      const trimmedName = fullName.trim();
      const trimmedEmail = email.trim();

      try {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: trimmedName,
            },
          },
        });

        if (error) {
          return { error: translateAuthError(error.message) };
        }

        if (data.user) {
          const created = upsertLocalProfile(
            {
              id: data.user.id,
              email: trimmedEmail,
              full_name: trimmedName || null,
              default_account_id: null,
              planning_cc_mode: 'due_date',
              biometric_enabled: false,
              theme_mode: 'system',
              home_cards_config: DEFAULT_HOME_CARDS_CONFIG,
            },
            true
          );
          setProfile(created);
          if (data.session) {
            void syncEngine.syncPendingQueue();
          }
        }

        return { error: null };
      } catch (err) {
        return { error: translateAuthError(err instanceof Error ? err.message : null) };
      }
    },
    []
  );

  const resetPassword = useCallback(async (email: string): Promise<AuthActionResult> => {
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
      if (error) {
        return { error: translateAuthError(error.message) };
      }
      return { error: null };
    } catch (err) {
      return { error: translateAuthError(err instanceof Error ? err.message : null) };
    }
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    setIsLocked(false);
    try {
      // Tenta descarregar exclusões/alterações pendentes antes de invalidar a sessão
      await Promise.race([
        syncEngine.syncPendingQueue(),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    } catch {
      // Não bloqueia o logout caso esteja offline
    }
    await supabase.auth.signOut();
  }, []);

  const deleteAccount = useCallback(async (): Promise<AuthActionResult> => {
    if (!session?.user?.id) return { error: 'Usuário não autenticado.' };
    const currentUserId = session.user.id;
    try {
      deleteUserAccountCascadeOffline(currentUserId);
      await syncEngine.syncPendingQueue();
      await clearAllAppLockSecrets(currentUserId);
      await supabase.auth.signOut();
      setProfile(null);
      setIsLocked(false);
      return { error: null };
    } catch (error) {
      return {
        error: error instanceof Error
          ? error.message
          : 'Não foi possível excluir a conta permanentemente.',
      };
    }
  }, [session?.user?.id]);

  const updateProfileName = useCallback(
    async (fullName: string): Promise<AuthActionResult> => {
      if (!session?.user) {
        return { error: 'Usuário não autenticado.' };
      }

      const trimmed = fullName.trim();
      if (!trimmed) {
        return { error: 'Informe um nome válido.' };
      }

      const existing = getLocalProfile(session.user.id);
      const updated = upsertLocalProfile(
        {
          id: session.user.id,
          email: existing?.email ?? session.user.email ?? '',
          full_name: trimmed,
          default_account_id: existing?.default_account_id ?? null,
          planning_cc_mode: existing?.planning_cc_mode ?? 'due_date',
          biometric_enabled: existing?.biometric_enabled ?? lockMethodRef.current !== 'none',
          theme_mode: existing?.theme_mode ?? 'system',
          home_cards_config: existing?.home_cards_config ?? DEFAULT_HOME_CARDS_CONFIG,
        },
        true
      );
      setProfile(updated);

      // Atualiza metadata do Supabase Auth em segundo plano se estiver online
      void supabase.auth.updateUser({ data: { full_name: trimmed } }).catch(() => undefined);

      return { error: null };
    },
    [session]
  );

  const configureBiometricLock = useCallback(async (): Promise<AuthActionResult> => {
    if (Platform.OS !== 'web') {
      const enrolledLevel = await LocalAuthentication.getEnrolledLevelAsync();
      if (enrolledLevel === LocalAuthentication.SecurityLevel.NONE) {
        return {
          error:
            'Nenhuma biometria, PIN ou senha de bloqueio está configurada neste aparelho.',
        };
      }

      isAuthenticatingRef.current = true;
      setIsAuthenticatingBiometrics(true);
      try {
        const authResult = await LocalAuthentication.authenticateAsync({
          promptMessage: 'Confirmar ativação da biometria no MobFinance',
          cancelLabel: 'Cancelar',
          disableDeviceFallback: false,
        });

        if (!authResult.success) {
          return { error: 'Autenticação cancelada. A biometria não foi ativada.' };
        }
      } finally {
        isAuthenticatingRef.current = false;
        setIsAuthenticatingBiometrics(false);
      }
    }

    const uid = session?.user?.id ?? null;
    await saveLockMethod('biometric', uid);
    setLockMethod('biometric');
    lockMethodRef.current = 'biometric';
    setBiometricAvailable(true);
    syncLockStateToProfile(true);
    return { error: null };
  }, [session?.user?.id, syncLockStateToProfile]);

  const configurePinLock = useCallback(
    async (pin: string): Promise<AuthActionResult> => {
      if (!/^\d{4}$|^\d{6}$/.test(pin)) {
        return { error: 'O PIN precisa ter exatamente 4 ou 6 dígitos numéricos.' };
      }
      if (isWeakPin(pin)) {
        return {
          error: 'Escolha um PIN mais seguro (evite sequências como 1234 ou dígitos repetidos).',
        };
      }

      const uid = session?.user?.id ?? null;
      await savePinSecret(pin, uid);
      await saveLockMethod('pin', uid);
      setPinLength(pin.length === 6 ? 6 : 4);
      setHasPin(true);
      setLockMethod('pin');
      lockMethodRef.current = 'pin';
      syncLockStateToProfile(true);
      return { error: null };
    },
    [session?.user?.id, syncLockStateToProfile]
  );

  const configurePatternLock = useCallback(
    async (pattern: number[]): Promise<AuthActionResult> => {
      if (pattern.length < 4) {
        return { error: 'Conecte pelo menos 4 pontos na grade para salvar o padrão.' };
      }

      const uid = session?.user?.id ?? null;
      await savePatternSecret(pattern, uid);
      await saveLockMethod('pattern', uid);
      setHasPattern(true);
      setLockMethod('pattern');
      lockMethodRef.current = 'pattern';
      syncLockStateToProfile(true);
      return { error: null };
    },
    [session?.user?.id, syncLockStateToProfile]
  );

  const disableAppLock = useCallback(async (): Promise<void> => {
    const uid = session?.user?.id ?? null;
    await clearAllAppLockSecrets(uid);
    setLockMethod('none');
    lockMethodRef.current = 'none';
    setHasPin(false);
    setHasPattern(false);
    setIsLocked(false);
    syncLockStateToProfile(false);
  }, [session?.user?.id, syncLockStateToProfile]);

  const verifyPin = useCallback(
    async (pin: string): Promise<boolean> => {
      return verifyPinSecret(pin, session?.user?.id ?? null);
    },
    [session?.user?.id]
  );

  const verifyPattern = useCallback(
    async (pattern: number[]): Promise<boolean> => {
      return verifyPatternSecret(pattern, session?.user?.id ?? null);
    },
    [session?.user?.id]
  );

  const lockApp = useCallback(() => {
    if (session && lockMethod !== 'none') {
      setIsLocked(true);
    }
  }, [session, lockMethod]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      isLoading,
      lockMethod,
      pinLength,
      hasPin,
      hasPattern,
      biometricAvailable,
      biometricEnabled: lockMethod !== 'none',
      isLocked,
      isAuthenticatingBiometrics,
      signIn,
      signUp,
      resetPassword,
      signOut,
      deleteAccount,
      refreshProfile,
      updateProfileName,
      configureBiometricLock,
      configurePinLock,
      configurePatternLock,
      disableAppLock,
      verifyPin,
      verifyPattern,
      unlockWithBiometrics,
      unlockDirect,
      lockApp,
    }),
    [
      session,
      profile,
      isLoading,
      lockMethod,
      pinLength,
      hasPin,
      hasPattern,
      biometricAvailable,
      isLocked,
      isAuthenticatingBiometrics,
      signIn,
      signUp,
      resetPassword,
      signOut,
      deleteAccount,
      refreshProfile,
      updateProfileName,
      configureBiometricLock,
      configurePinLock,
      configurePatternLock,
      disableAppLock,
      verifyPin,
      verifyPattern,
      unlockWithBiometrics,
      unlockDirect,
      lockApp,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
}

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/services/supabase';
import {
  deleteUserAccountCascade,
  ensureDefaultCategories,
  getProfile,
  upsertProfile,
} from '@/services/supabaseRepository';
import { useOnDataChanged } from '@/services/dataRefresh';
import { AppLockType, Profile } from '@/types/database';
import {
  AppLockSettings,
  clearAppLockSettings,
  enablePatternLock,
  enablePinLock,
  getAppLockSettings,
  setBiometricEnabled,
  verifyPatternLock,
  verifyPinLock,
  type LockMethod,
} from '@/services/security/appLockStorage';
import { AppLockScreen } from '@/components/security/AppLockScreen';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  isAppLocked: boolean;
  lockSettings: AppLockSettings;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (params: {
    email: string;
    password: string;
    fullName: string;
  }) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  deleteAccount: () => Promise<void>;
  updateProfileName: (fullName: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  unlockWithPin: (pin: string) => Promise<boolean>;
  unlockWithPattern: (pattern: number[]) => Promise<boolean>;
  unlockWithBiometrics: () => Promise<boolean>;
  verifyPin: (pin: string) => Promise<boolean>;
  verifyPattern: (pattern: number[]) => Promise<boolean>;
  unlockDirect: () => void;
  lockMethod: LockMethod;
  pinLength: 4 | 6;
  hasPin: boolean;
  hasPattern: boolean;
  biometricAvailable: boolean;
  isAuthenticatingBiometrics: boolean;
  configurePinLock: (pin: string, biometricEnabled: boolean) => Promise<void>;
  configurePatternLock: (
    pattern: number[],
    biometricEnabled: boolean
  ) => Promise<void>;
  updateBiometricLock: (biometricEnabled: boolean) => Promise<void>;
  disableAppLock: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const DEFAULT_LOCK_SETTINGS: AppLockSettings = {
  enabled: false,
  type: 'none',
  biometricEnabled: false,
  updatedAt: null,
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [lockSettings, setLockSettings] = useState<AppLockSettings>(
    DEFAULT_LOCK_SETTINGS
  );
  const [isAppLocked, setIsAppLocked] = useState(false);

  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const backgroundAtRef = useRef<number | null>(null);
  const biometricInFlightRef = useRef(false);
  const [biometricHw, setBiometricHw] = useState(false);
  const [isAuthenticatingBiometrics, setIsAuthenticatingBiometrics] =
    useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ])
      .then(([hasHardware, isEnrolled]) => {
        if (active) setBiometricHw(hasHardware && isEnrolled);
      })
      .catch(() => {
        if (active) setBiometricHw(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user?.id) {
      setProfile(null);
      return;
    }
    try {
      const remoteProfile = await getProfile(user.id);
      setProfile(remoteProfile);
    } catch (error) {
      console.warn('[AuthProvider] Falha ao atualizar perfil:', error);
    }
  }, [user?.id]);

  const ensureProfile = useCallback(
    async (authUser: User, explicitFullName?: string): Promise<Profile> => {
      const existing = await getProfile(authUser.id);

      const resolvedName =
        explicitFullName?.trim() ||
        existing?.full_name ||
        (authUser.user_metadata?.full_name as string | undefined) ||
        authUser.email?.split('@')[0] ||
        'Usuário';

      const email = authUser.email ?? existing?.email ?? '';

      let resolvedProfile: Profile;

      if (existing) {
        if (explicitFullName?.trim() && existing.full_name !== resolvedName) {
          resolvedProfile = await upsertProfile({
            ...existing,
            id: authUser.id,
            email,
            full_name: resolvedName,
          });
        } else {
          resolvedProfile = existing;
        }
      } else {
        resolvedProfile = await upsertProfile({
          id: authUser.id,
          email,
          full_name: resolvedName,
          currency: 'BRL',
          language: 'pt-BR',
        });
      }

      setProfile(resolvedProfile);

      await ensureDefaultCategories(authUser.id).catch((error) => {
        console.warn('[AuthProvider] Falha ao garantir categorias padrão:', error);
      });

      return resolvedProfile;
    },
    []
  );

  const syncLockStateToProfile = useCallback(
    async (
      targetUser: User | null,
      nextSettings: AppLockSettings
    ): Promise<void> => {
      if (!targetUser?.id) return;

      const currentProfile =
        (await getProfile(targetUser.id)) ??
        (await ensureProfile(targetUser));

      const updated = await upsertProfile({
        ...currentProfile,
        id: targetUser.id,
        email: targetUser.email ?? currentProfile.email,
        app_lock_enabled: nextSettings.enabled,
        app_lock_type: nextSettings.type as AppLockType,
        app_lock_biometric: nextSettings.biometricEnabled,
        app_lock_updated_at: nextSettings.updatedAt ?? new Date().toISOString(),
      });

      setProfile(updated);
    },
    [ensureProfile]
  );

  const loadUserSecurityAndProfile = useCallback(
    async (authUser: User, lockOnLoad: boolean) => {
      // O bloqueio é local (SecureStore): resolve antes de qualquer chamada de rede,
      // para que uma falha ao carregar o perfil nunca deixe o app destrancado.
      const localLock = await getAppLockSettings(authUser.id);
      setLockSettings(localLock);

      if (lockOnLoad && localLock.enabled && localLock.type !== 'none') {
        setIsAppLocked(true);
      }

      try {
        const remoteProfile = await ensureProfile(authUser);
        setProfile(remoteProfile);
      } catch (error) {
        console.warn('[AuthProvider] Falha ao carregar perfil:', error);
      }
    },
    [ensureProfile]
  );

  // Ao reconectar: se a sessão não pôde ser restaurada offline, tenta de novo; senão recarrega o perfil.
  useOnDataChanged(() => {
    void (async () => {
      try {
        if (!session) {
          const {
            data: { session: restored },
          } = await supabase.auth.getSession();
          if (restored?.user) {
            setSession(restored);
            setUser(restored.user);
            await loadUserSecurityAndProfile(restored.user, false);
          }
          return;
        }
        await refreshProfile();
      } catch (error) {
        console.warn('[AuthProvider] Falha ao recuperar sessão/perfil:', error);
      }
    })();
  });

  useEffect(() => {
    let mounted = true;

    const bootstrapSession = async () => {
      try {
        const {
          data: { session: currentSession },
        } = await supabase.auth.getSession();

        if (!mounted) return;

        setSession(currentSession);
        setUser(currentSession?.user ?? null);

        if (currentSession?.user) {
          await loadUserSecurityAndProfile(currentSession.user, true);
        } else {
          setProfile(null);
          setLockSettings(DEFAULT_LOCK_SETTINGS);
          setIsAppLocked(false);
        }
      } catch (error) {
        console.warn('[AuthProvider] Erro ao restaurar sessão:', error);
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    bootstrapSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;

      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (!nextSession?.user) {
        setProfile(null);
        setLockSettings(DEFAULT_LOCK_SETTINGS);
        setIsAppLocked(false);
        return;
      }

      if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        const authUser = nextSession.user;
        // Fora do callback: chamar o Supabase aqui dentro pode causar deadlock no auth-js.
        setTimeout(() => {
          if (!mounted) return;
          loadUserSecurityAndProfile(authUser, false).catch((err) => {
            console.warn('[AuthProvider] Erro ao carregar perfil:', err);
          });
        }, 0);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadUserSecurityAndProfile]);

  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      // O prompt biométrico do sistema move o app para inactive/active; ignorar.
      if (biometricInFlightRef.current) {
        backgroundAtRef.current = null;
        return;
      }

      if (nextState === 'background' || nextState === 'inactive') {
        if (backgroundAtRef.current === null) {
          backgroundAtRef.current = Date.now();
        }
        return;
      }

      if (
        nextState === 'active' &&
        (prevState === 'background' || prevState === 'inactive')
      ) {
        const elapsedMs =
          backgroundAtRef.current !== null
            ? Date.now() - backgroundAtRef.current
            : 0;
        backgroundAtRef.current = null;

        if (
          user?.id &&
          lockSettings.enabled &&
          lockSettings.type !== 'none' &&
          elapsedMs > 2500
        ) {
          setIsAppLocked(true);
        }
      }
    };

    const subscription = AppState.addEventListener(
      'change',
      handleAppStateChange
    );
    return () => subscription.remove();
  }, [lockSettings.enabled, lockSettings.type, user?.id]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) {
        throw error;
      }
      // Sessão e perfil são carregados pelo listener onAuthStateChange (SIGNED_IN).
    },
    []
  );

  const signUp = useCallback(
    async (params: {
      email: string;
      password: string;
      fullName: string;
    }): Promise<{ needsEmailConfirmation: boolean }> => {
      const cleanEmail = params.email.trim().toLowerCase();
      const cleanName = params.fullName.trim();

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: params.password,
        options: {
          data: {
            full_name: cleanName,
          },
        },
      });

      if (error) {
        throw error;
      }

      if (data.user && data.session) {
        setSession(data.session);
        setUser(data.user);
        await ensureProfile(data.user, cleanName);
        setIsAppLocked(false);
        return { needsEmailConfirmation: false };
      }

      return { needsEmailConfirmation: true };
    },
    [ensureProfile]
  );

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.warn('[AuthProvider] Erro ao sair:', error.message);
    }
    setSession(null);
    setUser(null);
    setProfile(null);
    setLockSettings(DEFAULT_LOCK_SETTINGS);
    setIsAppLocked(false);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(
      email.trim().toLowerCase()
    );
    if (error) {
      throw error;
    }
  }, []);

  const deleteAccount = useCallback(async () => {
    if (!user?.id) {
      throw new Error('Usuário não autenticado.');
    }

    const targetUserId = user.id;

    // A RPC remove o usuário em auth.users; as FKs ON DELETE CASCADE apagam os dados.
    // Só limpamos o estado local depois que o servidor confirmou a exclusão.
    await deleteUserAccountCascade(targetUserId);

    await clearAppLockSettings(targetUserId);
    await supabase.auth.signOut().catch(() => undefined);
    setSession(null);
    setUser(null);
    setProfile(null);
    setLockSettings(DEFAULT_LOCK_SETTINGS);
    setIsAppLocked(false);
  }, [user?.id]);

  const updateProfileName = useCallback(
    async (fullName: string) => {
      if (!user?.id) {
        throw new Error('Usuário não autenticado.');
      }
      const trimmed = fullName.trim();
      if (!trimmed) {
        throw new Error('Informe um nome válido.');
      }

      await supabase.auth.updateUser({
        data: { full_name: trimmed },
      });

      const currentProfile =
        profile ?? (await getProfile(user.id)) ?? (await ensureProfile(user));

      const updated = await upsertProfile({
        ...currentProfile,
        id: user.id,
        email: user.email ?? currentProfile.email,
        full_name: trimmed,
      });

      setProfile(updated);
    },
    [ensureProfile, profile, user]
  );

  const unlockWithPin = useCallback(
    async (pin: string): Promise<boolean> => {
      if (!user?.id) return false;
      const valid = await verifyPinLock(user.id, pin);
      if (valid) {
        setIsAppLocked(false);
      }
      return valid;
    },
    [user?.id]
  );

  const unlockWithPattern = useCallback(
    async (pattern: number[]): Promise<boolean> => {
      if (!user?.id) return false;
      const valid = await verifyPatternLock(user.id, pattern);
      if (valid) {
        setIsAppLocked(false);
      }
      return valid;
    },
    [user?.id]
  );

  const unlockWithBiometrics = useCallback(async (): Promise<boolean> => {
    if (!lockSettings.enabled || !lockSettings.biometricEnabled || !biometricHw) {
      return false;
    }
    biometricInFlightRef.current = true;
    setIsAuthenticatingBiometrics(true);
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Desbloquear MobFinance',
        cancelLabel: 'Cancelar',
        disableDeviceFallback: true,
      });
      if (result.success) {
        setIsAppLocked(false);
      }
      return result.success;
    } catch (error) {
      console.warn('[AuthProvider] Falha na biometria:', error);
      return false;
    } finally {
      setIsAuthenticatingBiometrics(false);
      setTimeout(() => {
        biometricInFlightRef.current = false;
        backgroundAtRef.current = null;
      }, 800);
    }
  }, [biometricHw, lockSettings.biometricEnabled, lockSettings.enabled]);

  const verifyPin = useCallback(
    async (pin: string): Promise<boolean> =>
      user?.id ? verifyPinLock(user.id, pin) : false,
    [user?.id]
  );

  const verifyPattern = useCallback(
    async (pattern: number[]): Promise<boolean> =>
      user?.id ? verifyPatternLock(user.id, pattern) : false,
    [user?.id]
  );

  const unlockDirect = useCallback(() => {
    setIsAppLocked(false);
  }, []);

  const configurePinLock = useCallback(
    async (pin: string, biometricEnabled: boolean) => {
      if (!user?.id) throw new Error('Usuário não autenticado.');
      const next = await enablePinLock(user.id, pin, biometricEnabled);
      setLockSettings(next);
      await syncLockStateToProfile(user, next);
    },
    [syncLockStateToProfile, user]
  );

  const configurePatternLock = useCallback(
    async (pattern: number[], biometricEnabled: boolean) => {
      if (!user?.id) throw new Error('Usuário não autenticado.');
      const next = await enablePatternLock(user.id, pattern, biometricEnabled);
      setLockSettings(next);
      await syncLockStateToProfile(user, next);
    },
    [syncLockStateToProfile, user]
  );

  const updateBiometricLock = useCallback(
    async (biometricEnabled: boolean) => {
      if (!user?.id) throw new Error('Usuário não autenticado.');
      if (biometricEnabled && !biometricHw) {
        throw new Error('Biometria indisponível ou não cadastrada neste aparelho.');
      }
      const next = await setBiometricEnabled(user.id, biometricEnabled);
      setLockSettings(next);
      await syncLockStateToProfile(user, next);
    },
    [biometricHw, syncLockStateToProfile, user]
  );

  const disableAppLock = useCallback(async () => {
    if (!user?.id) throw new Error('Usuário não autenticado.');
    await clearAppLockSettings(user.id);
    setLockSettings(DEFAULT_LOCK_SETTINGS);
    setIsAppLocked(false);
    await syncLockStateToProfile(user, DEFAULT_LOCK_SETTINGS);
  }, [syncLockStateToProfile, user]);

  const lockMethod: LockMethod = lockSettings.enabled ? lockSettings.type : 'none';
  const pinLength: 4 | 6 = lockSettings.pinLength ?? 4;
  const hasPin = lockSettings.type === 'pin';
  const hasPattern = lockSettings.type === 'pattern';
  const biometricAvailable =
    lockSettings.enabled && lockSettings.biometricEnabled && biometricHw;

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      profile,
      loading,
      isAppLocked,
      lockSettings,
      signIn,
      signUp,
      signOut,
      resetPassword,
      deleteAccount,
      updateProfileName,
      refreshProfile,
      unlockWithPin,
      unlockWithPattern,
      unlockWithBiometrics,
      verifyPin,
      verifyPattern,
      unlockDirect,
      lockMethod,
      pinLength,
      hasPin,
      hasPattern,
      biometricAvailable,
      isAuthenticatingBiometrics,
      configurePinLock,
      configurePatternLock,
      updateBiometricLock,
      disableAppLock,
    }),
    [
      user,
      session,
      profile,
      loading,
      isAppLocked,
      lockSettings,
      signIn,
      signUp,
      signOut,
      resetPassword,
      deleteAccount,
      updateProfileName,
      refreshProfile,
      unlockWithPin,
      unlockWithPattern,
      unlockWithBiometrics,
      verifyPin,
      verifyPattern,
      unlockDirect,
      lockMethod,
      pinLength,
      hasPin,
      hasPattern,
      biometricAvailable,
      isAuthenticatingBiometrics,
      configurePinLock,
      configurePatternLock,
      updateBiometricLock,
      disableAppLock,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {user && isAppLocked && lockSettings.enabled && <AppLockScreen />}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de um AuthProvider');
  }
  return ctx;
};
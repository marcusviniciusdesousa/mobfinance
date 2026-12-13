import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { Feather } from '@expo/vector-icons';
import { useAppTheme } from '@/theme/ThemeProvider';
import { notifyDataChanged } from '@/services/dataRefresh';
import { checkSupabaseReachable } from '@/services/supabase';

interface OfflineBlockerProps {
  children: React.ReactNode;
}

/** Tempo de espera antes de exibir o bloqueio (evita flicker no boot do Android). */
const OFFLINE_DEBOUNCE_MS = 800;
/** Intervalo de rechecagem automática enquanto bloqueado (destrava ao recuperar internet). */
const OFFLINE_RETRY_INTERVAL_MS = 12000;

/**
 * Decide se há internet de verdade:
 * - isConnected === false  -> offline (sem rede alguma);
 * - isInternetReachable === true -> online (NetInfo já validou);
 * - demais casos (null/undefined, ou false com rede ativa) -> ping ao Supabase,
 *   que cobre Wi-Fi sem internet e captive portal.
 */
async function resolveOnline(state: NetInfoState | null): Promise<boolean> {
  if (!state) return checkSupabaseReachable();
  if (state.isConnected === false) return false;
  if (state.isInternetReachable === true) return true;
  return checkSupabaseReachable();
}

export const OfflineBlocker: React.FC<OfflineBlockerProps> = ({ children }) => {
  const { colors, isDark } = useAppTheme();
  const [isOffline, setIsOffline] = useState(false);
  const [checking, setChecking] = useState(false);
  const wasOfflineRef = useRef(false);
  const evalSeqRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearDebounce = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  const applyOffline = useCallback((offline: boolean) => {
    setIsOffline(offline);
    // Só notifica quando o bloqueio realmente chegou a ser exibido e foi removido.
    if (wasOfflineRef.current && !offline) {
      notifyDataChanged();
    }
    wasOfflineRef.current = offline;
  }, []);

  const evaluateConnection = useCallback(
    async (state: NetInfoState | null, immediate = false) => {
      const seq = ++evalSeqRef.current;
      const online = await resolveOnline(state);
      if (seq !== evalSeqRef.current) return; // resposta antiga

      clearDebounce();
      if (online) {
        applyOffline(false);
        return;
      }

      if (immediate || wasOfflineRef.current) {
        applyOffline(true);
        return;
      }

      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        if (seq === evalSeqRef.current) applyOffline(true);
      }, OFFLINE_DEBOUNCE_MS);
    },
    [applyOffline, clearDebounce]
  );

  useEffect(() => {
    let mounted = true;

    NetInfo.fetch().then((state) => {
      if (mounted) void evaluateConnection(state);
    });

    const unsubscribe = NetInfo.addEventListener((state) => {
      if (mounted) void evaluateConnection(state);
    });

    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && mounted) {
        NetInfo.fetch().then((state) => {
          if (mounted) void evaluateConnection(state);
        });
      }
    });

    return () => {
      mounted = false;
      evalSeqRef.current += 1;
      clearDebounce();
      unsubscribe();
      appStateSubscription.remove();
    };
  }, [clearDebounce, evaluateConnection]);

  // Enquanto offline, reavalia a conexão periodicamente para destravar sem reconectar o Wi-Fi.
  useEffect(() => {
    if (!isOffline) return undefined;
    let mounted = true;
    const interval = setInterval(() => {
      NetInfo.fetch().then((state) => {
        if (mounted) void evaluateConnection(state, true);
      });
    }, OFFLINE_RETRY_INTERVAL_MS);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [evaluateConnection, isOffline]);

  // Enquanto offline, o botão Voltar do Android não navega por baixo do bloqueio.
  useEffect(() => {
    if (!isOffline) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [isOffline]);

  const handleRetry = useCallback(async () => {
    setChecking(true);
    try {
      // refresh() força nova checagem do NetInfo; depois valida o Supabase de verdade.
      const state = await NetInfo.refresh();
      await evaluateConnection(state, true);
    } finally {
      setChecking(false);
    }
  }, [evaluateConnection]);

  return (
    <View style={styles.root}>
      {children}

      {isOffline && (
        <View
          style={[
            styles.overlay,
            {
              backgroundColor: isDark
                ? 'rgba(11, 17, 32, 0.98)'
                : 'rgba(248, 250, 252, 0.98)',
            },
          ]}
        >
          <Animated.View
            entering={FadeIn.duration(200)}
            style={[
              styles.card,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
          >
            <View
              style={[
                styles.iconCircle,
                { backgroundColor: colors.primarySoft },
              ]}
            >
              <Feather name="wifi-off" size={30} color={colors.primary} />
            </View>

            <Text style={[styles.title, { color: colors.text }]}>
              Sem conexão com a internet
            </Text>

            <Text style={[styles.description, { color: colors.textSecondary }]}>
              O MobFinance opera 100% online para manter seus saldos, faturas e
              lançamentos sempre seguros e atualizados na nuvem.
            </Text>

            <Text style={[styles.hint, { color: colors.textMuted }]}>
              Verifique seu Wi-Fi ou dados móveis e toque no botão abaixo para
              continuar.
            </Text>

            <Pressable
              onPress={handleRetry}
              disabled={checking}
              style={({ pressed }) => [
                styles.retryButton,
                {
                  backgroundColor: colors.primary,
                  opacity: pressed || checking ? 0.8 : 1,
                },
              ]}
            >
              {checking ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Feather name="refresh-cw" size={16} color="#FFFFFF" />
                  <Text style={styles.retryButtonText}>Tentar novamente</Text>
                </>
              )}
            </Pressable>
          </Animated.View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10000,
    elevation: 10000,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 24,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 10,
  },
  description: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 8,
  },
  hint: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 24,
  },
  retryButton: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
});

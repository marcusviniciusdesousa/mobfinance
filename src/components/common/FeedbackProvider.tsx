import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  FadeInUp,
  FadeOutUp,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Check, Info, Trash2, X } from 'lucide-react-native';
import { useAppTheme } from '@/theme/ThemeProvider';

/* -------------------------------------------------------------------------- */
/* Tipos públicos                                                             */
/* -------------------------------------------------------------------------- */

export type ToastType = 'success' | 'error' | 'info';

export interface ToastOptions {
  type?: ToastType;
  title: string;
  message?: string;
  /** Duração em ms até o fechamento automático. Padrão: 3500 (5000 para erros). */
  duration?: number;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  /** Texto do botão de confirmação. Padrão: "Confirmar" (ou "Excluir" quando destructive). */
  confirmText?: string;
  /** Texto do botão de cancelamento. Padrão: "Cancelar". */
  cancelText?: string;
  /** Marca a ação como destrutiva (botão vermelho + ícone de lixeira). */
  destructive?: boolean;
}

type ShowToast = (options: ToastOptions) => void;
type Confirm = (options: ConfirmOptions) => Promise<boolean>;

interface ActiveToast extends ToastOptions {
  id: number;
  type: ToastType;
}

const ToastContext = createContext<ShowToast | undefined>(undefined);
const ConfirmContext = createContext<Confirm | undefined>(undefined);

const DEFAULT_TOAST_DURATION = 3500;
const ERROR_TOAST_DURATION = 5000;
const CONFIRM_BACKDROP = 'rgba(0, 0, 0, 0.7)';
const CONFIRM_CLOSE_DURATION = 160;

/* -------------------------------------------------------------------------- */
/* Hooks                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Retorna `showToast({ type, title, message })`.
 */
export function useToast(): { showToast: ShowToast } {
  const showToast = useContext(ToastContext);
  if (!showToast) {
    throw new Error('useToast deve ser usado dentro de um FeedbackProvider');
  }
  return useMemo(() => ({ showToast }), [showToast]);
}

/**
 * Retorna `confirm(options): Promise<boolean>` para ações críticas.
 * Uso: `const confirm = useConfirm(); if (await confirm({ title: 'Excluir?' })) { ... }`
 */
export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) {
    throw new Error('useConfirm deve ser usado dentro de um FeedbackProvider');
  }
  return confirm;
}

/* -------------------------------------------------------------------------- */
/* Provider                                                                   */
/* -------------------------------------------------------------------------- */

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  /* ------------------------------- Toast ---------------------------------- */
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const toastIdRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearToastTimer();
    setToast(null);
  }, [clearToastTimer]);

  const showToast = useCallback<ShowToast>(
    (options) => {
      clearToastTimer();
      const type: ToastType = options.type ?? 'info';
      toastIdRef.current += 1;
      const id = toastIdRef.current;
      setToast({ ...options, type, id });
      const duration =
        options.duration ?? (type === 'error' ? ERROR_TOAST_DURATION : DEFAULT_TOAST_DURATION);
      toastTimerRef.current = setTimeout(() => {
        toastTimerRef.current = null;
        setToast((current) => (current && current.id === id ? null : current));
      }, duration);
    },
    [clearToastTimer]
  );

  /* ------------------------------ Confirmação ----------------------------- */
  const [confirmRequest, setConfirmRequest] = useState<ConfirmOptions | null>(null);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmProgress = useSharedValue(0);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: confirmProgress.value }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: confirmProgress.value,
    transform: [
      { translateY: (1 - confirmProgress.value) * 18 },
      { scale: 0.96 + confirmProgress.value * 0.04 },
    ],
  }));

  const confirm = useCallback<Confirm>(
    (options) => {
      // Se já existe uma confirmação pendente, ela é cancelada.
      if (resolverRef.current) {
        resolverRef.current(false);
        resolverRef.current = null;
      }
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      return new Promise<boolean>((resolve) => {
        resolverRef.current = resolve;
        setConfirmRequest(options);
        setConfirmVisible(true);
        // Valor compartilhado do Reanimated é mutado de propósito para animar na UI thread.
        // eslint-disable-next-line react-hooks/immutability
        confirmProgress.value = withTiming(1, {
          duration: 220,
          easing: Easing.out(Easing.cubic),
        });
      });
    },
    [confirmProgress]
  );

  const closeConfirm = useCallback(
    (result: boolean) => {
      const resolver = resolverRef.current;
      resolverRef.current = null;
      resolver?.(result);
      confirmProgress.value = withTiming(0, {
        duration: CONFIRM_CLOSE_DURATION,
        easing: Easing.in(Easing.cubic),
      });
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = null;
        setConfirmVisible(false);
      }, CONFIRM_CLOSE_DURATION + 20);
    },
    [confirmProgress]
  );

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (resolverRef.current) {
        resolverRef.current(false);
        resolverRef.current = null;
      }
    },
    []
  );

  /* ------------------------------ Aparência ------------------------------- */
  const toastAccent: Record<ToastType, string> = {
    success: colors.income,
    error: colors.expense,
    info: colors.primary,
  };
  const toastIcon = (type: ToastType) => {
    const color = '#FFFFFF';
    if (type === 'success') return <Check size={22} color={color} strokeWidth={3} />;
    if (type === 'error') return <X size={22} color={color} strokeWidth={3} />;
    return <Info size={22} color={color} strokeWidth={2.6} />;
  };

  const destructive = confirmRequest?.destructive === true;
  const confirmAccent = destructive ? colors.expense : colors.primary;
  const confirmText = confirmRequest?.confirmText ?? (destructive ? 'Excluir' : 'Confirmar');
  const cancelText = confirmRequest?.cancelText ?? 'Cancelar';

  return (
    <ToastContext.Provider value={showToast}>
      <ConfirmContext.Provider value={confirm}>
        <View style={{ flex: 1 }}>
          {children}

          {/* Toast */}
          <View
            pointerEvents="box-none"
            style={[StyleSheet.absoluteFill, { zIndex: 1000, elevation: 1000 }]}
          >
            {toast ? (
              <Animated.View
                key={toast.id}
                entering={FadeInUp.springify().damping(26).stiffness(180).mass(1)}
                exiting={FadeOutUp.duration(180).easing(Easing.in(Easing.cubic))}
                style={{
                  position: 'absolute',
                  top: Math.max(insets.top, 12) + 8,
                  left: 16,
                  right: 16,
                }}
              >
                <Pressable
                  onPress={dismissToast}
                  accessibilityRole="alert"
                  accessibilityLabel={`${toast.title}${toast.message ? `. ${toast.message}` : ''}`}
                  accessibilityHint="Toque para fechar"
                  className="flex-row items-center gap-3 rounded-3xl p-4"
                  style={{
                    backgroundColor: colors.card,
                    borderWidth: 1,
                    borderColor: colors.border,
                    shadowColor: '#000000',
                    shadowOffset: { width: 0, height: 6 },
                    shadowOpacity: 0.18,
                    shadowRadius: 14,
                    elevation: 12,
                  }}
                >
                  <View
                    className="h-11 w-11 items-center justify-center rounded-full"
                    style={{ backgroundColor: toastAccent[toast.type] }}
                  >
                    {toastIcon(toast.type)}
                  </View>
                  <View className="flex-1">
                    <Text
                      className="text-base font-bold"
                      style={{ color: colors.text }}
                      numberOfLines={2}
                    >
                      {toast.title}
                    </Text>
                    {toast.message ? (
                      <Text
                        className="mt-0.5 text-sm leading-5"
                        style={{ color: colors.textMuted }}
                        numberOfLines={3}
                      >
                        {toast.message}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              </Animated.View>
            ) : null}
          </View>

          {/* Modal de confirmação */}
          <Modal
            visible={confirmVisible}
            transparent
            animationType="none"
            statusBarTranslucent
            onRequestClose={() => closeConfirm(false)}
          >
            <View style={{ flex: 1 }}>
              <Animated.View
                style={[StyleSheet.absoluteFill, { backgroundColor: CONFIRM_BACKDROP }, backdropStyle]}
              >
                <Pressable
                  style={StyleSheet.absoluteFill}
                  onPress={() => closeConfirm(false)}
                  accessibilityLabel="Fechar confirmação"
                />
              </Animated.View>

              <View
                pointerEvents="box-none"
                style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24 }}
              >
                <Animated.View
                  style={[
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      borderWidth: 1,
                      borderRadius: 28,
                      padding: 24,
                      shadowColor: '#000000',
                      shadowOffset: { width: 0, height: 10 },
                      shadowOpacity: 0.25,
                      shadowRadius: 20,
                      elevation: 16,
                    },
                    cardStyle,
                  ]}
                  accessibilityViewIsModal
                >
                  <View className="items-center">
                    <View
                      className="h-16 w-16 items-center justify-center rounded-full"
                      style={{
                        backgroundColor: destructive ? `${colors.expense}22` : colors.primarySoft,
                      }}
                    >
                      {destructive ? (
                        <Trash2 size={30} color={colors.expense} />
                      ) : (
                        <Info size={30} color={colors.primary} />
                      )}
                    </View>
                    <Text
                      className="mt-4 text-center text-2xl font-extrabold"
                      style={{ color: colors.text }}
                    >
                      {confirmRequest?.title}
                    </Text>
                    {confirmRequest?.message ? (
                      <Text
                        className="mt-2 text-center text-base leading-6"
                        style={{ color: colors.textMuted }}
                      >
                        {confirmRequest.message}
                      </Text>
                    ) : null}
                  </View>

                  <View className="mt-6 flex-row gap-3">
                    <Pressable
                      onPress={() => closeConfirm(false)}
                      accessibilityRole="button"
                      accessibilityLabel={cancelText}
                      className="h-14 flex-1 items-center justify-center rounded-2xl active:opacity-80"
                      style={{ backgroundColor: colors.background }}
                    >
                      <Text className="text-base font-bold" style={{ color: colors.text }}>
                        {cancelText}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => closeConfirm(true)}
                      accessibilityRole="button"
                      accessibilityLabel={confirmText}
                      className="h-14 flex-1 items-center justify-center rounded-2xl active:opacity-85"
                      style={{ backgroundColor: confirmAccent }}
                    >
                      <Text className="text-base font-bold text-white">{confirmText}</Text>
                    </Pressable>
                  </View>
                </Animated.View>
              </View>
            </View>
          </Modal>
        </View>
      </ConfirmContext.Provider>
    </ToastContext.Provider>
  );
}

import React, {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BackHandler,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  ScrollViewProps,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Check, X } from 'lucide-react-native';
import { useAppTheme } from '@/theme/ThemeProvider';
import { numberToCurrencyMaskBRL } from '@/utils/currencyMask';
import { evaluateAmountExpression } from '@/utils/currencyExpression';

const CALCULATOR_ROWS = [
  ['7', '8', '9', '÷'],
  ['4', '5', '6', '×'],
  ['1', '2', '3', '-'],
  [',', '0', '⌫', '+'],
];

const DEFAULT_KEYBOARD_HEIGHT = 420;

type NativeScrollView = React.ElementRef<typeof ScrollView>;
type NativeView = React.ElementRef<typeof View>;

interface CalculatorScrollContextValue {
  scrollRef: React.RefObject<NativeScrollView | null>;
  scrollOffset: React.MutableRefObject<number>;
}

interface CalculatorFieldSession {
  id: string;
  draft: string;
  replaceNextDigit: boolean;
  onConfirm: (value: number) => void;
  fieldRef: React.RefObject<NativeView | null>;
  scrollContext: CalculatorScrollContextValue | null;
}

interface OpenCalculatorField {
  id: string;
  value: number;
  onConfirm: (value: number) => void;
  fieldRef: React.RefObject<NativeView | null>;
  scrollContext: CalculatorScrollContextValue | null;
}

interface CalculatorKeyboardContextValue {
  activeFieldId: string | null;
  draft: string;
  keyboardHeight: number;
  openKeyboard: (field: OpenCalculatorField) => void;
  closeKeyboard: () => void;
}

const CalculatorKeyboardContext = createContext<CalculatorKeyboardContextValue | null>(null);
const CalculatorScrollContext = createContext<CalculatorScrollContextValue | null>(null);

export function useCalculatorKeyboard(): CalculatorKeyboardContextValue {
  const context = useContext(CalculatorKeyboardContext);
  if (!context) {
    throw new Error('useCalculatorKeyboard precisa estar dentro de CustomCalculatorKeyboard.');
  }
  return context;
}

interface CustomCalculatorKeyboardProps {
  children: React.ReactNode;
}

export function CustomCalculatorKeyboard({ children }: CustomCalculatorKeyboardProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const targetMinHeight = Math.max(Math.round(windowHeight * 0.56), 460);
  const [session, setSession] = useState<CalculatorFieldSession | null>(null);
  const [measuredPanelHeight, setMeasuredPanelHeight] = useState(0);
  const [isRendered, setIsRendered] = useState(false);
  const panelHeightRef = useRef<number>(targetMinHeight + 80);
  const panelProgress = useSharedValue(1);
  const backdropOpacity = useSharedValue(0);
  const isOpen = session !== null;
  const keyboardHeight = isOpen
    ? Math.max(measuredPanelHeight, targetMinHeight + insets.bottom)
    : 0;

  const closeKeyboard = useCallback(() => setSession(null), []);

  const openKeyboard = useCallback(
    (field: OpenCalculatorField) => {
      const { value, ...fieldSession } = field;
      setSession({
        ...fieldSession,
        draft: value === 0 ? '0' : value.toFixed(2).replace('.', ','),
        replaceNextDigit: true,
      });
    },
    []
  );

  useEffect(() => {
    if (isOpen) {
      setIsRendered(true);
      panelProgress.value = withTiming(0, {
        duration: 180,
        easing: Easing.out(Easing.cubic),
      });
      backdropOpacity.value = withTiming(1, { duration: 180 });

      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        closeKeyboard();
        return true;
      });
      return () => subscription.remove();
    } else {
      panelProgress.value = withTiming(
        1,
        {
          duration: 140,
          easing: Easing.out(Easing.cubic),
        },
        () => {
          runOnJS(setIsRendered)(false);
        }
      );
      backdropOpacity.value = withTiming(0, { duration: 140 });
    }
  }, [backdropOpacity, closeKeyboard, isOpen, panelProgress]);

  const activeSessionRef = useRef(session);
  useEffect(() => {
    activeSessionRef.current = session;
  }, [session]);

  useEffect(() => {
    const activeSession = activeSessionRef.current;
    if (!activeSession?.scrollContext) return undefined;
    const timer = setTimeout(() => {
      activeSession.fieldRef.current?.measureInWindow((_x, y, _width, fieldHeight) => {
        const visibleBottom = windowHeight - keyboardHeight - 16;
        const overflow = y + fieldHeight - visibleBottom;
        if (overflow > 0) {
          activeSession.scrollContext?.scrollRef.current?.scrollTo({
            y: activeSession.scrollContext.scrollOffset.current + overflow,
            animated: true,
          });
        }
      });
    }, 60);
    return () => clearTimeout(timer);
  }, [keyboardHeight, session?.id, windowHeight]);

  const panelAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(panelProgress.value, [0, 1], [0, panelHeightRef.current + 40]) }],
  }));
  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  const contextValue = useMemo(
    () => ({
      activeFieldId: session?.id ?? null,
      draft: session?.draft ?? '',
      keyboardHeight,
      openKeyboard,
      closeKeyboard,
    }),
    [closeKeyboard, keyboardHeight, openKeyboard, session?.draft, session?.id]
  );

  function triggerLightHaptic() {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    }
  }

  function updateDraft(key: string) {
    triggerLightHaptic();
    setSession((current) => {
      if (!current) return current;

      if (/^\d$/.test(key)) {
        let draft: string;
        if (current.replaceNextDigit) {
          draft = key;
        } else {
          const operatorMatch = current.draft.match(/^(.*[+\-*/]\s*)?(.*)$/);
          const prefix = operatorMatch?.[1] ?? '';
          const currentOperand = operatorMatch?.[2] ?? '';
          draft = currentOperand === '0' ? `${prefix}${key}` : `${current.draft}${key}`;
        }
        const operand = draft.split(/[+\-*/]/).pop()?.trim() ?? '';
        const decimalPart = operand.split(',')[1];
        if (!current.replaceNextDigit && decimalPart && decimalPart.length > 2) {
          return current;
        }
        return { ...current, draft, replaceNextDigit: false };
      }

      if (key === ',') {
        if (current.replaceNextDigit) {
          return { ...current, draft: '0,', replaceNextDigit: false };
        }
        const operand = current.draft.split(/[+\-*/]/).pop()?.trim() ?? '';
        if (operand.includes(',')) {
          return current;
        }
        const nextDraft = operand === '' ? `${current.draft}0,` : `${current.draft},`;
        return { ...current, draft: nextDraft, replaceNextDigit: false };
      }

      if (key === 'C') {
        return { ...current, draft: '0', replaceNextDigit: true };
      }

      if (key === '⌫') {
        const nextDraft = current.draft.trimEnd().slice(0, -1).trimEnd() || '0';
        return { ...current, draft: nextDraft, replaceNextDigit: false };
      }

      const operator = key === '×' ? '*' : key === '÷' ? '/' : key;
      if (!['+', '-', '*', '/'].includes(operator)) return current;
      if (evaluateAmountExpression(current.draft) === null) return current;
      const withoutTrailingOperator = current.draft
        .trimEnd()
        .replace(/[+\-*/]$/, '')
        .trimEnd();
      return {
        ...current,
        draft: `${withoutTrailingOperator} ${operator} `,
        replaceNextDigit: false,
      };
    });
  }

  function confirmValue() {
    if (!session) return;
    const result = evaluateAmountExpression(session.draft);
    if (result === null) return;
    triggerLightHaptic();
    session.onConfirm(result);
    closeKeyboard();
  }

  const isDraftInvalid = Boolean(session && evaluateAmountExpression(session.draft) === null);

  return (
    <CalculatorKeyboardContext.Provider value={contextValue}>
      <View className="flex-1">
        {children}
        <View
          pointerEvents={isOpen ? 'box-none' : 'none'}
          style={[StyleSheet.absoluteFill, { zIndex: 9999, elevation: 9999 }]}
        >
          <Animated.View
            pointerEvents={isOpen ? 'auto' : 'none'}
            style={[
              StyleSheet.absoluteFill,
              backdropAnimatedStyle,
              { backgroundColor: 'rgba(15, 23, 42, 0.45)' },
            ]}
          >
            <Pressable
              onPress={closeKeyboard}
              accessibilityLabel="Fechar calculadora"
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          {(isRendered || isOpen) ? (
            <Animated.View
              pointerEvents={isOpen ? 'auto' : 'none'}
              onLayout={(event) => {
                const nextHeight = event.nativeEvent.layout.height;
                panelHeightRef.current = nextHeight;
                if (isOpen && Math.abs(nextHeight - keyboardHeight) > 1) {
                  setMeasuredPanelHeight(nextHeight);
                }
              }}
              style={[
                {
                  position: 'absolute',
                  right: 0,
                  bottom: 0,
                  left: 0,
                  zIndex: 1,
                  borderTopLeftRadius: 24,
                  borderTopRightRadius: 24,
                  borderTopWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  minHeight: targetMinHeight,
                  paddingHorizontal: 12,
                  paddingTop: 14,
                  paddingBottom: Math.max(insets.bottom, 12),
                },
                panelAnimatedStyle,
              ]}
            >
              <View className="mb-3 flex-row items-center justify-between">
                <Text className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  Calculadora
                </Text>
                <View className="flex-row items-center gap-2">
                  <Pressable
                    onPress={() => updateDraft('C')}
                    accessibilityRole="button"
                    accessibilityLabel="Limpar valor"
                    className="h-11 min-w-11 items-center justify-center rounded-xl bg-slate-100 px-2 dark:bg-slate-700"
                  >
                    <Text className="text-sm font-extrabold text-slate-600 dark:text-slate-200">
                      C
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={confirmValue}
                    disabled={isDraftInvalid}
                    accessibilityRole="button"
                    accessibilityLabel="Confirmar valor"
                    className="h-11 flex-row items-center justify-center gap-1 rounded-xl bg-primary px-3"
                    style={{
                      opacity: isDraftInvalid ? 0.5 : 1,
                    }}
                  >
                    <Check size={15} color="#FFFFFF" />
                    <Text className="text-sm font-extrabold text-white">Confirmar</Text>
                  </Pressable>
                  <Pressable
                    onPress={closeKeyboard}
                    accessibilityRole="button"
                    accessibilityLabel="Fechar calculadora"
                    className="h-11 w-11 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-700"
                  >
                    <X size={17} color={colors.textMuted} />
                  </Pressable>
                </View>
              </View>

              {isDraftInvalid ? (
                <Text
                  className="mb-1.5 text-right text-xs font-semibold"
                  style={{ color: colors.expense }}
                >
                  Expressão incompleta ou divisão por zero
                </Text>
              ) : null}
              <Text
                numberOfLines={1}
                className="mb-3 rounded-xl bg-background-light px-4 py-4 text-right text-2xl font-extrabold text-slate-900 dark:bg-background-dark dark:text-slate-100"
              >
                {session?.draft || '0'}
              </Text>
              <View className="flex-1 justify-between gap-2.5">
                {CALCULATOR_ROWS.map((row, rowIndex) => (
                  <View
                    key={`calculator-row-${rowIndex}`}
                    className="flex-1 flex-row gap-2.5"
                  >
                    {row.map((key) => {
                      const isOperator = ['÷', '×', '-', '+'].includes(key);
                      return (
                        <Pressable
                          key={key}
                          onPress={() => updateDraft(key)}
                          accessibilityRole="button"
                          accessibilityLabel={
                            key === '⌫'
                              ? 'Apagar último caractere'
                              : key === '÷'
                                ? 'Dividir'
                                : key === '×'
                                  ? 'Multiplicar'
                                  : key
                          }
                          className="min-h-[62px] flex-1 items-center justify-center rounded-2xl"
                          style={{
                            backgroundColor: isOperator ? `${colors.primary}18` : colors.background,
                            borderWidth: 1,
                            borderColor: isOperator ? `${colors.primary}40` : colors.border,
                          }}
                        >
                          <Text className="text-2xl font-extrabold" style={{ color: isOperator ? colors.primary : colors.text }}>
                            {key}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            </Animated.View>
          ) : null}
        </View>
      </View>
    </CalculatorKeyboardContext.Provider>
  );
}

interface CalculatorAmountFieldProps {
  value: number;
  onChangeValue: (value: number) => void;
  label: string;
  id?: string;
  className?: string;
  labelClassName?: string;
  valueContainerClassName?: string;
  valueClassName?: string;
  cursorColor?: string;
  autoOpen?: boolean;
}

export function CalculatorAmountField({
  value,
  onChangeValue,
  label,
  id,
  className = 'rounded-2xl border border-slate-200 bg-card-light px-4 py-3 dark:border-slate-700 dark:bg-card-dark',
  labelClassName = 'text-xs font-semibold text-slate-500 dark:text-slate-400',
  valueContainerClassName = 'mt-1 min-h-8 flex-row items-center',
  valueClassName = 'text-xl font-extrabold text-slate-900 dark:text-slate-100',
  cursorColor,
  autoOpen = false,
}: CalculatorAmountFieldProps) {
  const { colors } = useAppTheme();
  const generatedId = React.useId();
  const fieldId = id ?? generatedId;
  const fieldRef = useRef<NativeView>(null);
  const scrollContext = useContext(CalculatorScrollContext);
  const { activeFieldId, draft, openKeyboard } = useCalculatorKeyboard();
  const isActive = activeFieldId === fieldId;
  const activeValue = isActive ? evaluateAmountExpression(draft) : null;
  const cursorOpacity = useSharedValue(0);
  const cursorStyle = useAnimatedStyle(() => ({ opacity: cursorOpacity.value }));
  const hasAutoOpened = useRef(false);

  useEffect(() => {
    if (!isActive) return undefined;
    // Reanimated shared values drive the cursor on the UI thread.
    // eslint-disable-next-line react-hooks/immutability
    cursorOpacity.value = withRepeat(withTiming(1, { duration: 520 }), -1, true);
    return () => cancelAnimation(cursorOpacity);
  }, [cursorOpacity, isActive]);

  useEffect(() => {
    if (!autoOpen || hasAutoOpened.current) return undefined;
    hasAutoOpened.current = true;
    const timer = setTimeout(() => {
      openKeyboard({
        id: fieldId,
        value,
        onConfirm: onChangeValue,
        fieldRef,
        scrollContext,
      });
    }, 180);
    return () => clearTimeout(timer);
  }, [autoOpen, fieldId, value, onChangeValue, fieldRef, scrollContext, openKeyboard]);

  return (
    <Pressable
      ref={fieldRef}
      onPress={() =>
        openKeyboard({
          id: fieldId,
          value,
          onConfirm: onChangeValue,
          fieldRef,
          scrollContext,
        })
      }
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${numberToCurrencyMaskBRL(value)}. Toque para abrir a calculadora.`}
      className={className}
    >
      <Text className={labelClassName}>{label}</Text>
      <View className={valueContainerClassName}>
        <Text
          numberOfLines={1}
          className={valueClassName}
        >
            {isActive
              ? activeValue === null
                ? `R$ ${draft}`
                : numberToCurrencyMaskBRL(activeValue)
              : numberToCurrencyMaskBRL(value)}
        </Text>
        {isActive ? (
          <Animated.View
            className="ml-1 h-6 w-[2px] rounded-full"
            style={[{ backgroundColor: cursorColor ?? colors.primary }, cursorStyle]}
          />
        ) : null}
      </View>
    </Pressable>
  );
}

export const CalculatorScrollView = forwardRef<NativeScrollView, ScrollViewProps>(
  function CalculatorScrollView({ contentContainerStyle, onScroll, ...props }, forwardedRef) {
    const { keyboardHeight } = useCalculatorKeyboard();
    const scrollRef = useRef<NativeScrollView>(null);
    const scrollOffset = useRef(0);
    const flattenedStyle = StyleSheet.flatten(contentContainerStyle);
    const existingPaddingBottom =
      typeof flattenedStyle?.paddingBottom === 'number' ? flattenedStyle.paddingBottom : 0;
    const effectiveContentStyle =
      keyboardHeight > 0
        ? [
            contentContainerStyle,
            { paddingBottom: Math.max(existingPaddingBottom, keyboardHeight + 24) },
          ]
        : contentContainerStyle;
    const scrollContext = useMemo(
      () => ({ scrollRef, scrollOffset }),
      []
    );

    useImperativeHandle(forwardedRef, () => scrollRef.current!, []);

    const handleScroll = useCallback(
      (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        scrollOffset.current = event.nativeEvent.contentOffset.y;
        onScroll?.(event);
      },
      [onScroll]
    );

    return (
      <CalculatorScrollContext.Provider value={scrollContext}>
        <ScrollView
          {...props}
          ref={scrollRef}
          contentContainerStyle={effectiveContentStyle}
          onScroll={handleScroll}
          scrollEventThrottle={16}
        />
      </CalculatorScrollContext.Provider>
    );
  }
);

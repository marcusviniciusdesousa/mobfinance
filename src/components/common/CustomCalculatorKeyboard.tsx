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
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Delete } from 'lucide-react-native';
import { useAppTheme } from '@/theme/ThemeProvider';
import { numberToCurrencyMaskBRL } from '@/utils/currencyMask';
import { evaluateAmountExpression } from '@/utils/currencyExpression';

const CALCULATOR_ROWS = [
  ['7', '8', '9', '÷'],
  ['4', '5', '6', '×'],
  ['1', '2', '3', '-'],
  ['0', ',', '=', '+'],
];

export type TransactionAccentType =
  | 'expense'
  | 'income'
  | 'card'
  | 'credit_card'
  | 'card_expense'
  | 'transfer';

export function getTransactionAccentColor(
  type: TransactionAccentType | string | undefined,
  colors?: { expense?: string; income?: string; primary?: string }
): string {
  switch (type) {
    case 'expense':
      return '#D4605E';
    case 'income':
      return '#2E9E5B';
    case 'card':
    case 'credit_card':
    case 'card_expense':
      return '#149E8E';
    case 'transfer':
      return '#7A6FB0';
    default:
      return colors?.primary ?? '#5E35B1';
  }
}

function withAlpha(color: string, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha));
  const trimmed = color.trim();

  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${clamped})`;
  }

  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      return `rgba(${r}, ${g}, ${b}, ${clamped})`;
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${clamped})`;
    }
  }

  return trimmed;
}

function formatOperandPtBR(rawOperand: string): string {
  const trimmed = rawOperand.trim();
  if (!trimmed) return '';
  const hasComma = trimmed.includes(',');
  const [intPartRaw, decPartRaw = ''] = trimmed.split(',');
  const digitsOnly = intPartRaw.replace(/\D/g, '');
  const formattedInt = digitsOnly ? Number(digitsOnly).toLocaleString('pt-BR') : '0';
  return hasComma ? `${formattedInt},${decPartRaw}` : formattedInt;
}

function formatCalculatorDisplay(draft: string, isInitialZero: boolean): string {
  if (!draft || (draft === '0' && isInitialZero)) {
    return '0,00';
  }
  const tokens = draft.split(/(\s*[+\-*/]\s*)/);
  return tokens
    .map((token) => {
      const opMatch = token.match(/^\s*([+\-*/])\s*$/);
      if (opMatch) {
        const symbol =
          opMatch[1] === '*' ? '×' : opMatch[1] === '/' ? '÷' : opMatch[1];
        return ` ${symbol} `;
      }
      return formatOperandPtBR(token);
    })
    .join('');
}

interface AnimatedCalculatorButtonProps {
  onPress: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  accessibilityLabel: string;
  baseBg: string;
  pressedBg: string;
  baseBorder: string;
  pressedBorder: string;
  borderWidth?: number;
  containerStyle?: StyleProp<ViewStyle>;
  hitSlop?: number;
  children: React.ReactNode;
}

function AnimatedCalculatorButton({
  onPress,
  onLongPress,
  disabled = false,
  accessibilityLabel,
  baseBg,
  pressedBg,
  baseBorder,
  pressedBorder,
  borderWidth = 1,
  containerStyle,
  hitSlop = 4,
  children,
}: AnimatedCalculatorButtonProps) {
  const pressedProgress = useSharedValue(0);

  const animatedBoxStyle = useAnimatedStyle(
    () => ({
      backgroundColor: interpolateColor(
        pressedProgress.value,
        [0, 1],
        [baseBg, pressedBg]
      ),
      borderColor: interpolateColor(
        pressedProgress.value,
        [0, 1],
        [baseBorder, pressedBorder]
      ),
      transform: [
        {
          scale: interpolate(pressedProgress.value, [0, 1], [1, 0.96]),
        },
      ],
    }),
    [baseBg, pressedBg, baseBorder, pressedBorder]
  );

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      hitSlop={hitSlop}
      onPressIn={() => {
        pressedProgress.value = withTiming(1, {
          duration: 65,
          easing: Easing.out(Easing.quad),
        });
      }}
      onPressOut={() => {
        pressedProgress.value = withTiming(0, {
          duration: 170,
          easing: Easing.out(Easing.cubic),
        });
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[containerStyle, { opacity: disabled ? 0.45 : 1 }]}
    >
      <Animated.View
        style={[
          styles.animatedButtonFill,
          { borderWidth },
          animatedBoxStyle,
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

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
  accentColor?: string;
  onConfirm: (value: number) => void;
  fieldRef: React.RefObject<NativeView | null>;
  scrollContext: CalculatorScrollContextValue | null;
}

interface OpenCalculatorField {
  id: string;
  value: number;
  accentColor?: string;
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
  updateFieldAccentColor: (fieldId: string, nextAccentColor?: string) => void;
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
  accentColor?: string;
}

export function CustomCalculatorKeyboard({
  children,
  accentColor,
}: CustomCalculatorKeyboardProps) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const panelHeight = Math.min(
    Math.max(Math.round(windowHeight * 0.57), 456),
    Math.round(windowHeight * 0.70)
  );
  const [session, setSession] = useState<CalculatorFieldSession | null>(null);
  const [measuredPanelHeight, setMeasuredPanelHeight] = useState(0);
  const [isRendered, setIsRendered] = useState(false);
  const panelHeightRef = useRef<number>(panelHeight + 40);
  const panelProgress = useSharedValue(1);
  const backdropOpacity = useSharedValue(0);
  const isOpen = session !== null;
  const keyboardHeight = isOpen ? Math.max(measuredPanelHeight, panelHeight) : 0;

  const activeAccent = session?.accentColor || accentColor || colors.primary;

  const closeKeyboard = useCallback(() => setSession(null), []);

  const openKeyboard = useCallback((field: OpenCalculatorField) => {
    const { value, ...fieldSession } = field;
    setSession({
      ...fieldSession,
      draft: value === 0 ? '0' : value.toFixed(2).replace('.', ','),
      replaceNextDigit: true,
    });
  }, []);

  const updateFieldAccentColor = useCallback(
    (fieldId: string, nextAccentColor?: string) => {
      setSession((current) => {
        if (!current || current.id !== fieldId) return current;
        if (current.accentColor === nextAccentColor) return current;
        return { ...current, accentColor: nextAccentColor };
      });
    },
    []
  );

  useEffect(() => {
    if (isOpen) {
      setIsRendered(true);
      panelProgress.value = withTiming(0, {
        duration: 190,
        easing: Easing.out(Easing.cubic),
      });
      backdropOpacity.value = withTiming(1, { duration: 190 });

      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        closeKeyboard();
        return true;
      });
      return () => subscription.remove();
    } else {
      panelProgress.value = withTiming(
        1,
        {
          duration: 150,
          easing: Easing.out(Easing.cubic),
        },
        () => {
          runOnJS(setIsRendered)(false);
        }
      );
      backdropOpacity.value = withTiming(0, { duration: 150 });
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
    transform: [
      {
        translateY: interpolate(
          panelProgress.value,
          [0, 1],
          [0, panelHeightRef.current + 40]
        ),
      },
    ],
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
      updateFieldAccentColor,
    }),
    [
      closeKeyboard,
      keyboardHeight,
      openKeyboard,
      session?.draft,
      session?.id,
      updateFieldAccentColor,
    ]
  );

  function triggerLightHaptic() {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    }
  }

  function evaluateEquals() {
    triggerLightHaptic();
    setSession((current) => {
      if (!current) return current;
      const result = evaluateAmountExpression(current.draft);
      if (result === null) return current;
      const nextDraft = Number.isInteger(result)
        ? String(result)
        : result.toFixed(2).replace('.', ',');
      return {
        ...current,
        draft: nextDraft,
        replaceNextDigit: true,
      };
    });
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
        return {
          ...current,
          draft: nextDraft,
          replaceNextDigit: nextDraft === '0',
        };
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

  const isDraftInvalid = Boolean(
    session && evaluateAmountExpression(session.draft) === null
  );
  const formattedDisplay = formatCalculatorDisplay(
    session?.draft ?? '0',
    Boolean(session?.replaceNextDigit && session?.draft === '0')
  );

  // Paleta das teclas (quadrados arredondados com feedback visual)
  const digitBaseBg = isDark
    ? 'rgba(255, 255, 255, 0.045)'
    : 'rgba(15, 23, 42, 0.035)';
  const digitPressedBg = withAlpha(activeAccent, isDark ? 0.24 : 0.16);
  const digitBaseBorder = isDark
    ? 'rgba(255, 255, 255, 0.08)'
    : 'rgba(15, 23, 42, 0.08)';
  const digitPressedBorder = withAlpha(activeAccent, isDark ? 0.55 : 0.45);

  // Operações (+, -, ×, ÷): preenchimento e borda fracos baseados no tipo de lançamento
  const operatorBaseBg = withAlpha(activeAccent, isDark ? 0.14 : 0.10);
  const operatorPressedBg = withAlpha(activeAccent, isDark ? 0.34 : 0.24);
  const operatorBaseBorder = withAlpha(activeAccent, isDark ? 0.32 : 0.26);
  const operatorPressedBorder = withAlpha(activeAccent, isDark ? 0.72 : 0.60);

  // Igual (=): preenchimento e borda um pouco mais fortes que as operações
  const equalsBaseBg = withAlpha(activeAccent, isDark ? 0.34 : 0.26);
  const equalsPressedBg = withAlpha(activeAccent, isDark ? 0.56 : 0.44);
  const equalsBaseBorder = withAlpha(activeAccent, isDark ? 0.68 : 0.58);
  const equalsPressedBorder = activeAccent;

  return (
    <CalculatorKeyboardContext.Provider value={contextValue}>
      <View style={styles.rootWrapper}>
        {children}
        {isRendered || isOpen ? (
          <Modal
            visible
            transparent
            animationType="none"
            statusBarTranslucent
            onRequestClose={closeKeyboard}
          >
            <View pointerEvents={isOpen ? 'box-none' : 'none'} style={StyleSheet.absoluteFill}>
              <Animated.View
                pointerEvents={isOpen ? 'auto' : 'none'}
                style={[
                  StyleSheet.absoluteFill,
                  backdropAnimatedStyle,
                  styles.backdrop,
                ]}
              >
                <Pressable
                  onPress={closeKeyboard}
                  accessibilityLabel="Fechar calculadora"
                  style={StyleSheet.absoluteFill}
                />
              </Animated.View>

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
                  styles.panel,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    height: panelHeight,
                    paddingBottom: Math.max(insets.bottom, 16),
                  },
                  panelAnimatedStyle,
                ]}
              >
                {/* Visor superior */}
                <View
                  style={[
                    styles.displaySection,
                    { borderBottomColor: colors.border },
                  ]}
                >
                  <View style={styles.displayTopRow}>
                    <Text style={[styles.currencyLabel, { color: colors.textMuted }]}>
                      R$
                    </Text>
                    {isDraftInvalid ? (
                      <Text style={[styles.invalidText, { color: colors.expense }]}>
                        Expressão incompleta
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.displayValueRow}>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.55}
                      style={[styles.displayAmountText, { color: colors.text }]}
                    >
                      {formattedDisplay}
                    </Text>

                    <AnimatedCalculatorButton
                      onPress={() => updateDraft('⌫')}
                      onLongPress={() => updateDraft('C')}
                      accessibilityLabel="Apagar último dígito. Segure para limpar."
                      baseBg={
                        isDark
                          ? 'rgba(255, 255, 255, 0.08)'
                          : 'rgba(15, 23, 42, 0.06)'
                      }
                      pressedBg={withAlpha(activeAccent, isDark ? 0.28 : 0.18)}
                      baseBorder={
                        isDark
                          ? 'rgba(255, 255, 255, 0.14)'
                          : 'rgba(15, 23, 42, 0.12)'
                      }
                      pressedBorder={withAlpha(activeAccent, 0.6)}
                      hitSlop={10}
                      containerStyle={styles.backspaceButton}
                    >
                      <Delete size={23} color={colors.text} />
                    </AnimatedCalculatorButton>
                  </View>
                </View>

                {/* Grade 4x4 com quadrados arredondados em todas as teclas */}
                <View style={styles.keypadGrid}>
                  {CALCULATOR_ROWS.map((row, rowIndex) => (
                    <View
                      key={`calculator-row-${rowIndex}`}
                      style={styles.keypadRow}
                    >
                      {row.map((key) => {
                        const isOperator = ['÷', '×', '-', '+'].includes(key);
                        const isEquals = key === '=';

                        const baseBg = isEquals
                          ? equalsBaseBg
                          : isOperator
                            ? operatorBaseBg
                            : digitBaseBg;
                        const pressedBg = isEquals
                          ? equalsPressedBg
                          : isOperator
                            ? operatorPressedBg
                            : digitPressedBg;
                        const baseBorder = isEquals
                          ? equalsBaseBorder
                          : isOperator
                            ? operatorBaseBorder
                            : digitBaseBorder;
                        const pressedBorder = isEquals
                          ? equalsPressedBorder
                          : isOperator
                            ? operatorPressedBorder
                            : digitPressedBorder;

                        return (
                          <AnimatedCalculatorButton
                            key={key}
                            onPress={() =>
                              isEquals ? evaluateEquals() : updateDraft(key)
                            }
                            accessibilityLabel={
                              key === '÷'
                                ? 'Dividir'
                                : key === '×'
                                  ? 'Multiplicar'
                                  : key === '='
                                    ? 'Calcular resultado'
                                    : key
                            }
                            baseBg={baseBg}
                            pressedBg={pressedBg}
                            baseBorder={baseBorder}
                            pressedBorder={pressedBorder}
                            borderWidth={isEquals ? 1.5 : 1}
                            hitSlop={4}
                            containerStyle={styles.keyCell}
                          >
                            <Text
                              style={[
                                isEquals
                                  ? styles.equalsKeyText
                                  : isOperator
                                    ? styles.operatorKeyText
                                    : styles.digitKeyText,
                                {
                                  color: isEquals
                                    ? isDark
                                      ? '#FFFFFF'
                                      : activeAccent
                                    : isOperator
                                      ? activeAccent
                                      : colors.text,
                                },
                              ]}
                            >
                              {key}
                            </Text>
                          </AnimatedCalculatorButton>
                        );
                      })}
                    </View>
                  ))}
                </View>

                {/* Rodapé: CANCELAR na metade esquerda e CONCLUÍDO na metade direita */}
                <View style={styles.footerRow}>
                  <AnimatedCalculatorButton
                    onPress={closeKeyboard}
                    accessibilityLabel="Cancelar"
                    baseBg={withAlpha(activeAccent, isDark ? 0.10 : 0.06)}
                    pressedBg={withAlpha(activeAccent, isDark ? 0.24 : 0.16)}
                    baseBorder={withAlpha(activeAccent, 0.65)}
                    pressedBorder={activeAccent}
                    borderWidth={1.5}
                    containerStyle={styles.footerHalfSlot}
                  >
                    <Text style={[styles.cancelButtonText, { color: activeAccent }]}>
                      CANCELAR
                    </Text>
                  </AnimatedCalculatorButton>

                  <AnimatedCalculatorButton
                    onPress={confirmValue}
                    disabled={isDraftInvalid}
                    accessibilityLabel="Concluído"
                    baseBg={activeAccent}
                    pressedBg={withAlpha(activeAccent, 0.78)}
                    baseBorder={activeAccent}
                    pressedBorder={activeAccent}
                    borderWidth={1.5}
                    containerStyle={styles.footerHalfSlot}
                  >
                    <Text style={styles.confirmButtonText}>CONCLUÍDO</Text>
                  </AnimatedCalculatorButton>
                </View>
              </Animated.View>
            </View>
          </Modal>
        ) : null}
      </View>
    </CalculatorKeyboardContext.Provider>
  );
}

const styles = StyleSheet.create({
  rootWrapper: {
    flex: 1,
  },
  backdrop: {
    backgroundColor: 'rgba(15, 23, 42, 0.52)',
  },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    zIndex: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingTop: 14,
  },
  displaySection: {
    width: '100%',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  displayTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  currencyLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  invalidText: {
    fontSize: 12,
    fontWeight: '600',
  },
  displayValueRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
  },
  displayAmountText: {
    flex: 1,
    textAlign: 'right',
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  backspaceButton: {
    width: 68,
    height: 48,
  },
  keypadGrid: {
    flex: 1,
    width: '100%',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 6,
    justifyContent: 'space-between',
    gap: 8,
  },
  keypadRow: {
    flex: 1,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  keyCell: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
  },
  animatedButtonFill: {
    flex: 1,
    width: '100%',
    height: '100%',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digitKeyText: {
    fontSize: 27,
    fontWeight: '600',
    textAlign: 'center',
  },
  operatorKeyText: {
    fontSize: 26,
    fontWeight: '800',
    textAlign: 'center',
  },
  equalsKeyText: {
    fontSize: 28,
    fontWeight: '900',
    textAlign: 'center',
  },
  footerRow: {
    width: '100%',
    marginTop: 8,
    paddingHorizontal: 18,
    paddingTop: 6,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  footerHalfSlot: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    height: 52,
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  confirmButtonText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: '#FFFFFF',
  },
});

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
  accentColor?: string;
  transactionType?: TransactionAccentType | string;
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
  accentColor,
  transactionType,
  autoOpen = false,
}: CalculatorAmountFieldProps) {
  const { colors } = useAppTheme();
  const generatedId = React.useId();
  const fieldId = id ?? generatedId;
  const fieldRef = useRef<NativeView>(null);
  const scrollContext = useContext(CalculatorScrollContext);
  const {
    activeFieldId,
    draft,
    openKeyboard,
    closeKeyboard,
    updateFieldAccentColor,
  } = useCalculatorKeyboard();

  const resolvedAccentColor =
    accentColor ??
    (transactionType
      ? getTransactionAccentColor(transactionType, colors)
      : undefined);

  const isActive = activeFieldId === fieldId;
  const activeValue = isActive ? evaluateAmountExpression(draft) : null;
  const cursorOpacity = useSharedValue(0);
  const cursorStyle = useAnimatedStyle(() => ({ opacity: cursorOpacity.value }));
  const hasAutoOpened = useRef(false);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;

  useEffect(() => {
    return () => {
      if (isActiveRef.current) {
        closeKeyboard();
      }
    };
  }, [closeKeyboard]);

  useEffect(() => {
    if (isActive) {
      updateFieldAccentColor(fieldId, resolvedAccentColor);
    }
  }, [fieldId, isActive, resolvedAccentColor, updateFieldAccentColor]);

  useEffect(() => {
    if (!isActive) return undefined;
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
        accentColor: resolvedAccentColor,
        onConfirm: onChangeValue,
        fieldRef,
        scrollContext,
      });
    }, 180);
    return () => clearTimeout(timer);
  }, [
    autoOpen,
    fieldId,
    value,
    resolvedAccentColor,
    onChangeValue,
    fieldRef,
    scrollContext,
    openKeyboard,
  ]);

  return (
    <Pressable
      ref={fieldRef}
      onPress={() =>
        openKeyboard({
          id: fieldId,
          value,
          accentColor: resolvedAccentColor,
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
        <Text numberOfLines={1} className={valueClassName}>
          {isActive
            ? activeValue === null
              ? `R$ ${draft}`
              : numberToCurrencyMaskBRL(activeValue)
            : numberToCurrencyMaskBRL(value)}
        </Text>
        {isActive ? (
          <Animated.View
            className="ml-1 h-6 w-[2px] rounded-full"
            style={[
              {
                backgroundColor:
                  cursorColor ?? resolvedAccentColor ?? colors.primary,
              },
              cursorStyle,
            ]}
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
    const scrollContext = useMemo(() => ({ scrollRef, scrollOffset }), []);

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
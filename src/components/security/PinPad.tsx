import React, { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Delete, Fingerprint } from 'lucide-react-native';
import { useAppTheme } from '@/theme/ThemeProvider';

interface PinPadProps {
  length: 4 | 6;
  value: string;
  onChange: (next: string) => void;
  onComplete: (pin: string) => void;
  error?: boolean;
  disabled?: boolean;
  showBiometricButton?: boolean;
  onBiometricPress?: () => void;
}

const KEYPAD_ROWS: (string | 'bio' | 'backspace')[][] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['bio', '0', 'backspace'],
];

export function PinPad({
  length,
  value,
  onChange,
  onComplete,
  error = false,
  disabled = false,
  showBiometricButton = false,
  onBiometricPress,
}: PinPadProps) {
  const { colors } = useAppTheme();
  const shakeX = useSharedValue(0);

  useEffect(() => {
    if (error) {
      shakeX.value = withSequence(
        withTiming(-10, { duration: 45 }),
        withTiming(10, { duration: 45 }),
        withTiming(-8, { duration: 45 }),
        withTiming(8, { duration: 45 }),
        withTiming(0, { duration: 45 })
      );
    }
  }, [error, shakeX]);

  const dotsStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  function handleDigitPress(digit: string) {
    if (disabled || value.length >= length) return;
    const next = `${value}${digit}`;
    onChange(next);
    if (next.length === length) {
      onComplete(next);
    }
  }

  function handleBackspace() {
    if (disabled || value.length === 0) return;
    onChange(value.slice(0, -1));
  }

  return (
    <View className="w-full items-center">
      {/* Indicador visual dos dígitos */}
      <Animated.View style={dotsStyle} className="mb-7 flex-row items-center justify-center gap-4">
        {Array.from({ length }).map((_, index) => {
          const filled = index < value.length;
          return (
            <View
              key={index}
              className="h-4 w-4 rounded-full border-2"
              style={{
                backgroundColor: error ? colors.expense : filled ? colors.primary : 'transparent',
                borderColor: error ? colors.expense : filled ? colors.primary : colors.border,
              }}
            />
          );
        })}
      </Animated.View>

      {/* Teclado numérico customizado */}
      <View className="w-full max-w-[280px] gap-3">
        {KEYPAD_ROWS.map((row, rowIndex) => (
          <View key={rowIndex} className="flex-row justify-between gap-3">
            {row.map((cell) => {
              if (cell === 'bio') {
                if (!showBiometricButton || !onBiometricPress) {
                  return <View key="empty-left" className="h-16 flex-1" />;
                }
                return (
                  <Pressable
                    key="bio"
                    onPress={onBiometricPress}
                    disabled={disabled}
                    className="h-16 flex-1 items-center justify-center rounded-2xl bg-primary/10 active:opacity-75 disabled:opacity-40"
                  >
                    <Fingerprint size={24} color={colors.primary} />
                  </Pressable>
                );
              }

              if (cell === 'backspace') {
                return (
                  <Pressable
                    key="backspace"
                    onPress={handleBackspace}
                    disabled={disabled}
                    className="h-16 flex-1 items-center justify-center rounded-2xl bg-slate-100 active:opacity-70 disabled:opacity-40 dark:bg-slate-800"
                  >
                    <Delete size={22} color={colors.text} />
                  </Pressable>
                );
              }

              return (
                <Pressable
                  key={cell}
                  onPress={() => handleDigitPress(cell)}
                  disabled={disabled}
                  className="h-16 flex-1 items-center justify-center rounded-2xl bg-card-light shadow-sm active:scale-95 active:opacity-80 disabled:opacity-40 dark:bg-card-dark"
                  style={{ borderWidth: 1, borderColor: colors.border }}
                >
                  <Text className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {cell}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

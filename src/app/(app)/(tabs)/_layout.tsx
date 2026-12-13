import React, { useEffect, useState } from 'react';
import { Alert, BackHandler, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {
  ArrowLeftRight,
  CalendarDays,
  CreditCard,
  Home,
  LayoutGrid,
  Plus,
  Receipt,
  TrendingDown,
  TrendingUp,
} from 'lucide-react-native';
import { useTransactionModal } from '@/components/transactions/TransactionModalProvider';
import { getCreditCardsByUser } from '@/services/supabaseRepository';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';

export default function AppGroupLayout() {
  const { colors } = useAppTheme();
  const { user } = useAuth();
  const { openTransactionModal: openSharedTransactionModal } = useTransactionModal();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const [quickMenuVisible, setQuickMenuVisible] = useState(false);
  const [checkingCards, setCheckingCards] = useState(false);
  const closeIconRotation = useSharedValue(0);

  const tabBarBottomPadding = Math.max(insets.bottom, 8);
  const tabBarHeight = 60 + tabBarBottomPadding;
  const closeIconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${closeIconRotation.value}deg` }],
  }));

  useEffect(() => {
    // Reanimated shared values are intentionally mutated to drive UI-thread animations.
    // eslint-disable-next-line react-hooks/immutability
    closeIconRotation.value = withTiming(quickMenuVisible ? 135 : 0, { duration: 220 });
  }, [closeIconRotation, quickMenuVisible]);

  useEffect(() => {
    if (!quickMenuVisible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setQuickMenuVisible(false);
      return true;
    });
    return () => subscription.remove();
  }, [quickMenuVisible]);

  function triggerMenuHaptic() {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    }
  }

  function openQuickMenu() {
    triggerMenuHaptic();
    setQuickMenuVisible(true);
  }

  function toggleQuickMenu() {
    setQuickMenuVisible((previous) => {
      const next = !previous;
      if (next) triggerMenuHaptic();
      return next;
    });
  }

  function openTransactionModal(type: 'expense' | 'income' | 'transfer' | 'card_expense') {
    setQuickMenuVisible(false);
    openSharedTransactionModal({ type });
  }

  async function handleCardExpense() {
    if (checkingCards) return;
    setQuickMenuVisible(false);
    if (!user?.id) {
      Alert.alert('Sessão indisponível', 'Entre novamente para criar um lançamento.');
      return;
    }
    setCheckingCards(true);
    try {
      const cards = await getCreditCardsByUser(user.id);
      if (cards.length === 0) {
        Alert.alert(
          'Nenhum cartão cadastrado',
          'Cadastre um cartão para lançar uma despesa no crédito.',
          [
            { text: 'Agora não', style: 'cancel' },
            { text: 'Cadastrar cartão', onPress: () => router.push('/(app)/cards') },
          ]
        );
        return;
      }
      openTransactionModal('card_expense');
    } catch (error) {
      Alert.alert(
        'Não foi possível verificar os cartões',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
    } finally {
      setCheckingCards(false);
    }
  }

  return (
    <View className="flex-1">
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarLabelStyle: {
            fontSize: 11,
            fontWeight: '600',
            marginTop: 2,
          },
          tabBarStyle: {
            backgroundColor: colors.card,
            borderTopColor: colors.border,
            borderTopWidth: 1,
            height: tabBarHeight,
            paddingTop: 6,
            paddingBottom: tabBarBottomPadding,
            elevation: 8,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Principal',
            tabBarIcon: ({ color, size }) => <Home size={size - 2} color={color} />,
          }}
        />
        <Tabs.Screen
          name="transactions"
          options={{
            title: 'Transações',
            tabBarIcon: ({ color, size }) => <Receipt size={size - 2} color={color} />,
          }}
        />
        <Tabs.Screen
          name="quick-add-placeholder"
          options={{
            title: '',
            tabBarButton: () => (
              <View className="flex-1 items-center justify-center">
                <Pressable
                  onPress={toggleQuickMenu}
                  accessibilityLabel="Novo lançamento"
                  className="-mt-7 h-16 w-16 items-center justify-center rounded-full bg-primary shadow-lg active:scale-95"
                  style={{
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.35,
                    shadowRadius: 8,
                    elevation: 6,
                    zIndex: 50,
                  }}
                >
                  <Animated.View style={closeIconStyle}>
                    <Plus size={30} color="#FFFFFF" strokeWidth={2.6} />
                  </Animated.View>
                </Pressable>
              </View>
            ),
          }}
          listeners={{
            tabPress: (event) => {
              event.preventDefault();
              openQuickMenu();
            },
          }}
        />
        <Tabs.Screen
          name="planning"
          options={{
            title: 'Planejamento',
            tabBarIcon: ({ color, size }) => <CalendarDays size={size - 2} color={color} />,
          }}
        />
        <Tabs.Screen
          name="more"
          options={{
            title: 'Mais',
            tabBarIcon: ({ color, size }) => <LayoutGrid size={size - 2} color={color} />,
          }}
        />
      </Tabs>

      <View
        pointerEvents={quickMenuVisible ? 'box-none' : 'none'}
        style={[StyleSheet.absoluteFill, { zIndex: 40, elevation: 40 }]}
      >
        {quickMenuVisible ? (
          <>
            <Animated.View
              entering={FadeIn.duration(180)}
              exiting={FadeOut.duration(150)}
              style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)' }]}
            >
              <Pressable
                onPress={() => setQuickMenuVisible(false)}
                accessibilityLabel="Fechar menu rápido"
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
            <QuickAction
              label="Receita"
              color={colors.income}
              onPress={() => openTransactionModal('income')}
              left={screenWidth * 0.14 - 42}
              bottom={tabBarHeight + 18}
              delay={0}
            >
              <TrendingUp size={23} color="#FFFFFF" />
            </QuickAction>
            <QuickAction
              label="Cartão"
              color="#06B6D4"
              onPress={handleCardExpense}
              left={screenWidth * 0.37 - 42}
              bottom={tabBarHeight + 64}
              delay={35}
            >
              <CreditCard size={22} color="#FFFFFF" />
            </QuickAction>
            <QuickAction
              label="Despesa"
              color={colors.expense}
              onPress={() => openTransactionModal('expense')}
              left={screenWidth * 0.63 - 42}
              bottom={tabBarHeight + 64}
              delay={70}
            >
              <TrendingDown size={23} color="#FFFFFF" />
            </QuickAction>
            <QuickAction
              label="Transferência"
              color={colors.primary}
              onPress={() => openTransactionModal('transfer')}
              left={screenWidth * 0.86 - 42}
              bottom={tabBarHeight + 18}
              delay={105}
            >
              <ArrowLeftRight size={22} color="#FFFFFF" />
            </QuickAction>
          </>
        ) : null}
      </View>

    </View>
  );
}

function QuickAction({
  label,
  color,
  onPress,
  children,
  left,
  bottom,
  delay,
}: {
  label: string;
  color: string;
  onPress: () => void;
  children: React.ReactNode;
  left: number;
  bottom: number;
  delay: number;
}) {
  return (
    <Animated.View
      entering={FadeIn.duration(180).delay(delay)}
      exiting={FadeOut.duration(100)}
      className="absolute w-[84px] items-center"
      style={{ left, bottom, zIndex: 50, elevation: 50 }}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        className="w-full items-center active:scale-95"
      >
        <View
          className="h-16 w-16 items-center justify-center rounded-full shadow-lg"
          style={{ backgroundColor: color, elevation: 8 }}
        >
          {children}
        </View>
        <Text
          className="mt-2 rounded-full bg-slate-900/85 px-2.5 py-0.5 text-center text-xs font-bold text-white"
          numberOfLines={1}
        >
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

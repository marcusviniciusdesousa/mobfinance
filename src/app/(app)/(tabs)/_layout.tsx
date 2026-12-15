import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { BottomTabBar, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  interpolate,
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
import { useConfirm, useToast } from '@/components/common/FeedbackProvider';
import { useTransactionModal } from '@/components/transactions/TransactionModalProvider';
import {
  TabBarVisibilityProvider,
  useTabBarVisibility,
} from '@/contexts/TabBarVisibilityContext';
import { getCreditCardsByUser } from '@/services/supabaseRepository';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';

/** Tons suavizados e equilibrados para os atalhos do menu rápido. */
const QUICK_ACTION_COLORS = {
  income: '#3D9A8B',
  card: '#4A9BB5',
  expense: '#D4605E',
  transfer: '#7A6FB0',
} as const;

const QUICK_MENU_BACKDROP = 'rgba(0, 0, 0, 0.75)';
const QUICK_ACTION_WIDTH = 104;

function AnimatedTabBar({
  props,
  tabBarHeight,
  quickMenuVisible,
}: {
  props: BottomTabBarProps;
  tabBarHeight: number;
  quickMenuVisible: boolean;
}) {
  const { visibility, isHidden } = useTabBarVisibility();

  // Inclui +48px para ocultar completamente o botão "+" (-mt-8) e sua sombra
  const hiddenOffset = tabBarHeight + 48;

  const animatedContainerStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(visibility.value, [0, 1], [hiddenOffset, 0]),
      },
    ],
    opacity: interpolate(visibility.value, [0, 0.3, 1], [0, 0.85, 1]),
  }));

  return (
    <Animated.View
      pointerEvents={isHidden && !quickMenuVisible ? 'none' : 'auto'}
      style={[styles.tabBarWrapper, animatedContainerStyle]}
    >
      <BottomTabBar {...props} />
    </Animated.View>
  );
}

function AppTabsContent() {
  const { colors } = useAppTheme();
  const { user } = useAuth();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const { openTransactionModal: openSharedTransactionModal } = useTransactionModal();
  const { setForceVisible } = useTabBarVisibility();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const [quickMenuVisible, setQuickMenuVisible] = useState(false);
  const [checkingCards, setCheckingCards] = useState(false);
  const closeIconRotation = useSharedValue(0);

  const tabBarBottomPadding = Math.max(insets.bottom, 8);
  const tabBarHeight = 66 + tabBarBottomPadding;

  const closeIconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${closeIconRotation.value}deg` }],
  }));

  useEffect(() => {
    setForceVisible(quickMenuVisible);
  }, [quickMenuVisible, setForceVisible]);

  useEffect(() => {
    closeIconRotation.value = withTiming(quickMenuVisible ? 135 : 0, {
      duration: 260,
      easing: Easing.out(Easing.cubic),
    });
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
      showToast({
        type: 'error',
        title: 'Sessão indisponível',
        message: 'Entre novamente para criar um lançamento.',
      });
      return;
    }
    setCheckingCards(true);
    try {
      const cards = await getCreditCardsByUser(user.id);
      if (cards.length === 0) {
        const shouldCreate = await confirm({
          title: 'Nenhum cartão cadastrado',
          message: 'Cadastre um cartão para lançar uma despesa no crédito.',
          confirmText: 'Cadastrar cartão',
          cancelText: 'Agora não',
        });
        if (shouldCreate) {
          router.push('/(app)/cards');
        }
        return;
      }
      openTransactionModal('card_expense');
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível verificar os cartões',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    } finally {
      setCheckingCards(false);
    }
  }

  const halfActionWidth = QUICK_ACTION_WIDTH / 2;

  return (
    <View className="flex-1">
      <Tabs
        tabBar={(props) => (
          <AnimatedTabBar
            props={props}
            tabBarHeight={tabBarHeight}
            quickMenuVisible={quickMenuVisible}
          />
        )}
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarLabelStyle: {
            fontSize: 12,
            fontWeight: '600',
            marginTop: 2,
          },
          tabBarStyle: {
            backgroundColor: colors.card,
            borderTopColor: colors.border,
            borderTopWidth: 1,
            height: tabBarHeight,
            paddingTop: 8,
            paddingBottom: tabBarBottomPadding,
            elevation: 8,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Principal',
            tabBarIcon: ({ color, size }) => <Home size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="transactions"
          options={{
            title: 'Transações',
            tabBarIcon: ({ color, size }) => <Receipt size={size} color={color} />,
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
                  className="-mt-8 h-[68px] w-[68px] items-center justify-center rounded-full bg-primary shadow-lg active:scale-95"
                  style={{
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.3,
                    shadowRadius: 8,
                    elevation: 6,
                    zIndex: 50,
                  }}
                >
                  <Animated.View style={closeIconStyle}>
                    <Plus size={32} color="#FFFFFF" strokeWidth={2.6} />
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
            tabBarIcon: ({ color, size }) => <CalendarDays size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="more"
          options={{
            title: 'Mais',
            tabBarIcon: ({ color, size }) => <LayoutGrid size={size} color={color} />,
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
              entering={FadeIn.duration(240).easing(Easing.out(Easing.cubic))}
              exiting={FadeOut.duration(180).easing(Easing.in(Easing.cubic))}
              style={[StyleSheet.absoluteFill, { backgroundColor: QUICK_MENU_BACKDROP }]}
            >
              <Pressable
                onPress={() => setQuickMenuVisible(false)}
                accessibilityLabel="Fechar menu rápido"
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
            <QuickAction
              label="Receita"
              color={QUICK_ACTION_COLORS.income}
              onPress={() => openTransactionModal('income')}
              left={screenWidth * 0.17 - halfActionWidth}
              bottom={tabBarHeight + 20}
              delay={0}
            >
              <TrendingUp size={26} color="#FFFFFF" />
            </QuickAction>
            <QuickAction
              label="Cartão"
              color={QUICK_ACTION_COLORS.card}
              onPress={() => void handleCardExpense()}
              left={screenWidth * 0.39 - halfActionWidth}
              bottom={tabBarHeight + 78}
              delay={40}
            >
              <CreditCard size={25} color="#FFFFFF" />
            </QuickAction>
            <QuickAction
              label="Despesa"
              color={QUICK_ACTION_COLORS.expense}
              onPress={() => openTransactionModal('expense')}
              left={screenWidth * 0.61 - halfActionWidth}
              bottom={tabBarHeight + 78}
              delay={80}
            >
              <TrendingDown size={26} color="#FFFFFF" />
            </QuickAction>
            <QuickAction
              label="Transferência"
              color={QUICK_ACTION_COLORS.transfer}
              onPress={() => openTransactionModal('transfer')}
              left={screenWidth * 0.83 - halfActionWidth}
              bottom={tabBarHeight + 20}
              delay={120}
            >
              <ArrowLeftRight size={25} color="#FFFFFF" />
            </QuickAction>
          </>
        ) : null}
      </View>
    </View>
  );
}

export default function AppGroupLayout() {
  return (
    <TabBarVisibilityProvider>
      <AppTabsContent />
    </TabBarVisibilityProvider>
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
      entering={FadeInDown.delay(delay).springify().damping(26).stiffness(170).mass(1)}
      exiting={FadeOutDown.duration(140).easing(Easing.in(Easing.cubic))}
      className="absolute items-center"
      style={{ width: QUICK_ACTION_WIDTH, left, bottom, zIndex: 50, elevation: 50 }}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        className="w-full items-center active:scale-95"
      >
        <View
          className="h-[68px] w-[68px] items-center justify-center rounded-full shadow-lg"
          style={{ backgroundColor: color, elevation: 8 }}
        >
          {children}
        </View>
        <Text
          className="mt-2.5 rounded-full px-3 py-1 text-center text-[13px] font-bold text-white"
          style={{ backgroundColor: 'rgba(255,255,255,0.14)' }}
          numberOfLines={1}
        >
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tabBarWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    elevation: 8,
  },
});
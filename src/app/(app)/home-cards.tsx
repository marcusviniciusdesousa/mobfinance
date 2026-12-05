import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  Clock3,
  CreditCard,
  GripVertical,
  Receipt,
  Scale,
  Target,
  Wallet,
  SlidersHorizontal,
} from 'lucide-react-native';
import {
  getLocalProfile,
  normalizeHomeCardsConfig,
  saveHomeCardsConfigOffline,
} from '@/database/sqlite';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  DEFAULT_HOME_CARDS_CONFIG,
  type HomeCardConfig,
  type HomeCardId,
} from '@/types/database';

const CARD_ROW_HEIGHT = 96;

const HOME_CARD_OPTIONS = [
  {
    id: 'accounts',
    label: 'Contas',
    description: 'Saldos e contas cadastradas',
    Icon: Wallet,
  },
  {
    id: 'credit_cards',
    label: 'Cartões de crédito',
    description: 'Faturas e cartões cadastrados',
    Icon: CreditCard,
  },
  {
    id: 'monthly_balance',
    label: 'Balanço mensal',
    description: 'Receitas, despesas e saldo do mês',
    Icon: Scale,
  },
  {
    id: 'category_expenses',
    label: 'Despesas por categoria',
    description: 'Categorias com maior gasto',
    Icon: Receipt,
  },
  {
    id: 'monthly_planning',
    label: 'Planejamento mensal',
    description: 'Progresso dos orçamentos',
    Icon: CalendarDays,
  },
  {
    id: 'goals',
    label: 'Objetivos',
    description: 'Metas financeiras em andamento',
    Icon: Target,
  },
  {
    id: 'spending_goal',
    label: 'Meta de gastos',
    description: 'Disponível nesta semana ou por dia',
    Icon: SlidersHorizontal,
  },
  {
    id: 'recent_transactions',
    label: 'Últimas movimentações',
    description: 'Lançamentos recentes',
    Icon: Clock3,
  },
  {
    id: 'pending_bills',
    label: 'Contas pendentes',
    description: 'Despesas ainda não pagas',
    Icon: Clock3,
  },
  {
    id: 'credit_limit_overview',
    label: 'Limite disponível',
    description: 'Limite restante por cartão',
    Icon: CreditCard,
  },
  {
    id: 'daily_average',
    label: 'Média diária',
    description: 'Média de despesas por dia no mês',
    Icon: Activity,
  },
] satisfies { id: HomeCardId; label: string; description: string; Icon: typeof Wallet }[];

function getDefaultConfig(): HomeCardConfig[] {
  return DEFAULT_HOME_CARDS_CONFIG.map((item) => ({ ...item }));
}

interface HomeCardRowProps {
  item: HomeCardConfig;
  index: number;
  itemCount: number;
  draggedIndex: SharedValue<number>;
  dragTranslationY: SharedValue<number>;
  dragging: boolean;
  onDragStateChange: (dragging: boolean) => void;
  onReorder: (cardId: HomeCardId, targetIndex: number) => void;
  onMove: (cardId: HomeCardId, direction: -1 | 1) => void;
  onToggleVisible: (cardId: HomeCardId, visible: boolean) => void;
  onToggleViewMode: (cardId: HomeCardId) => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}

function HomeCardRow({
  item,
  index,
  itemCount,
  draggedIndex,
  dragTranslationY,
  dragging,
  onDragStateChange,
  onReorder,
  onMove,
  onToggleVisible,
  onToggleViewMode,
  colors,
}: HomeCardRowProps) {
  const option = HOME_CARD_OPTIONS.find((candidate) => candidate.id === item.id);
  const viewMode = item.viewMode ?? 'detailed';
  const animatedStyle = useAnimatedStyle(() => {
    const activeIndex = draggedIndex.value;
    if (activeIndex < 0) {
      return {
        zIndex: 0,
        elevation: 0,
        transform: [{ translateY: 0 }, { scale: 1 }],
      };
    }

    const targetIndex = Math.max(
      0,
      Math.min(itemCount - 1, activeIndex + Math.round(dragTranslationY.value / CARD_ROW_HEIGHT))
    );
    if (index === activeIndex) {
      return {
        zIndex: 50,
        elevation: 8,
        transform: [{ translateY: dragTranslationY.value }, { scale: 1.03 }],
      };
    }

    let translateY = 0;
    if (targetIndex > activeIndex && index > activeIndex && index <= targetIndex) {
      translateY = -CARD_ROW_HEIGHT;
    } else if (targetIndex < activeIndex && index < activeIndex && index >= targetIndex) {
      translateY = CARD_ROW_HEIGHT;
    }
    return {
      zIndex: 0,
      elevation: 0,
      transform: [{ translateY: withSpring(translateY) }, { scale: 1 }],
    };
  }, [draggedIndex, dragTranslationY, index, itemCount]);

  const dragGesture = useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(120)
        .onStart(() => {
          // Gesture callbacks intentionally mutate Reanimated shared values on the UI thread.
          // eslint-disable-next-line react-hooks/immutability
          draggedIndex.value = index;
          // eslint-disable-next-line react-hooks/immutability
          dragTranslationY.value = 0;
          runOnJS(onDragStateChange)(true);
        })
        .onUpdate((event) => {
          // eslint-disable-next-line react-hooks/immutability
          dragTranslationY.value = event.translationY;
        })
        .onEnd(() => {
          const targetIndex = Math.max(
            0,
            Math.min(
              itemCount - 1,
              index + Math.round(dragTranslationY.value / CARD_ROW_HEIGHT)
            )
          );
          runOnJS(onReorder)(item.id, targetIndex);
        })
        .onFinalize(() => {
          if (draggedIndex.value === index) {
            // eslint-disable-next-line react-hooks/immutability
            draggedIndex.value = -1;
            // eslint-disable-next-line react-hooks/immutability
            dragTranslationY.value = withSpring(0);
            runOnJS(onDragStateChange)(false);
          }
        }),
    [
      dragTranslationY,
      draggedIndex,
      index,
      item.id,
      itemCount,
      onDragStateChange,
      onReorder,
    ]
  );

  if (!option) return null;
  const { Icon } = option;

  return (
    <Animated.View
      layout={LinearTransition.springify()}
      style={[animatedStyle, { height: CARD_ROW_HEIGHT }]}
      className="flex-row items-center px-3"
    >
      <View className="mr-2 flex-row items-center">
        <GestureDetector gesture={dragGesture}>
          <Animated.View
            accessibilityRole="button"
            accessibilityLabel={`Arraste para reordenar ${option.label}`}
            className="h-10 w-7 items-center justify-center"
          >
            <GripVertical size={18} color={dragging ? colors.primary : colors.textMuted} />
          </Animated.View>
        </GestureDetector>
        <View className="ml-1">
          <Pressable
            onPress={() => onMove(item.id, -1)}
            disabled={index === 0 || dragging}
            accessibilityRole="button"
            accessibilityLabel={`Mover ${option.label} para cima`}
            className="h-8 w-7 items-center justify-center active:opacity-60"
            style={{ opacity: index === 0 || dragging ? 0.3 : 1 }}
          >
            <ArrowUp size={16} color={colors.textMuted} />
          </Pressable>
          <Pressable
            onPress={() => onMove(item.id, 1)}
            disabled={index === itemCount - 1 || dragging}
            accessibilityRole="button"
            accessibilityLabel={`Mover ${option.label} para baixo`}
            className="h-8 w-7 items-center justify-center active:opacity-60"
            style={{ opacity: index === itemCount - 1 || dragging ? 0.3 : 1 }}
          >
            <ArrowDown size={16} color={colors.textMuted} />
          </Pressable>
        </View>
      </View>

      <View className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-primary/10">
        <Icon size={19} color={colors.primary} />
      </View>
      <View className="flex-1 pr-1">
        <Text className="text-sm font-bold text-slate-900 dark:text-slate-100" numberOfLines={1}>
          {option.label}
        </Text>
        <Text
          className="mt-0.5 text-xs leading-4 text-slate-500 dark:text-slate-400"
          numberOfLines={2}
        >
          {option.description}
        </Text>
        <Pressable
          onPress={() => onToggleViewMode(item.id)}
          accessibilityRole="button"
          accessibilityLabel={`Alternar visualização de ${option.label}`}
          className="mt-1 self-start rounded-full bg-primary/10 px-2 py-0.5 active:opacity-70"
        >
          <Text className="text-[10px] font-bold text-primary">
            {viewMode === 'compact' ? 'Compacto' : 'Detalhado'}
          </Text>
        </Pressable>
      </View>
      <Switch
        value={item.visible}
        onValueChange={(visible) => onToggleVisible(item.id, visible)}
        disabled={dragging}
        accessibilityLabel={`Exibir ${option.label}`}
        trackColor={{ false: '#94A3B8', true: colors.primaryLight }}
        thumbColor={item.visible ? colors.primary : '#F8FAFC'}
      />
    </Animated.View>
  );
}

export default function HomeCardsScreen() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const userId = user?.id;
  const [config, setConfig] = useState<HomeCardConfig[]>(getDefaultConfig);
  const [dragging, setDragging] = useState(false);
  const draggedIndex = useSharedValue(-1);
  const dragTranslationY = useSharedValue(0);

  useFocusEffect(
    useCallback(() => {
      if (!userId) {
        setConfig(getDefaultConfig());
        return;
      }

      try {
        const profile = getLocalProfile(userId);
        setConfig(normalizeHomeCardsConfig(profile?.home_cards_config));
      } catch (error) {
        Alert.alert(
          'Não foi possível carregar',
          error instanceof Error ? error.message : 'Tente novamente.'
        );
      }
    }, [userId])
  );

  const saveConfig = useCallback(
    (nextConfig: HomeCardConfig[]) => {
      if (!userId) {
        Alert.alert('Perfil indisponível', 'Entre novamente para salvar esta configuração.');
        return;
      }

      try {
        saveHomeCardsConfigOffline(userId, nextConfig);
        setConfig(normalizeHomeCardsConfig(nextConfig));
      } catch (error) {
        Alert.alert(
          'Não foi possível salvar',
          error instanceof Error ? error.message : 'Tente novamente.'
        );
      }
    },
    [userId]
  );

  const orderedConfig = useMemo(
    () => [...config].sort((a, b) => a.order - b.order),
    [config]
  );

  const reorderCard = useCallback(
    (cardId: HomeCardId, targetIndex: number) => {
      const currentIndex = orderedConfig.findIndex((item) => item.id === cardId);
      if (currentIndex < 0 || targetIndex === currentIndex) return;
      const nextConfig = [...orderedConfig];
      const [movedCard] = nextConfig.splice(currentIndex, 1);
      nextConfig.splice(targetIndex, 0, movedCard);
      saveConfig(nextConfig.map((item, index) => ({ ...item, order: index })));
    },
    [orderedConfig, saveConfig]
  );

  const moveCard = useCallback(
    (cardId: HomeCardId, direction: -1 | 1) => {
      const currentIndex = orderedConfig.findIndex((item) => item.id === cardId);
      const targetIndex = currentIndex + direction;
      if (currentIndex < 0 || targetIndex < 0 || targetIndex >= orderedConfig.length) return;
      reorderCard(cardId, targetIndex);
    },
    [orderedConfig, reorderCard]
  );

  const toggleCard = useCallback(
    (cardId: HomeCardId, visible: boolean) => {
      saveConfig(
        orderedConfig.map((item) =>
          item.id === cardId ? { ...item, visible } : { ...item }
        )
      );
    },
    [orderedConfig, saveConfig]
  );

  const toggleViewMode = useCallback(
    (cardId: HomeCardId) => {
      saveConfig(
        orderedConfig.map((item) =>
          item.id === cardId
            ? {
                ...item,
                viewMode: (item.viewMode ?? 'detailed') === 'detailed' ? 'compact' : 'detailed',
              }
            : { ...item }
        )
      );
    },
    [orderedConfig, saveConfig]
  );

  function restoreDefaults() {
    saveConfig(getDefaultConfig());
  }

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark" edges={[]}>
      <View
        className="flex-row items-center bg-primary px-4 pb-5"
        style={{ paddingTop: Math.max(insets.top, 20) + 10 }}
      >
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-white/15 active:opacity-70"
        >
          <ArrowLeft size={21} color="#FFFFFF" />
        </Pressable>
        <Text className="flex-1 text-lg font-extrabold text-white" numberOfLines={1}>
          Cards da tela inicial
        </Text>
        <Pressable onPress={restoreDefaults} className="ml-2 px-1 py-2 active:opacity-70">
          <Text className="text-xs font-bold text-white">Restaurar padrão</Text>
        </Pressable>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 20, paddingBottom: 112 }}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!dragging}
      >
        <Text className="mb-4 text-sm leading-5 text-slate-500 dark:text-slate-400">
          Arraste os cards para reordenar. Também é possível ajustar a ordem pelas setas, escolher
          a visualização e ocultar itens.
        </Text>

        <View className="overflow-hidden rounded-3xl bg-card-light dark:bg-card-dark">
          {orderedConfig.map((item, index) => (
            <View
              key={item.id}
              className={
                index < orderedConfig.length - 1
                  ? 'border-b border-slate-100 dark:border-slate-700'
                  : ''
              }
            >
              <HomeCardRow
                item={item}
                index={index}
                itemCount={orderedConfig.length}
                draggedIndex={draggedIndex}
                dragTranslationY={dragTranslationY}
                dragging={dragging}
                onDragStateChange={setDragging}
                onReorder={reorderCard}
                onMove={moveCard}
                onToggleVisible={toggleCard}
                onToggleViewMode={toggleViewMode}
                colors={colors}
              />
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

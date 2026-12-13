import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Switch, Text, View } from 'react-native';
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
import * as Haptics from 'expo-haptics';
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
  getProfile,
  normalizeHomeCardsConfig,
  saveHomeCardsConfig,
} from '@/services/supabaseRepository';
import { notifyDataChanged } from '@/services/dataRefresh';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import {
  DEFAULT_HOME_CARDS_CONFIG,
  type HomeCardConfigItem as HomeCardConfig,
  type HomeCardKey as HomeCardId,
  type HomeCardViewMode,
  HOME_CARD_VIEW_MODES,
} from '@/types/database';

const CARD_ROW_HEIGHT = 96;

const VIEW_MODE_LABELS: Record<HomeCardViewMode, string> = {
  detailed: 'Detalhado',
  compact: 'Compacto',
  floating: 'Flutuantes',
  carousel: 'Carrossel',
  consolidated: 'Consolidado',
  summary: 'Resumo',
  grid: 'Grade',
  top3: 'Top 3',
  savings: 'Economia',
};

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
    id: 'expenses_by_category',
    label: 'Despesas por categoria',
    description: 'Categorias com maior gasto',
    Icon: Receipt,
  },
  {
    id: 'planning',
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

function nextViewMode(item: HomeCardConfig): HomeCardViewMode {
  const modes = HOME_CARD_VIEW_MODES[item.key];
  const index = modes.indexOf(item.viewMode ?? 'detailed');
  return modes[(index + 1) % modes.length] ?? modes[0];
}

function getDefaultConfig(): HomeCardConfig[] {
  return DEFAULT_HOME_CARDS_CONFIG.map((item) => ({ ...item }));
}

/** Feedback tátil ao iniciar o arraste (executado na thread JS via runOnJS). */
function triggerDragHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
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
  const option = HOME_CARD_OPTIONS.find((candidate) => candidate.id === item.key);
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
          runOnJS(triggerDragHaptic)();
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
          runOnJS(onReorder)(item.key, targetIndex);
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
      item.key,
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
            onPress={() => onMove(item.key, -1)}
            disabled={index === 0 || dragging}
            accessibilityRole="button"
            accessibilityLabel={`Mover ${option.label} para cima`}
            className="h-8 w-7 items-center justify-center active:opacity-60"
            style={{ opacity: index === 0 || dragging ? 0.3 : 1 }}
          >
            <ArrowUp size={16} color={colors.textMuted} />
          </Pressable>
          <Pressable
            onPress={() => onMove(item.key, 1)}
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
          onPress={() => onToggleViewMode(item.key)}
          accessibilityRole="button"
          accessibilityLabel={`Alternar visualização de ${option.label}`}
          className="mt-1 self-start rounded-full bg-primary/10 px-2 py-0.5 active:opacity-70"
        >
          <Text className="text-[10px] font-bold text-primary">
            {VIEW_MODE_LABELS[viewMode]}
          </Text>
        </Pressable>
      </View>
      <Switch
        value={item.visible}
        onValueChange={(visible) => onToggleVisible(item.key, visible)}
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
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const draggedIndex = useSharedValue(-1);
  const dragTranslationY = useSharedValue(0);

  // Fonte da verdade síncrona: sempre contém a configuração mais recente (otimista).
  const latestConfigRef = useRef<HomeCardConfig[]>(getDefaultConfig());
  // Última configuração confirmada pelo servidor (usada para reverter em caso de falha).
  const confirmedConfigRef = useRef<HomeCardConfig[]>(getDefaultConfig());
  // Fila sequencial de gravações.
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const versionRef = useRef(0);
  const savedVersionRef = useRef(0);
  const pendingRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!userId) {
        const defaults = getDefaultConfig();
        latestConfigRef.current = defaults;
        confirmedConfigRef.current = defaults;
        setConfig(defaults);
        return;
      }

      const versionAtStart = versionRef.current;
      setLoading(true);
      (async () => {
        try {
          const profile = await getProfile(userId);
          // Não sobrescreve alterações locais feitas durante o carregamento ou ainda em fila.
          if (!active || pendingRef.current > 0 || versionRef.current !== versionAtStart) {
            return;
          }
          const normalized = normalizeHomeCardsConfig(profile?.home_cards_config);
          latestConfigRef.current = normalized;
          confirmedConfigRef.current = normalized;
          setConfig(normalized);
        } catch (error) {
          if (active) {
            Alert.alert(
              'Não foi possível carregar',
              error instanceof Error ? error.message : 'Tente novamente.'
            );
          }
        } finally {
          if (active) setLoading(false);
        }
      })();

      return () => {
        active = false;
      };
    }, [userId])
  );

  const saveConfig = useCallback(
    (nextConfig: HomeCardConfig[]) => {
      if (!userId) {
        Alert.alert('Perfil indisponível', 'Entre novamente para salvar esta configuração.');
        return;
      }

      // 1) Atualização otimista imediata + ref síncrona (cliques seguintes já partem daqui).
      const normalized = normalizeHomeCardsConfig(nextConfig);
      latestConfigRef.current = normalized;
      setConfig(normalized);

      const myVersion = ++versionRef.current;
      pendingRef.current += 1;
      setSaving(true);

      // 2) Serializa as gravações: uma por vez, sempre persistindo o estado mais recente.
      saveQueueRef.current = saveQueueRef.current.then(async () => {
        let snapshotVersion = versionRef.current;
        try {
          // Já coberto por uma gravação posterior que levou o estado mais recente.
          if (savedVersionRef.current >= myVersion) return;

          snapshotVersion = versionRef.current;
          const snapshot = latestConfigRef.current;
          const saved = await saveHomeCardsConfig(userId, snapshot);
          savedVersionRef.current = snapshotVersion;
          confirmedConfigRef.current = saved;
          notifyDataChanged();
        } catch (error) {
          // Só reverte se não houver alterações mais novas (que serão gravadas na sequência).
          if (versionRef.current === snapshotVersion) {
            latestConfigRef.current = confirmedConfigRef.current;
            if (mountedRef.current) setConfig(confirmedConfigRef.current);
          }
          Alert.alert(
            'Não foi possível salvar',
            error instanceof Error ? error.message : 'Tente novamente.'
          );
        } finally {
          pendingRef.current = Math.max(0, pendingRef.current - 1);
          if (pendingRef.current === 0 && mountedRef.current) setSaving(false);
        }
      });
    },
    [userId]
  );

  const reorderCard = useCallback(
    (cardId: HomeCardId, targetIndex: number) => {
      const current = latestConfigRef.current;
      const currentIndex = current.findIndex((item) => item.key === cardId);
      if (currentIndex < 0 || targetIndex === currentIndex) return;
      const nextConfig = current.map((item) => ({ ...item }));
      const [movedCard] = nextConfig.splice(currentIndex, 1);
      nextConfig.splice(targetIndex, 0, movedCard);
      saveConfig(nextConfig);
    },
    [saveConfig]
  );

  const moveCard = useCallback(
    (cardId: HomeCardId, direction: -1 | 1) => {
      const current = latestConfigRef.current;
      const currentIndex = current.findIndex((item) => item.key === cardId);
      const targetIndex = currentIndex + direction;
      if (currentIndex < 0 || targetIndex < 0 || targetIndex >= current.length) return;
      reorderCard(cardId, targetIndex);
    },
    [reorderCard]
  );

  const toggleCard = useCallback(
    (cardId: HomeCardId, visible: boolean) => {
      saveConfig(
        latestConfigRef.current.map((item) =>
          item.key === cardId ? { ...item, visible } : { ...item }
        )
      );
    },
    [saveConfig]
  );

  const toggleViewMode = useCallback(
    (cardId: HomeCardId) => {
      saveConfig(
        latestConfigRef.current.map((item) =>
          item.key === cardId
            ? {
                ...item,
                viewMode: nextViewMode(item),
              }
            : { ...item }
        )
      );
    },
    [saveConfig]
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
        {saving ? (
          <ActivityIndicator
            size="small"
            color="#FFFFFF"
            accessibilityLabel="Salvando configuração"
            style={{ opacity: 0.8 }}
          />
        ) : null}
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

        {loading ? (
          <View className="items-center py-6">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : null}

        <View className="overflow-hidden rounded-3xl bg-card-light dark:bg-card-dark">
          {config.map((item, index) => (
            <View
              key={item.key}
              className={
                index < config.length - 1
                  ? 'border-b border-slate-100 dark:border-slate-700'
                  : ''
              }
            >
              <HomeCardRow
                item={item}
                index={index}
                itemCount={config.length}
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

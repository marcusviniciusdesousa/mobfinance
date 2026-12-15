import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  Easing,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

interface TabBarVisibilityContextValue {
  /** 1 = visível, 0 = oculta */
  visibility: SharedValue<number>;
  isHidden: boolean;
  showTabBar: () => void;
  hideTabBar: () => void;
  setForceVisible: (force: boolean) => void;
}

const TabBarVisibilityContext = createContext<TabBarVisibilityContextValue | null>(null);

const HIDE_TRIGGER_OFFSET = 48;
const TOP_SAFE_ZONE = 24;
const DOWN_SCROLL_THRESHOLD = 18;
const UP_SCROLL_THRESHOLD = 12;

export function TabBarVisibilityProvider({ children }: { children: React.ReactNode }) {
  const visibility = useSharedValue(1);
  const isHiddenRef = useRef(false);
  const forceVisibleRef = useRef(false);
  const [isHidden, setIsHidden] = useState(false);

  const showTabBar = useCallback(() => {
    if (!isHiddenRef.current && visibility.value === 1) return;
    isHiddenRef.current = false;
    setIsHidden(false);
    visibility.value = withTiming(1, {
      duration: 220,
      easing: Easing.out(Easing.cubic),
    });
  }, [visibility]);

  const hideTabBar = useCallback(() => {
    if (forceVisibleRef.current) return;
    if (isHiddenRef.current && visibility.value === 0) return;
    isHiddenRef.current = true;
    setIsHidden(true);
    visibility.value = withTiming(0, {
      duration: 240,
      easing: Easing.out(Easing.cubic),
    });
  }, [visibility]);

  const setForceVisible = useCallback(
    (force: boolean) => {
      forceVisibleRef.current = force;
      if (force) {
        showTabBar();
      }
    },
    [showTabBar]
  );

  const value = useMemo(
    () => ({
      visibility,
      isHidden,
      showTabBar,
      hideTabBar,
      setForceVisible,
    }),
    [hideTabBar, isHidden, setForceVisible, showTabBar, visibility]
  );

  return (
    <TabBarVisibilityContext.Provider value={value}>
      {children}
    </TabBarVisibilityContext.Provider>
  );
}

export function useTabBarVisibility(): TabBarVisibilityContextValue {
  const context = useContext(TabBarVisibilityContext);
  if (!context) {
    throw new Error(
      'useTabBarVisibility deve ser usado dentro de TabBarVisibilityProvider.'
    );
  }
  return context;
}

/**
 * Hook para conectar qualquer ScrollView / Animated.ScrollView / FlatList
 * ao comportamento de auto-hide da TabBar e do botão central "+".
 */
export function useTabBarScroll() {
  const { showTabBar, hideTabBar } = useTabBarVisibility();
  const lastOffsetY = useRef(0);
  const directionalDelta = useRef(0);
  const lastDirection = useRef<'up' | 'down' | null>(null);

  // Sempre reexibe a TabBar ao trocar ou focar uma aba
  useFocusEffect(
    useCallback(() => {
      lastOffsetY.current = 0;
      directionalDelta.current = 0;
      lastDirection.current = null;
      showTabBar();
    }, [showTabBar])
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const nativeEvent = event?.nativeEvent;
      if (!nativeEvent) return;

      const offsetY = nativeEvent.contentOffset.y;
      const contentHeight = nativeEvent.contentSize.height;
      const viewportHeight = nativeEvent.layoutMeasurement.height;

      // Se o conteúdo não ultrapassa a altura da tela, mantém a barra sempre visível
      if (contentHeight <= viewportHeight + 24) {
        lastOffsetY.current = Math.max(0, offsetY);
        showTabBar();
        return;
      }

      // Perto do topo (ou overscroll superior no iOS), sempre exibe
      if (offsetY <= TOP_SAFE_ZONE) {
        lastOffsetY.current = Math.max(0, offsetY);
        directionalDelta.current = 0;
        lastDirection.current = null;
        showTabBar();
        return;
      }

      // Ignora bounce elástico no extremo inferior da lista
      const maxScrollY = Math.max(0, contentHeight - viewportHeight);
      if (offsetY >= maxScrollY + 4) {
        lastOffsetY.current = offsetY;
        return;
      }

      const dy = offsetY - lastOffsetY.current;
      lastOffsetY.current = offsetY;

      // Filtra micro-oscilações de toque
      if (Math.abs(dy) < 3) return;

      const currentDirection: 'up' | 'down' = dy > 0 ? 'down' : 'up';
      if (lastDirection.current !== currentDirection) {
        lastDirection.current = currentDirection;
        directionalDelta.current = 0;
      }

      directionalDelta.current += Math.abs(dy);

      if (
        currentDirection === 'down' &&
        offsetY > HIDE_TRIGGER_OFFSET &&
        directionalDelta.current >= DOWN_SCROLL_THRESHOLD
      ) {
        hideTabBar();
      } else if (
        currentDirection === 'up' &&
        directionalDelta.current >= UP_SCROLL_THRESHOLD
      ) {
        showTabBar();
      }
    },
    [hideTabBar, showTabBar]
  );

  const handleScrollBeginDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      lastOffsetY.current = Math.max(0, event?.nativeEvent?.contentOffset?.y ?? 0);
      directionalDelta.current = 0;
    },
    []
  );

  const handleScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = event?.nativeEvent?.contentOffset?.y ?? 0;
      if (offsetY <= TOP_SAFE_ZONE) {
        showTabBar();
      }
    },
    [showTabBar]
  );

  return useMemo(
    () => ({
      onScroll: handleScroll,
      onScrollBeginDrag: handleScrollBeginDrag,
      onScrollEndDrag: handleScrollEnd,
      onMomentumScrollEnd: handleScrollEnd,
      scrollEventThrottle: 16 as const,
      showTabBar,
      hideTabBar,
    }),
    [handleScroll, handleScrollBeginDrag, handleScrollEnd, hideTabBar, showTabBar]
  );
}
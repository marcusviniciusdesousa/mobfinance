import React from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Settings,
} from 'lucide-react-native';

interface MobillsHeaderProps {
  initials: string;
  monthLabel: string;
  hideBalances: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  hasSyncError: boolean;
  showBalanceToggle?: boolean;
  topPadding?: number;
  onPressAvatar: () => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToggleHideBalances: () => void;
  onPressSettingsIcon: () => void;
}

export function MobillsHeader({
  initials,
  monthLabel,
  hideBalances,
  isOnline,
  isSyncing,
  pendingCount,
  hasSyncError,
  showBalanceToggle = true,
  topPadding,
  onPressAvatar,
  onPrevMonth,
  onNextMonth,
  onToggleHideBalances,
  onPressSettingsIcon,
}: MobillsHeaderProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const monthTextWidth = Math.max(100, Math.min(132, width - 220));
  const resolvedTopPadding = topPadding ?? Math.max(insets.top, 24) + 12;
  const statusDotColor = hasSyncError
    ? '#FCA5A5'
    : !isOnline || pendingCount > 0 || isSyncing
      ? '#FDE68A'
      : null;

  return (
    <View
      className="flex-row items-center justify-between px-5 pb-4"
      style={{ paddingTop: resolvedTopPadding }}
    >
      {/* Avatar circular com iniciais -> abre Perfil */}
      <Pressable
        onPress={onPressAvatar}
        className="h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-white/20 active:opacity-80"
        accessibilityRole="button"
        accessibilityLabel="Abrir perfil"
      >
        <Text className="text-sm font-bold text-white">{initials}</Text>
      </Pressable>

      {/* Seletor de mês central */}
      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={onPrevMonth}
          hitSlop={10}
          className="h-9 w-9 items-center justify-center rounded-full bg-white/10 active:opacity-70"
          accessibilityRole="button"
          accessibilityLabel="Mês anterior"
        >
          <ChevronLeft size={18} color="#FFFFFF" />
        </Pressable>

        <Animated.Text
          key={monthLabel}
          entering={FadeIn.duration(180)}
          className="text-center text-base font-bold capitalize text-white"
          style={{ width: monthTextWidth }}
        >
          {monthLabel}
        </Animated.Text>

        <Pressable
          onPress={onNextMonth}
          hitSlop={10}
          className="h-9 w-9 items-center justify-center rounded-full bg-white/10 active:opacity-70"
          accessibilityRole="button"
          accessibilityLabel="Próximo mês"
        >
          <ChevronRight size={18} color="#FFFFFF" />
        </Pressable>
      </View>

      {/* Ações à direita: Engrenagem de Configurações + Olho de privacidade */}
      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={onPressSettingsIcon}
          hitSlop={8}
          className="relative h-11 w-11 items-center justify-center rounded-full bg-white/10 active:opacity-75"
          accessibilityRole="button"
          accessibilityLabel="Abrir configurações"
        >
          <Settings size={18} color="#FFFFFF" />

          {statusDotColor ? (
            <View
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full"
              style={{ backgroundColor: statusDotColor }}
            />
          ) : null}
        </Pressable>

        {showBalanceToggle ? (
          <Pressable
            onPress={onToggleHideBalances}
            hitSlop={8}
            className="h-9 w-9 items-center justify-center rounded-full bg-white/10 active:opacity-75"
            accessibilityLabel={hideBalances ? 'Exibir saldos' : 'Ocultar saldos'}
          >
            {hideBalances ? (
              <EyeOff size={18} color="#FFFFFF" />
            ) : (
              <Eye size={18} color="#FFFFFF" />
            )}
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
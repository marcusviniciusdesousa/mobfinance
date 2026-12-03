import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  RefreshCw,
} from 'lucide-react-native';

interface MobillsHeaderProps {
  initials: string;
  monthLabel: string;
  hideBalances: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  hasSyncError: boolean;
  onPressAvatar: () => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToggleHideBalances: () => void;
  onPressSyncIcon: () => void;
}

export function MobillsHeader({
  initials,
  monthLabel,
  hideBalances,
  isOnline,
  isSyncing,
  pendingCount,
  hasSyncError,
  onPressAvatar,
  onPrevMonth,
  onNextMonth,
  onToggleHideBalances,
  onPressSyncIcon,
}: MobillsHeaderProps) {
  return (
    <View className="flex-row items-center justify-between px-5 pb-4 pt-2">
      {/* Avatar circular com iniciais -> abre Perfil & Configurações */}
      <Pressable
        onPress={onPressAvatar}
        className="h-10 w-10 items-center justify-center rounded-full border border-white/30 bg-white/20 active:opacity-80"
        accessibilityLabel="Abrir perfil e configurações"
      >
        <Text className="text-sm font-bold text-white">{initials}</Text>
      </Pressable>

      {/* Seletor de mês central */}
      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={onPrevMonth}
          hitSlop={10}
          className="h-8 w-8 items-center justify-center rounded-full bg-white/10 active:opacity-70"
        >
          <ChevronLeft size={18} color="#FFFFFF" />
        </Pressable>

        <Animated.Text
          key={monthLabel}
          entering={FadeIn.duration(180)}
          className="min-w-[132px] text-center text-base font-bold capitalize text-white"
        >
          {monthLabel}
        </Animated.Text>

        <Pressable
          onPress={onNextMonth}
          hitSlop={10}
          className="h-8 w-8 items-center justify-center rounded-full bg-white/10 active:opacity-70"
        >
          <ChevronRight size={18} color="#FFFFFF" />
        </Pressable>
      </View>

      {/* Ações à direita: Olho de privacidade + Indicador discreto de sincronização */}
      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={onPressSyncIcon}
          hitSlop={8}
          className="relative h-9 w-9 items-center justify-center rounded-full bg-white/10 active:opacity-75"
          accessibilityLabel="Status de sincronização"
        >
          {isSyncing ? (
            <RefreshCw size={17} color="#FFFFFF" />
          ) : !isOnline ? (
            <CloudOff size={17} color="#FDE68A" />
          ) : (
            <Cloud size={17} color={hasSyncError ? '#FCA5A5' : '#FFFFFF'} />
          )}

          {pendingCount > 0 ? (
            <View className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-300" />
          ) : null}
        </Pressable>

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
      </View>
    </View>
  );
}

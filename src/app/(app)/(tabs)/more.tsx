import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  BarChart3,
  CalendarDays,
  ChevronRight,
  CreditCard,
  DatabaseBackup,
  FileSpreadsheet,
  Info,
  LayoutGrid,
  Landmark,
  Scale,
  Settings,
  Shapes,
  Target,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme/ThemeProvider';

type MoreTab = 'manage' | 'general' | 'about';

export default function MoreScreen() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const [activeTab, setActiveTab] = useState<MoreTab>('manage');
  const [tabsWidth, setTabsWidth] = useState(0);
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  const manageItems = [
    {
      label: 'Contas',
      description: 'Gerencie seus bancos e carteiras',
      Icon: Landmark,
      onPress: () => router.push('/(app)/accounts'),
    },
    {
      label: 'Cartão de crédito',
      description: 'Consulte seus cartões e faturas',
      Icon: CreditCard,
      onPress: () => router.push('/(app)/cards'),
    },
    {
      label: 'Objetivos',
      description: 'Acompanhe suas metas financeiras',
      Icon: Target,
      onPress: () => router.push('/(app)/goals'),
    },
    {
      label: 'Cards da tela inicial',
      description: 'Organize os cards da tela Principal',
      Icon: LayoutGrid,
      onPress: () => router.push('/(app)/home-cards'),
    },
    {
      label: 'Categorias',
      description: 'Organize receitas e despesas',
      Icon: Shapes,
      onPress: () => router.push('/(app)/categories'),
    },
    {
      label: 'Importar dados',
      description: 'Importe seu histórico CSV do Mobills',
      Icon: FileSpreadsheet,
      onPress: () => router.push('/(app)/settings?action=import-csv'),
    },
    {
      label: 'Exportar backup',
      description: 'Gere uma cópia completa dos seus dados',
      Icon: DatabaseBackup,
      onPress: () => router.push('/(app)/settings?action=export-backup'),
    },
  ];

  const generalItems = [
    {
      label: 'Gráficos',
      description: 'Visualize seus hábitos financeiros',
      Icon: BarChart3,
      onPress: () => router.push('/(app)/charts'),
    },
    {
      label: 'Balanço mensal',
      description: 'Compare receitas e despesas',
      Icon: Scale,
      onPress: () => router.push('/(app)/monthly-balance'),
    },
    {
      label: 'Calendário',
      description: 'Veja seus compromissos financeiros',
      Icon: CalendarDays,
      onPress: () => router.push('/(app)/calendar'),
    },
  ];

  const tabs: { id: MoreTab; label: string }[] = [
    { id: 'manage', label: 'GERENCIAR' },
    { id: 'general', label: 'GERAL' },
    { id: 'about', label: 'SOBRE' },
  ];
  const activeTabIndex = Math.max(0, tabs.findIndex((tab) => tab.id === activeTab));
  const indicatorWidth = tabsWidth > 8 ? (tabsWidth - 8) / tabs.length : 0;
  const tabPosition = useDerivedValue(
    () => withSpring(activeTabIndex, { damping: 18, stiffness: 200 }),
    [activeTabIndex]
  );
  const animatedIndicatorStyle = useAnimatedStyle(() => ({
    width: indicatorWidth,
    transform: [{ translateX: tabPosition.value * indicatorWidth }],
  }));

  const items = activeTab === 'manage' ? manageItems : generalItems;

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark" edges={['top']}>
      <View className="bg-primary px-5 pb-4 pt-3">
        <View className="mb-4 flex-row items-center justify-between">
          <View>
            <Text className="text-2xl font-extrabold text-white">Mais</Text>
            <Text className="mt-1 text-sm text-white/75">Acesse outras áreas do aplicativo</Text>
          </View>
          <Pressable
            onPress={() => router.push('/(app)/settings')}
            accessibilityRole="button"
            accessibilityLabel="Configurações"
            className="h-10 w-10 items-center justify-center rounded-full bg-white/15 active:opacity-70"
          >
            <Settings size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        <View
          onLayout={(event) => setTabsWidth(event.nativeEvent.layout.width)}
          className="relative flex-row rounded-xl bg-black/10 p-1"
        >
          {indicatorWidth > 0 ? (
            <Animated.View
              className="absolute bottom-1 left-1 top-1 rounded-lg bg-white"
              style={animatedIndicatorStyle}
            />
          ) : null}
          {tabs.map(({ id, label }) => {
            const isSelected = activeTab === id;
            return (
              <Pressable
                key={id}
                onPress={() => setActiveTab(id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSelected }}
                className="z-10 flex-1 items-center rounded-lg px-2 py-2.5"
              >
                <Text
                  className={`text-[11px] font-extrabold tracking-wide ${
                    isSelected ? 'text-primary' : 'text-white/80'
                  }`}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 20, paddingBottom: 112 }}
        showsVerticalScrollIndicator={false}
      >
        {activeTab === 'about' ? (
          <Animated.View
            key="about-card"
            entering={FadeInDown.duration(220)}
            className="items-center rounded-3xl bg-card-light px-6 py-8 dark:bg-card-dark"
          >
            <View className="mb-4 h-16 w-16 items-center justify-center rounded-2xl bg-primary/10">
              <Info size={30} color={colors.primary} />
            </View>
            <Text className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
              MobFinance
            </Text>
            <Text className="mt-1 text-xs font-bold text-primary dark:text-primary-light">
              Versão {appVersion}
            </Text>
            <Text className="mt-2 text-center text-sm leading-5 text-slate-500 dark:text-slate-400">
              Seu espaço para organizar contas, acompanhar despesas e planejar suas finanças.
            </Text>
          </Animated.View>
        ) : (
          <View className="overflow-hidden rounded-3xl bg-card-light dark:bg-card-dark">
            {items.map(({ label, description, Icon, onPress }, index) => (
              <Animated.View
                key={`${activeTab}-${label}`}
                entering={FadeInDown.duration(180).delay(Math.min(index * 40, 240))}
              >
                <Pressable
                  onPress={onPress}
                  className={`flex-row items-center px-4 py-4 active:bg-primary/5 ${
                    index < items.length - 1
                      ? 'border-b border-slate-100 dark:border-slate-700'
                      : ''
                  }`}
                >
                  <View className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                    <Icon size={19} color={colors.primary} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {label}
                    </Text>
                    <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {description}
                    </Text>
                  </View>
                  <ChevronRight size={17} color={colors.textMuted} />
                </Pressable>
              </Animated.View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

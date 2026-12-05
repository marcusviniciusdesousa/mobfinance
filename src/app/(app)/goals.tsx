import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeInDown,
  LinearTransition,
  SlideInDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BankBadge } from '@/components/accounts/BankBadge';
import {
  CalculatorAmountField,
  CalculatorScrollView,
} from '@/components/common/CustomCalculatorKeyboard';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  DollarSign,
  Pencil,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  adjustGoalAmountWithAccountOffline,
  adjustGoalAmountOffline,
  createGoalOffline,
  deleteGoalOffline,
  getAccountsByUser,
  getGoalsByUser,
  updateGoalOffline,
} from '@/database/sqlite';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { Account, Goal } from '@/types/database';
import { getCategoryIcon } from '@/constants/categoryIcons';
import {
  numberToCurrencyMaskBRL,
  parseCurrencyMaskBRL,
} from '@/utils/currencyMask';

const ACTIVE_TAB_SHADOW = {
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.08,
  shadowRadius: 3,
  elevation: 2,
};

type GoalFilter = 'active' | 'completed';
type GoalSheetState = { kind: 'create' } | { kind: 'detail'; goalId: string };
type GoalPreset = {
  name: string;
  icon: string;
  color: string;
};

const GOAL_PRESETS: GoalPreset[] = [
  { name: 'Objetivo personalizado', icon: 'DollarSign', color: '#5E35B1' },
  { name: 'Fundo de emergência', icon: 'PiggyBank', color: '#008F65' },
  { name: 'Carro novo', icon: 'Car', color: '#1565C0' },
  { name: 'Casa nova', icon: 'Home', color: '#7E57C2' },
  { name: 'Reforma', icon: 'Wrench', color: '#D84315' },
  { name: 'Viagem de férias', icon: 'Plane', color: '#00897B' },
  { name: 'Despesas médicas', icon: 'HeartPulse', color: '#C62828' },
  { name: 'Pagar uma dívida', icon: 'CreditCard', color: '#6D4C41' },
];

const GOAL_COLORS = [
  '#5E35B1',
  '#008F65',
  '#1565C0',
  '#D84315',
  '#00897B',
  '#C62828',
  '#6D4C41',
  '#AD1457',
];

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function getProgress(goal: Goal): number {
  if (goal.target_amount <= 0) return 0;
  return Math.min(100, Math.max(0, (goal.current_amount / goal.target_amount) * 100));
}

function getDeadlineStatus(goal: Goal): { label: string; expired: boolean } | null {
  if (goal.is_completed) return { label: 'Concluído', expired: false };
  if (!goal.deadline) return null;
  const today = new Date();
  const todayValue = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  if (goal.deadline < todayValue) return { label: 'Expirado', expired: true };
  const [year, month, day] = goal.deadline.split('-');
  return { label: `${day}/${month}/${year}`, expired: false };
}

export default function GoalsScreen() {
  const { user } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const {
    goalId: goalIdParam,
    initialAction: initialActionParam,
  } = useLocalSearchParams<{
    goalId?: string | string[];
    initialAction?: string | string[];
  }>();
  const requestedGoalId = Array.isArray(goalIdParam) ? goalIdParam[0] : goalIdParam;
  const requestedInitialAction = Array.isArray(initialActionParam)
    ? initialActionParam[0]
    : initialActionParam;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [filter, setFilter] = useState<GoalFilter>('active');
  const [sheet, setSheet] = useState<GoalSheetState | null>(() =>
    requestedGoalId ? { kind: 'detail', goalId: requestedGoalId } : null
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadGoals = useCallback(() => {
    if (!userId) {
      setGoals([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      setGoals(getGoalsByUser(userId));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Não foi possível carregar os objetivos.');
      setGoals([]);
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      loadGoals();
    }, [loadGoals])
  );

  React.useEffect(() => {
    if (!sheet) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSheet(null);
      return true;
    });
    return () => subscription.remove();
  }, [sheet]);

  const visibleGoals = goals.filter((goal) =>
    filter === 'completed' ? goal.is_completed : !goal.is_completed
  );
  const selectedGoal =
    sheet?.kind === 'detail' ? goals.find((goal) => goal.id === sheet.goalId) : undefined;

  const handleSaved = (goal: Goal) => {
    loadGoals();
    if (goal.is_completed) setFilter('completed');
    if (sheet?.kind === 'create') setSheet(null);
  };

  const handleDeleted = () => {
    setSheet(null);
    loadGoals();
  };

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark" edges={[]}>
      <View
        className="bg-primary px-5 pb-4"
        style={{ paddingTop: Math.max(insets.top, 20) + 10 }}
      >
        <View className="flex-row items-center justify-between">
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Voltar"
            className="h-10 w-10 items-center justify-center rounded-full bg-white/15"
          >
            <ArrowLeft size={21} color="#FFFFFF" />
          </Pressable>
          <Text className="text-xl font-extrabold text-white">Objetivos</Text>
          <Pressable
            onPress={() => setSheet({ kind: 'create' })}
            accessibilityRole="button"
            accessibilityLabel="Criar objetivo"
            className="h-10 w-10 items-center justify-center rounded-full bg-white/15"
          >
            <Plus size={23} color="#FFFFFF" />
          </Pressable>
        </View>
        <View className="mt-4 flex-row rounded-xl bg-black/10 p-1">
          {([
            { id: 'active', label: 'EM ANDAMENTO' },
            { id: 'completed', label: 'CONCLUÍDOS' },
          ] as const).map(({ id, label }) => {
            const selected = filter === id;
            return (
              <Pressable
                key={id}
                onPress={() => setFilter(id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                className={`flex-1 items-center rounded-lg px-2 py-2.5 ${selected ? 'bg-white' : ''}`}
              >
                <Text className={`text-[11px] font-extrabold tracking-wide ${selected ? 'text-primary' : 'text-white/80'}`}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 18, paddingBottom: 32, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
      >
        {isLoading ? (
          <View className="flex-1 items-center justify-center">
            <Text className="text-sm text-slate-500 dark:text-slate-400">Carregando objetivos...</Text>
          </View>
        ) : loadError ? (
          <View className="flex-1 items-center justify-center rounded-3xl bg-card-light p-6 dark:bg-card-dark">
            <Text className="text-center text-sm text-red-600">{loadError}</Text>
            <Pressable onPress={loadGoals} className="mt-4 rounded-xl bg-primary px-5 py-3">
              <Text className="text-sm font-bold text-white">Tentar novamente</Text>
            </Pressable>
          </View>
        ) : visibleGoals.length ? (
          <View className="gap-3">
            {visibleGoals.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                onPress={() => setSheet({ kind: 'detail', goalId: goal.id })}
                mutedColor={colors.textMuted}
              />
            ))}
          </View>
        ) : (
          <View className="flex-1 items-center justify-center rounded-3xl bg-card-light px-7 py-10 dark:bg-card-dark">
            <View className="mb-4 h-16 w-16 items-center justify-center rounded-full bg-primary/10">
              {filter === 'completed' ? (
                <Check size={30} color={colors.primary} />
              ) : (
                <Target size={30} color={colors.primary} />
              )}
            </View>
            <Text className="text-center text-lg font-extrabold text-slate-900 dark:text-slate-100">
              {filter === 'completed' ? 'Nenhum objetivo concluído' : 'Dê um propósito ao seu dinheiro'}
            </Text>
            <Text className="mt-2 text-center text-sm leading-5 text-slate-500 dark:text-slate-400">
              {filter === 'completed'
                ? 'Quando alcançar uma meta, ela aparecerá nesta lista.'
                : 'Crie um objetivo e acompanhe cada passo até alcançá-lo.'}
            </Text>
            {filter === 'active' && (
              <Pressable
                onPress={() => setSheet({ kind: 'create' })}
                className="mt-5 rounded-xl bg-primary px-5 py-3"
              >
                <Text className="text-sm font-extrabold text-white">CRIAR OBJETIVO</Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>

      {sheet && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50 }]}>
          <Pressable
            onPress={() => setSheet(null)}
            accessibilityRole="button"
            accessibilityLabel="Fechar painel"
            className="absolute inset-0 bg-black/60"
          />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            className="flex-1 justify-end"
          >
            <Animated.View
              entering={SlideInDown.duration(240)}
              style={{ height: '88%', maxHeight: '90%', flexShrink: 1 }}
              className="overflow-hidden rounded-t-[28px] bg-card-light dark:bg-card-dark"
            >
              <SafeAreaView className="flex-1" edges={['bottom']}>
                {sheet.kind === 'create' ? (
                  <GoalFormContent
                    mode="create"
                    userId={userId ?? ''}
                    colors={colors}
                    onClose={() => setSheet(null)}
                    onSaved={handleSaved}
                  />
                ) : selectedGoal ? (
                  <GoalDetailContent
                    goal={selectedGoal}
                    userId={userId ?? ''}
                    colors={colors}
                    initialMode={requestedInitialAction === 'deposit' ? 'adjust' : 'detail'}
                    onClose={() => setSheet(null)}
                    onSaved={handleSaved}
                    onDeleted={handleDeleted}
                  />
                ) : null}
              </SafeAreaView>
            </Animated.View>
          </KeyboardAvoidingView>
        </View>
      )}
    </SafeAreaView>
  );
}

function GoalCard({
  goal,
  onPress,
  mutedColor,
}: {
  goal: Goal;
  onPress: () => void;
  mutedColor: string;
}) {
  const Icon = getCategoryIcon(goal.icon);
  const progress = getProgress(goal);
  const deadlineStatus = getDeadlineStatus(goal);
  const animatedProgress = useSharedValue(0);
  const progressStyle = useAnimatedStyle(() => ({
    width: `${animatedProgress.value}%`,
  }));

  useEffect(() => {
    animatedProgress.value = withTiming(progress, { duration: 450 });
  }, [animatedProgress, progress]);
  const isExpired = deadlineStatus?.expired ?? false;

  return (
    <Animated.View entering={FadeInDown.duration(180)} layout={LinearTransition.springify()}>
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className="rounded-3xl bg-card-light p-4 active:opacity-80 dark:bg-card-dark"
    >
      <View className="flex-row items-center">
        <View
          style={{ backgroundColor: `${goal.color}20` }}
          className="mr-3 h-12 w-12 items-center justify-center rounded-full"
        >
          {React.createElement(Icon, { size: 22, color: goal.color })}
        </View>
        <View className="flex-1">
          <Text numberOfLines={1} className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            {goal.name}
          </Text>
          <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {formatCurrency(goal.current_amount)} guardados
          </Text>
        </View>
        <View className="items-end">
          <Text className="text-sm font-extrabold" style={{ color: goal.color }}>
            {Math.round(progress)}%
          </Text>
          {deadlineStatus && (
            <Text
              className={`mt-1 text-[10px] font-bold ${isExpired ? 'text-red-500' : 'text-slate-500 dark:text-slate-400'}`}
            >
              {deadlineStatus.label}
            </Text>
          )}
        </View>
        <ChevronRight size={17} color={mutedColor} style={{ marginLeft: 6 }} />
      </View>

      <View className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
        <Animated.View
          style={[{ backgroundColor: goal.color }, progressStyle]}
          className="h-full rounded-full"
        />
      </View>
      <View className="mt-2 flex-row justify-between">
        <Text className="text-xs text-slate-500 dark:text-slate-400">
          {formatCurrency(goal.current_amount)} de {formatCurrency(goal.target_amount)}
        </Text>
        {goal.is_completed && <Text className="text-xs font-bold text-emerald-600">Concluído</Text>}
      </View>
    </Pressable>
    </Animated.View>
  );
}

function GoalFormContent({
  mode,
  userId,
  colors,
  goal,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit';
  userId: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
  goal?: Goal;
  onClose: () => void;
  onSaved: (goal: Goal) => void;
}) {
  const [name, setName] = useState(goal?.name ?? '');
  const [icon, setIcon] = useState(goal?.icon ?? GOAL_PRESETS[0].icon);
  const [color, setColor] = useState(goal?.color ?? GOAL_PRESETS[0].color);
  const [targetAmount, setTargetAmount] = useState(
    numberToCurrencyMaskBRL(goal?.target_amount ?? 0)
  );
  const [initialAmount, setInitialAmount] = useState(
    numberToCurrencyMaskBRL(goal?.current_amount ?? 0)
  );
  const [deadline, setDeadline] = useState(goal?.deadline ?? '');
  const [isSaving, setIsSaving] = useState(false);

  const submit = () => {
    if (isSaving) return;
    try {
      if (!userId) throw new Error('Não foi possível identificar o usuário.');
      setIsSaving(true);
      const target = parseCurrencyMaskBRL(targetAmount);
      const savedGoal =
        mode === 'edit' && goal
          ? updateGoalOffline(goal.id, userId, {
              name,
              targetAmount: target,
              deadline: deadline.trim() || null,
              icon,
              color,
            })
          : createGoalOffline({
              userId,
              name,
              targetAmount: target,
              currentAmount: parseCurrencyMaskBRL(initialAmount),
              deadline: deadline.trim() || null,
              icon,
              color,
            });
      onSaved(savedGoal);
    } catch (error) {
      Alert.alert('Não foi possível salvar', error instanceof Error ? error.message : 'Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <View className="flex-row items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-700">
        <View>
          <Text className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
            {mode === 'create' ? 'Novo objetivo' : 'Editar objetivo'}
          </Text>
          <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {mode === 'create' ? 'Escolha uma sugestão ou personalize' : 'Atualize os dados da sua meta'}
          </Text>
        </View>
        <Pressable onPress={onClose} className="h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-700">
          <X size={19} color={colors.textMuted} />
        </Pressable>
      </View>
      <CalculatorScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingBottom: 28 }}
        showsVerticalScrollIndicator={false}
      >
        {mode === 'create' && (
          <>
            <Text className="mb-3 text-xs font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Sugestões
            </Text>
            <View className="mb-5 flex-row flex-wrap gap-2">
              {GOAL_PRESETS.map((preset) => {
                const PresetIcon = getCategoryIcon(preset.icon);
                const selected = icon === preset.icon && name === preset.name;
                return (
                  <Pressable
                    key={preset.name}
                    onPress={() => {
                      setName(preset.name);
                      setIcon(preset.icon);
                      setColor(preset.color);
                    }}
                    className={`flex-row items-center rounded-full border px-3 py-2 ${selected ? 'border-primary bg-primary/10' : 'border-slate-200 dark:border-slate-600'}`}
                  >
                      {React.createElement(PresetIcon, {
                        size: 15,
                        color: selected ? colors.primary : colors.textMuted,
                      })}
                    <Text className={`ml-1.5 text-xs font-semibold ${selected ? 'text-primary' : 'text-slate-600 dark:text-slate-300'}`}>
                      {preset.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        <FormLabel>Nome do objetivo</FormLabel>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Ex.: Viagem de férias"
          placeholderTextColor={colors.textMuted}
          maxLength={70}
          className="mb-4 rounded-2xl bg-slate-50 px-4 py-3.5 text-base text-slate-900 dark:bg-slate-800 dark:text-slate-100"
        />

        <CalculatorAmountField
          label="Valor do objetivo"
          value={parseCurrencyMaskBRL(targetAmount)}
          onChangeValue={(value) => setTargetAmount(numberToCurrencyMaskBRL(value))}
          className="mb-4 rounded-2xl bg-slate-50 px-4 py-3.5 dark:bg-slate-800"
          valueClassName="text-lg font-bold text-slate-900 dark:text-slate-100"
        />

        {mode === 'create' && (
          <>
            <CalculatorAmountField
              label="Valor inicial guardado"
              value={parseCurrencyMaskBRL(initialAmount)}
              onChangeValue={(value) => setInitialAmount(numberToCurrencyMaskBRL(value))}
              className="mb-4 rounded-2xl bg-slate-50 px-4 py-3.5 dark:bg-slate-800"
              valueClassName="text-lg font-bold text-slate-900 dark:text-slate-100"
            />
          </>
        )}

        <FormLabel>Prazo opcional</FormLabel>
        <View className="mb-4 flex-row items-center rounded-2xl bg-slate-50 px-4 dark:bg-slate-800">
          <CalendarDays size={18} color={colors.textMuted} />
          <TextInput
            value={deadline}
            onChangeText={(value) => setDeadline(value.replace(/[^\d-]/g, '').slice(0, 10))}
            placeholder="AAAA-MM-DD"
            placeholderTextColor={colors.textMuted}
            maxLength={10}
            className="flex-1 px-3 py-3.5 text-base text-slate-900 dark:text-slate-100"
          />
          {deadline.length > 0 && (
            <Pressable onPress={() => setDeadline('')} accessibilityLabel="Limpar prazo">
              <X size={17} color={colors.textMuted} />
            </Pressable>
          )}
        </View>

        <FormLabel>Cor do objetivo</FormLabel>
        <View className="mb-6 flex-row flex-wrap gap-3">
          {GOAL_COLORS.map((itemColor) => (
            <Pressable
              key={itemColor}
              onPress={() => setColor(itemColor)}
              accessibilityRole="button"
              accessibilityLabel={`Selecionar cor ${itemColor}`}
              accessibilityState={{ selected: color === itemColor }}
              style={{ backgroundColor: itemColor }}
              className={`h-9 w-9 items-center justify-center rounded-full ${color === itemColor ? 'border-[3px] border-slate-300 dark:border-white' : ''}`}
            >
              {color === itemColor && <Check size={16} color="#FFFFFF" />}
            </Pressable>
          ))}
        </View>

        <Pressable
          onPress={submit}
          disabled={isSaving}
          style={{ backgroundColor: colors.primary }}
          className="items-center rounded-2xl py-4 active:opacity-80"
        >
          <Text className="text-sm font-extrabold tracking-wide text-white">
            {isSaving ? 'SALVANDO...' : mode === 'create' ? 'CRIAR OBJETIVO' : 'SALVAR ALTERAÇÕES'}
          </Text>
        </Pressable>
      </CalculatorScrollView>
    </>
  );
}

function GoalDetailContent({
  goal,
  userId,
  colors,
  initialMode = 'detail',
  onClose,
  onSaved,
  onDeleted,
}: {
  goal: Goal;
  userId: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
  initialMode?: 'detail' | 'edit' | 'adjust';
  onClose: () => void;
  onSaved: (goal: Goal) => void;
  onDeleted: () => void;
}) {
  const [mode, setMode] = useState<'detail' | 'edit' | 'adjust'>(initialMode);
  useEffect(() => {
    setMode(initialMode);
  }, [goal.id, initialMode]);
  const [adjustmentType, setAdjustmentType] = useState<'deposit' | 'withdraw'>('deposit');
  const [movementMode, setMovementMode] = useState<'adjust_only' | 'account'>('adjust_only');
  const accountsResult = useMemo(() => {
    try {
      return {
        accounts: getAccountsByUser(userId).filter((account) => !account.is_archived),
        error: null,
      };
    } catch (error) {
      return {
        accounts: [] as Account[],
        error: error instanceof Error ? error.message : 'Não foi possível carregar as contas.',
      };
    }
  }, [userId]);
  const accounts = accountsResult.accounts;
  const accountsError = accountsResult.error;
  const [accountId, setAccountId] = useState('');
  const [adjustmentAmount, setAdjustmentAmount] = useState(numberToCurrencyMaskBRL(0));
  const [isSaving, setIsSaving] = useState(false);
  const Icon = getCategoryIcon(goal.icon);
  const progress = getProgress(goal);
  const deadlineStatus = getDeadlineStatus(goal);
  const animatedProgress = useSharedValue(0);
  const progressStyle = useAnimatedStyle(() => ({
    width: `${animatedProgress.value}%`,
  }));

  useEffect(() => {
    animatedProgress.value = withTiming(progress, { duration: 450 });
  }, [animatedProgress, progress]);

  const selectedAccountId = accounts.some((account) => account.id === accountId)
    ? accountId
    : accounts[0]?.id ?? '';

  const saveAdjustment = () => {
    const amount = parseCurrencyMaskBRL(adjustmentAmount);
    if (amount <= 0) {
      Alert.alert('Valor inválido', 'Informe um valor maior que zero.');
      return;
    }
    if (movementMode === 'account' && accountsError) {
      Alert.alert('Contas indisponíveis', accountsError);
      return;
    }
    if (movementMode === 'account' && !accounts.some((account) => account.id === selectedAccountId)) {
      Alert.alert('Conta obrigatória', 'Selecione uma conta para movimentar o valor.');
      return;
    }
    try {
      setIsSaving(true);
      const deltaAmount = adjustmentType === 'deposit' ? amount : -amount;
      const adjusted =
        movementMode === 'account'
          ? adjustGoalAmountWithAccountOffline(goal.id, userId, deltaAmount, selectedAccountId)
          : adjustGoalAmountOffline(goal.id, userId, deltaAmount);
      setAdjustmentAmount(numberToCurrencyMaskBRL(0));
      setMode('detail');
      onSaved(adjusted);
    } catch (error) {
      Alert.alert('Não foi possível atualizar', error instanceof Error ? error.message : 'Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  const confirmDelete = () => {
    Alert.alert('Excluir objetivo', `Deseja excluir “${goal.name}”?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: () => {
          try {
            deleteGoalOffline(goal.id, userId);
            onDeleted();
          } catch (error) {
            Alert.alert('Não foi possível excluir', error instanceof Error ? error.message : 'Tente novamente.');
          }
        },
      },
    ]);
  };

  if (mode === 'edit') {
    return (
      <GoalFormContent
        mode="edit"
        userId={userId}
        colors={colors}
        goal={goal}
        onClose={() => setMode('detail')}
        onSaved={(savedGoal) => {
          setMode('detail');
          onSaved(savedGoal);
        }}
      />
    );
  }

  return (
    <>
      <View className="flex-row items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-700">
        <View className="flex-1 flex-row items-center">
          <View style={{ backgroundColor: `${goal.color}20` }} className="mr-3 h-10 w-10 items-center justify-center rounded-full">
            {React.createElement(Icon, { size: 20, color: goal.color })}
          </View>
          <View className="flex-1">
            <Text numberOfLines={1} className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              {mode === 'adjust' ? 'Movimentar objetivo' : goal.name}
            </Text>
            {mode === 'detail' && (
              <Text className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Detalhes do objetivo</Text>
            )}
          </View>
        </View>
        <Pressable onPress={onClose} className="h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-700">
          <X size={19} color={colors.textMuted} />
        </Pressable>
      </View>

      <CalculatorScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
      >
        {mode === 'adjust' ? (
          <>
            <Text className="text-center text-sm text-slate-500 dark:text-slate-400">
              Saldo guardado: {formatCurrency(goal.current_amount)}
            </Text>
            <Text className="mb-2 mt-5 text-sm font-bold text-slate-900 dark:text-slate-100">
              Como deseja movimentar?
            </Text>
            <View className="flex-row rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {([
                { id: 'adjust_only', label: 'Apenas ajustar saldo' },
                { id: 'account', label: 'Vincular a uma conta' },
              ] as const).map(({ id, label }) => {
                const selected = movementMode === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => setMovementMode(id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    className={`flex-1 items-center justify-center rounded-lg px-2 py-3 ${selected ? 'bg-white dark:bg-slate-700' : ''}`}
                    style={selected ? ACTIVE_TAB_SHADOW : undefined}
                  >
                    <Text className={`text-center text-xs font-bold ${selected ? 'text-primary' : 'text-slate-500 dark:text-slate-400'}`}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {movementMode === 'account' ? (
              <View className="mt-4">
                <Text className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                  {adjustmentType === 'deposit' ? 'Conta de origem' : 'Conta de destino'}
                </Text>
                {accountsError ? (
                  <Text className="text-xs text-expense">{accountsError}</Text>
                ) : accounts.length === 0 ? (
                  <Text className="text-xs text-slate-500 dark:text-slate-400">
                    Nenhuma conta ativa disponível.
                  </Text>
                ) : (
                  <View className="gap-2">
                    {accounts.map((account) => {
                      const selected = account.id === selectedAccountId;
                      return (
                        <Pressable
                          key={account.id}
                          onPress={() => setAccountId(account.id)}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          className="min-h-14 flex-row items-center rounded-2xl border px-3"
                          style={{
                            borderColor: selected ? colors.primary : colors.border,
                            backgroundColor: selected ? `${colors.primary}10` : colors.card,
                          }}
                        >
                          <BankBadge
                            bankPreset={account.bank_preset}
                            fallbackColor={account.color}
                            size="sm"
                            shape="circle"
                          />
                          <Text className="ml-3 flex-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {account.name}
                          </Text>
                          <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                            {formatCurrency(account.current_balance)}
                          </Text>
                          {selected ? <Check size={17} color={colors.primary} style={{ marginLeft: 8 }} /> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            ) : null}
            <View className="mt-5 flex-row rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {([
                { id: 'deposit', label: 'Guardar dinheiro (+)' },
                { id: 'withdraw', label: 'Resgatar (-)' },
              ] as const).map(({ id, label }) => {
                const selected = adjustmentType === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => setAdjustmentType(id)}
                    className={`flex-1 items-center rounded-lg px-2 py-3 ${selected ? 'bg-white dark:bg-slate-700' : ''}`}
                    style={selected ? ACTIVE_TAB_SHADOW : undefined}
                  >
                    <Text className={`text-xs font-bold ${selected ? 'text-primary' : 'text-slate-500 dark:text-slate-400'}`}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <CalculatorAmountField
              label="Valor da movimentação"
              value={parseCurrencyMaskBRL(adjustmentAmount)}
              onChangeValue={(value) => setAdjustmentAmount(numberToCurrencyMaskBRL(value))}
              className="mt-5 rounded-2xl bg-slate-50 px-4 py-5 dark:bg-slate-800"
              labelClassName="text-center text-xs font-semibold text-slate-500 dark:text-slate-400"
              valueContainerClassName="mt-1 min-h-10 flex-row items-center justify-center"
              valueClassName="text-center text-3xl font-extrabold text-slate-900 dark:text-slate-100"
            />
            <Pressable
              onPress={saveAdjustment}
              disabled={isSaving}
              style={{ backgroundColor: adjustmentType === 'deposit' ? colors.income : colors.expense }}
              className="mt-5 items-center rounded-2xl py-4 active:opacity-80"
            >
              <Text className="text-sm font-extrabold text-white">
                {isSaving ? 'SALVANDO...' : adjustmentType === 'deposit' ? 'GUARDAR DINHEIRO' : 'RESGATAR'}
              </Text>
            </Pressable>
            <Pressable onPress={() => setMode('detail')} className="mt-3 items-center py-3">
              <Text className="text-sm font-bold text-slate-500 dark:text-slate-400">Voltar aos detalhes</Text>
            </Pressable>
          </>
        ) : (
          <>
            <View className="items-center rounded-3xl bg-slate-50 px-5 py-6 dark:bg-slate-800">
              <Text className="text-sm font-semibold text-slate-500 dark:text-slate-400">Valor guardado</Text>
              <Text className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-slate-100">
                {formatCurrency(goal.current_amount)}
              </Text>
              <Text className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                de {formatCurrency(goal.target_amount)}
              </Text>
              <View className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <Animated.View
                  style={[{ backgroundColor: goal.color }, progressStyle]}
                  className="h-full rounded-full"
                />
              </View>
              <Text className="mt-2 text-xs font-bold" style={{ color: goal.color }}>
                {Math.round(progress)}% concluído
              </Text>
              {deadlineStatus && (
                <Text className={`mt-2 text-xs font-semibold ${deadlineStatus.expired ? 'text-red-500' : 'text-slate-500 dark:text-slate-400'}`}>
                  {deadlineStatus.label === 'Concluído' || deadlineStatus.label === 'Expirado'
                    ? deadlineStatus.label
                    : `Prazo: ${deadlineStatus.label}`}
                </Text>
              )}
            </View>

            <View className="mt-5 flex-row gap-3">
              <Pressable
                onPress={() => {
                  setAdjustmentType('deposit');
                  setMode('adjust');
                }}
                style={{ backgroundColor: colors.income }}
                className="flex-1 flex-row items-center justify-center rounded-2xl py-4"
              >
                <Plus size={17} color="#FFFFFF" />
                <Text className="ml-2 text-xs font-extrabold text-white">GUARDAR</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setAdjustmentType('withdraw');
                  setMode('adjust');
                }}
                style={{ backgroundColor: colors.primary }}
                className="flex-1 flex-row items-center justify-center rounded-2xl py-4"
              >
                <DollarSign size={17} color="#FFFFFF" />
                <Text className="ml-2 text-xs font-extrabold text-white">RESGATAR</Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => setMode('edit')}
              className="mt-5 flex-row items-center rounded-2xl border border-slate-200 px-4 py-4 dark:border-slate-700"
            >
              <Pencil size={18} color={colors.primary} />
              <Text className="ml-3 flex-1 text-sm font-bold text-slate-800 dark:text-slate-100">
                Editar objetivo
              </Text>
              <ChevronRight size={17} color={colors.textMuted} />
            </Pressable>
            <Pressable
              onPress={confirmDelete}
              className="mt-3 flex-row items-center rounded-2xl border border-red-100 px-4 py-4 dark:border-red-900"
            >
              <Trash2 size={18} color="#DC2626" />
              <Text className="ml-3 text-sm font-bold text-red-600">Excluir objetivo</Text>
            </Pressable>
          </>
        )}
      </CalculatorScrollView>
    </>
  );
}

function FormLabel({ children }: { children: React.ReactNode }) {
  return (
    <Text className="mb-2 text-xs font-bold text-slate-600 dark:text-slate-300">
      {children}
    </Text>
  );
}

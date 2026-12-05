import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Archive,
  Briefcase,
  Car,
  Coffee,
  CreditCard,
  Dumbbell,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Plane,
  Palette,
  Pencil,
  Plus,
  PiggyBank,
  ShoppingBag,
  Smartphone,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Wrench,
  Wifi,
  Zap,
  DollarSign,
  type LucideIcon,
} from 'lucide-react-native';
import {
  createCategoryOffline,
  getAllCategoriesByUser,
  toggleArchiveCategoryOffline,
  updateCategoryOffline,
} from '@/database/sqlite';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { Category, CategoryType } from '@/types/database';

const ACTIVE_TAB_SHADOW = {
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.08,
  shadowRadius: 3,
  elevation: 2,
};

const CATEGORY_COLORS = [
  '#E53935',
  '#F4511E',
  '#FB8C00',
  '#F9A825',
  '#7CB342',
  '#43A047',
  '#00897B',
  '#00ACC1',
  '#1E88E5',
  '#3949AB',
  '#7E57C2',
  '#8D6E63',
];

const CATEGORY_ICONS: { name: string; Icon: LucideIcon }[] = [
  { name: 'Utensils', Icon: Utensils },
  { name: 'Car', Icon: Car },
  { name: 'Home', Icon: Home },
  { name: 'ShoppingBag', Icon: ShoppingBag },
  { name: 'HeartPulse', Icon: HeartPulse },
  { name: 'GraduationCap', Icon: GraduationCap },
  { name: 'Gamepad2', Icon: Gamepad2 },
  { name: 'Plane', Icon: Plane },
  { name: 'Zap', Icon: Zap },
  { name: 'Wifi', Icon: Wifi },
  { name: 'Smartphone', Icon: Smartphone },
  { name: 'Briefcase', Icon: Briefcase },
  { name: 'DollarSign', Icon: DollarSign },
  { name: 'Gift', Icon: Gift },
  { name: 'PiggyBank', Icon: PiggyBank },
  { name: 'TrendingUp', Icon: TrendingUp },
  { name: 'Wallet', Icon: Wallet },
  { name: 'CreditCard', Icon: CreditCard },
  { name: 'Coffee', Icon: Coffee },
  { name: 'Dumbbell', Icon: Dumbbell },
  { name: 'Wrench', Icon: Wrench },
  { name: 'Tag', Icon: Tag },
];

const CATEGORY_ICON_MAP = Object.fromEntries(
  CATEGORY_ICONS.map(({ name, Icon }) => [name, Icon])
) as Record<string, LucideIcon>;

type CategoryForm = { name: string; icon: string; color: string };

export default function CategoriesScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [categoryType, setCategoryType] = useState<CategoryType>('expense');
  const [archivedView, setArchivedView] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);

  const loadCategories = useCallback(() => {
    if (!userId) {
      setCategories([]);
      setIsLoading(false);
      return;
    }

    setLoadError(null);
    setIsLoading(true);
    try {
      setCategories(
        archivedView
          ? getAllCategoriesByUser(userId)
          : getAllCategoriesByUser(userId, categoryType)
      );
    } catch {
      setCategories([]);
      setLoadError('Não foi possível carregar as categorias. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  }, [archivedView, categoryType, userId]);

  useFocusEffect(
    useCallback(() => {
      loadCategories();
    }, [loadCategories])
  );
  const activeCategories = useMemo(
    () => categories.filter((category) => !category.is_archived),
    [categories]
  );
  const archivedCategories = useMemo(
    () => categories.filter((category) => category.is_archived),
    [categories]
  );
  const visibleCategories = archivedView ? archivedCategories : activeCategories;
  const modalVisible = creating || editingCategory !== null;

  function closeEditor() {
    setCreating(false);
    setEditingCategory(null);
  }

  function saveCategory(values: CategoryForm): boolean {
    if (!user?.id) return false;
    try {
      if (editingCategory) {
        updateCategoryOffline(editingCategory.id, user.id, values);
      } else {
        createCategoryOffline({
          user_id: user.id,
          name: values.name,
          type: categoryType,
          icon: values.icon,
          color: values.color,
        });
      }
      closeEditor();
      loadCategories();
      return true;
    } catch (error) {
      Alert.alert(
        'Não foi possível salvar',
        error instanceof Error ? error.message : 'Tente novamente.'
      );
      return false;
    }
  }

  function confirmArchive(category: Category) {
    const archive = !category.is_archived;
    Alert.alert(
      archive ? 'Arquivar categoria?' : 'Desarquivar categoria?',
      archive
        ? 'A categoria deixará de aparecer nas opções de novos lançamentos.'
        : 'A categoria voltará a aparecer nos lançamentos.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: archive ? 'Arquivar' : 'Desarquivar',
          onPress: () => {
            if (!user?.id) return;
            try {
              toggleArchiveCategoryOffline(category.id, user.id, archive);
              loadCategories();
            } catch (error) {
              Alert.alert(
                'Não foi possível atualizar a categoria',
                error instanceof Error ? error.message : 'Tente novamente.'
              );
            }
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark" edges={[]}>
      <View
        className="flex-row items-center justify-between bg-primary px-4 pb-5"
        style={{ paddingTop: Math.max(insets.top, 20) + 10 }}
      >
        <Pressable
          onPress={() => router.back()}
          accessibilityLabel="Voltar"
          className="h-10 w-10 items-center justify-center rounded-full bg-white/15"
        >
          <ArrowLeft size={20} color="#FFFFFF" />
        </Pressable>
        <Text className="text-xl font-extrabold text-white">Categorias</Text>
        <Pressable
          onPress={() => {
            if (archivedView) setCategoryType('expense');
            setArchivedView(false);
            setCreating(true);
          }}
          accessibilityLabel="Adicionar categoria"
          className="h-10 w-10 items-center justify-center rounded-full bg-white/15"
        >
          <Plus size={22} color="#FFFFFF" />
        </Pressable>
      </View>

      <View className="px-5 pt-5">
        <View className="flex-row rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
          {([
            { label: 'Despesas', value: 'expense' as const },
            { label: 'Receitas', value: 'income' as const },
            { label: 'Arquivadas', value: 'archived' as const },
          ]).map((option) => {
            const selected =
              option.value === 'archived'
                ? archivedView
                : !archivedView && categoryType === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => {
                  if (option.value === 'archived') {
                    setArchivedView(true);
                  } else {
                    setCategoryType(option.value);
                    setArchivedView(false);
                  }
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                className={`flex-1 items-center rounded-xl py-3 ${
                  selected ? 'bg-card-light dark:bg-card-dark' : ''
                }`}
                style={selected ? ACTIVE_TAB_SHADOW : undefined}
              >
                <Text
                  className={`text-sm font-bold ${
                    selected
                      ? 'text-primary dark:text-primary-light'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {option.label}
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
        {isLoading ? (
          <View className="items-center py-12">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : loadError ? (
          <View className="items-center rounded-3xl bg-card-light px-5 py-8 dark:bg-card-dark">
            <Text className="text-center text-sm font-medium text-expense">{loadError}</Text>
            <Pressable onPress={loadCategories} className="mt-4 rounded-full bg-primary/10 px-4 py-2">
              <Text className="text-sm font-bold text-primary dark:text-primary-light">
                Tentar novamente
              </Text>
            </Pressable>
          </View>
        ) : visibleCategories.length === 0 ? (
          <Pressable
            onPress={() => {
              if (!archivedView) setCreating(true);
            }}
            className="items-center rounded-3xl border border-dashed border-slate-300 bg-card-light px-6 py-9 dark:border-slate-700 dark:bg-card-dark"
          >
            <View className="mb-3 h-12 w-12 items-center justify-center rounded-full bg-primary/10">
              {archivedView ? (
                <Archive size={22} color={colors.primary} />
              ) : (
                <Plus size={22} color={colors.primary} />
              )}
            </View>
            <Text className="text-center text-base font-bold text-slate-900 dark:text-slate-100">
              {archivedView ? 'Nenhuma categoria arquivada' : 'Nenhuma categoria cadastrada'}
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
              {archivedView
                ? 'As categorias arquivadas aparecerão nesta lista.'
                : `Toque para criar uma categoria de ${categoryType === 'expense' ? 'despesa' : 'receita'}.`}
            </Text>
          </Pressable>
        ) : (
          <CategoryList
            categories={visibleCategories}
            onEdit={setEditingCategory}
            onArchive={confirmArchive}
          />
        )}
      </ScrollView>

      {modalVisible ? (
        <CategoryEditorModal
          key={editingCategory ? `edit-${editingCategory.id}` : `new-${categoryType}`}
          visible
          initialCategory={editingCategory}
          defaultColor={CATEGORY_COLORS[categoryType === 'expense' ? 0 : 5]}
          onClose={closeEditor}
          onSave={saveCategory}
        />
      ) : null}
    </SafeAreaView>
  );
}

function CategoryList({
  categories,
  onEdit,
  onArchive,
}: {
  categories: Category[];
  onEdit: (category: Category) => void;
  onArchive: (category: Category) => void;
}) {
  return (
    <View className="gap-3">
      {categories.map((category) => {
        const Icon = CATEGORY_ICON_MAP[category.icon] ?? Tag;
        return (
          <View
            key={category.id}
            className="min-h-[66px] rounded-2xl border border-slate-100 bg-card-light p-3 dark:border-slate-700 dark:bg-card-dark"
          >
            <View className="flex-row items-center">
              <View
                className="h-[46px] w-[46px] items-center justify-center rounded-full"
                style={{ backgroundColor: `${category.color}20` }}
              >
                <Icon size={21} color={category.color} strokeWidth={2} />
              </View>
              <View className="ml-3 flex-1">
                <Text className="text-base font-semibold text-slate-900 dark:text-slate-100" numberOfLines={1}>
                  {category.name}
                </Text>
                <View className="mt-1 self-start rounded-full bg-slate-100 px-2 py-0.5 dark:bg-slate-700">
                  <Text className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                    {category.type === 'both'
                      ? 'Receita e despesa'
                      : category.type === 'income'
                        ? 'Receita'
                        : 'Despesa'}
                  </Text>
                </View>
              </View>
            </View>
            <View className="mt-3 flex-row gap-2">
              <Pressable
                onPress={() => onEdit(category)}
                accessibilityRole="button"
                accessibilityLabel={`Editar ${category.name}`}
                className="min-h-10 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-primary/10 px-2"
              >
                <Pencil size={14} color="#5E35B1" />
                <Text className="text-xs font-bold text-primary dark:text-primary-light">Editar</Text>
              </Pressable>
              <Pressable
                onPress={() => onEdit(category)}
                accessibilityRole="button"
                accessibilityLabel={`Alterar cor ou ícone de ${category.name}`}
                className="min-h-10 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-2 dark:bg-slate-700"
              >
                <Palette size={15} color="#64748B" />
                <Text className="text-xs font-bold text-slate-600 dark:text-slate-200">Cor/ícone</Text>
              </Pressable>
              <Pressable
                onPress={() => onArchive(category)}
                accessibilityRole="button"
                accessibilityLabel={`${category.is_archived ? 'Restaurar' : 'Arquivar'} ${category.name}`}
                className="min-h-10 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-2 dark:bg-slate-700"
              >
                <Archive size={14} color="#64748B" />
                <Text className="text-xs font-bold text-slate-600 dark:text-slate-200">
                  {category.is_archived ? 'Restaurar' : 'Arquivar'}
                </Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function CategoryEditorModal({
  visible,
  initialCategory,
  defaultColor,
  onClose,
  onSave,
}: {
  visible: boolean;
  initialCategory: Category | null;
  defaultColor: string;
  onClose: () => void;
  onSave: (values: CategoryForm) => boolean;
}) {
  const { colors } = useAppTheme();
  const [name, setName] = useState(initialCategory?.name ?? '');
  const [icon, setIcon] = useState(initialCategory?.icon ?? 'Tag');
  const [color, setColor] = useState(initialCategory?.color ?? defaultColor);
  const [isSaving, setIsSaving] = useState(false);

  function handleSave() {
    setIsSaving(true);
    try {
      if (onSave({ name, icon, color })) {
        return;
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        className="flex-1 justify-end bg-black/55"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable className="flex-1" onPress={onClose} />
        <SafeAreaView
          className="max-h-[90%] rounded-t-3xl bg-background-light px-5 pt-5 dark:bg-background-dark"
          edges={['bottom']}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 24 }}
          >
            <View className="mb-5 flex-row items-center gap-3">
              <View
                className="h-11 w-11 items-center justify-center rounded-full"
                style={{ backgroundColor: color }}
              >
                {React.createElement(CATEGORY_ICON_MAP[icon] ?? Tag, {
                  size: 20,
                  color: '#FFFFFF',
                  strokeWidth: 2,
                })}
              </View>
              <View>
                <Text className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {initialCategory ? 'Editar categoria' : 'Nova categoria'}
                </Text>
                <Text className="text-xs text-slate-500 dark:text-slate-400">
                  Personalize o nome, a cor e o ícone
                </Text>
              </View>
            </View>

            <Text className="mb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Nome da categoria
            </Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Ex.: Alimentação"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Nome da categoria"
              className="mb-5 h-12 rounded-2xl border border-slate-200 bg-card-light px-4 text-sm text-slate-900 dark:border-slate-700 dark:bg-card-dark dark:text-slate-100"
            />

            <Text className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Cor
            </Text>
            <View className="mb-5 flex-row flex-wrap gap-3">
              {CATEGORY_COLORS.map((item) => (
                <Pressable
                  key={item}
                  onPress={() => setColor(item)}
                  accessibilityLabel={`Selecionar cor ${item}`}
                  className={`h-9 w-9 items-center justify-center rounded-full ${
                    color === item ? 'border-2 border-slate-900 dark:border-white' : ''
                  }`}
                  style={{ backgroundColor: item }}
                >
                  {color === item ? <View className="h-2 w-2 rounded-full bg-white" /> : null}
                </Pressable>
              ))}
            </View>

            <Text className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Ícone
            </Text>
            <View className="mb-5 flex-row flex-wrap justify-between gap-y-2">
              {CATEGORY_ICONS.map(({ name: iconName, Icon }) => {
                const selected = icon === iconName;
                return (
                  <Pressable
                    key={iconName}
                    onPress={() => setIcon(iconName)}
                    accessibilityLabel={`Selecionar ícone ${iconName}`}
                    className={`h-12 w-[22%] items-center justify-center rounded-xl ${
                      selected ? 'bg-primary' : 'bg-card-light dark:bg-card-dark'
                    }`}
                  >
                    <Icon
                      size={20}
                      color={selected ? '#FFFFFF' : colors.textMuted}
                      strokeWidth={2}
                    />
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={handleSave}
              disabled={isSaving}
              className="items-center rounded-2xl bg-primary py-3.5 active:opacity-80"
            >
              <Text className="text-sm font-bold text-white">
                {isSaving ? 'Salvando...' : initialCategory ? 'Salvar alterações' : 'Criar categoria'}
              </Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

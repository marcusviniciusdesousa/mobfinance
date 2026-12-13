import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useOnDataChangedWhenFocused } from '@/services/dataRefresh';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Archive, Pencil, Plus, Search, X } from 'lucide-react-native';
import {
  createCategory,
  getAllCategoriesByUser,
  toggleArchiveCategory,
  updateCategory,
} from '@/services/supabaseRepository';
import { getCategoryIcon } from '@/constants/categoryIcons';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import type { Category } from '@/types/database';

type CategoryType = Category['type'];
type CategoryTab = CategoryType | 'archived';
type LoadMode = 'initial' | 'silent' | 'refresh';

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

// Nomes das opções do seletor; a resolução do componente vem de `@/constants/categoryIcons`.
const CATEGORY_ICON_NAMES = [
  'Utensils',
  'Car',
  'Home',
  'ShoppingBag',
  'HeartPulse',
  'GraduationCap',
  'Gamepad2',
  'Plane',
  'Zap',
  'Wifi',
  'Smartphone',
  'Briefcase',
  'DollarSign',
  'Gift',
  'PiggyBank',
  'TrendingUp',
  'Wallet',
  'CreditCard',
  'Coffee',
  'Dumbbell',
  'Wrench',
  'Tag',
];

const TAB_OPTIONS: { label: string; value: CategoryTab }[] = [
  { label: 'Despesas', value: 'expense' },
  { label: 'Receitas', value: 'income' },
  { label: 'Arquivadas', value: 'archived' },
];

type CategoryForm = { name: string; icon: string; color: string };

const normalizeText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export default function CategoriesScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id;
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<CategoryTab>('expense');
  const [query, setQuery] = useState('');
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const hasLoadedRef = useRef(false);

  const categoryType: CategoryType = tab === 'income' ? 'income' : 'expense';
  const archivedView = tab === 'archived';

  // Carrega TODAS as categorias uma única vez (foco / reload); as abas filtram em memória.
  const loadCategories = useCallback(
    async (mode: LoadMode = 'initial') => {
      if (!userId) {
        setAllCategories([]);
        setIsLoading(false);
        setRefreshing(false);
        return;
      }

      setLoadError(null);
      if (mode === 'initial') setIsLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      try {
        setAllCategories(await getAllCategoriesByUser(userId));
        hasLoadedRef.current = true;
      } catch (error) {
        setAllCategories([]);
        setLoadError('Não foi possível carregar as categorias. Tente novamente.');
        Alert.alert(
          'Erro ao carregar categorias',
          error instanceof Error ? error.message : 'Tente novamente.'
        );
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [userId]
  );

  useFocusEffect(
    useCallback(() => {
      void loadCategories(hasLoadedRef.current ? 'silent' : 'initial');
    }, [loadCategories])
  );

  useOnDataChangedWhenFocused(() => {
    void loadCategories('silent');
  });

  const visibleCategories = useMemo(() => {
    const base =
      tab === 'archived'
        ? allCategories.filter((category) => category.is_archived)
        : allCategories.filter((category) => !category.is_archived && category.type === tab);
    const normalizedQuery = normalizeText(query.trim());
    if (!normalizedQuery) return base;
    return base.filter((category) => normalizeText(category.name).includes(normalizedQuery));
  }, [allCategories, tab, query]);

  const hasSearch = query.trim().length > 0;
  const modalVisible = creating || editingCategory !== null;

  function closeEditor() {
    setCreating(false);
    setEditingCategory(null);
  }

  async function saveCategory(values: CategoryForm): Promise<boolean> {
    if (!user?.id) return false;
    if (!values.name.trim()) {
      Alert.alert('Nome obrigatório', 'Informe o nome da categoria.');
      return false;
    }
    try {
      if (editingCategory) {
        await updateCategory({
          id: editingCategory.id,
          userId: user.id,
          name: values.name,
          icon: values.icon,
          color: values.color,
          parentId: editingCategory.parent_id,
        });
      } else {
        await createCategory({
          userId: user.id,
          name: values.name,
          type: categoryType,
          icon: values.icon,
          color: values.color,
        });
      }
      closeEditor();
      await loadCategories('silent');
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
          onPress: async () => {
            if (!user?.id) return;
            try {
              await toggleArchiveCategory(category.id, user.id, archive);
              await loadCategories('silent');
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
            if (archivedView) setTab('expense');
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
          {TAB_OPTIONS.map((option) => {
            const selected = tab === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => setTab(option.value)}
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

        <View className="mt-3 h-12 flex-row items-center rounded-2xl border border-slate-200 bg-card-light px-4 dark:border-slate-700 dark:bg-card-dark">
          <Search size={18} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar categoria"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Buscar categoria"
            autoCorrect={false}
            returnKeyType="search"
            className="flex-1 px-3 text-sm text-slate-900 dark:text-slate-100"
          />
          {hasSearch ? (
            <Pressable onPress={() => setQuery('')} accessibilityLabel="Limpar busca" hitSlop={8}>
              <X size={17} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 20, paddingBottom: 112 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadCategories('refresh')}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {isLoading ? (
          <View className="items-center py-12">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : loadError ? (
          <View className="items-center rounded-3xl bg-card-light px-5 py-8 dark:bg-card-dark">
            <Text className="text-center text-sm font-medium text-expense">{loadError}</Text>
            <Pressable
              onPress={() => void loadCategories('initial')}
              className="mt-4 rounded-full bg-primary/10 px-4 py-2"
            >
              <Text className="text-sm font-bold text-primary dark:text-primary-light">
                Tentar novamente
              </Text>
            </Pressable>
          </View>
        ) : visibleCategories.length === 0 ? (
          <Pressable
            onPress={() => {
              if (!archivedView && !hasSearch) setCreating(true);
            }}
            className="items-center rounded-3xl border border-dashed border-slate-300 bg-card-light px-6 py-9 dark:border-slate-700 dark:bg-card-dark"
          >
            <View className="mb-3 h-12 w-12 items-center justify-center rounded-full bg-primary/10">
              {hasSearch ? (
                <Search size={22} color={colors.primary} />
              ) : archivedView ? (
                <Archive size={22} color={colors.primary} />
              ) : (
                <Plus size={22} color={colors.primary} />
              )}
            </View>
            <Text className="text-center text-base font-bold text-slate-900 dark:text-slate-100">
              {hasSearch
                ? 'Nenhuma categoria encontrada'
                : archivedView
                  ? 'Nenhuma categoria arquivada'
                  : 'Nenhuma categoria cadastrada'}
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
              {hasSearch
                ? 'Tente buscar por outro nome.'
                : archivedView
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
        const Icon = getCategoryIcon(category.icon);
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
                {React.createElement(Icon, { size: 21, color: category.color, strokeWidth: 2 })}
              </View>
              <View className="ml-3 flex-1">
                <Text
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                  numberOfLines={1}
                >
                  {category.name}
                </Text>
                <View className="mt-1 self-start rounded-full bg-slate-100 px-2 py-0.5 dark:bg-slate-700">
                  <Text className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                    {category.type === 'income' ? 'Receita' : 'Despesa'}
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
  onSave: (values: CategoryForm) => Promise<boolean>;
}) {
  const { colors } = useAppTheme();
  const [name, setName] = useState(initialCategory?.name ?? '');
  const [icon, setIcon] = useState(initialCategory?.icon ?? 'Tag');
  const [color, setColor] = useState(initialCategory?.color ?? defaultColor);
  const [isSaving, setIsSaving] = useState(false);

  const PreviewIcon = getCategoryIcon(icon);
  // Mantém o ícone atual visível mesmo que ele não esteja na grade padrão.
  const iconNames = CATEGORY_ICON_NAMES.includes(icon) ? CATEGORY_ICON_NAMES : [icon, ...CATEGORY_ICON_NAMES];

  async function handleSave() {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await onSave({ name, icon, color });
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
                {React.createElement(PreviewIcon, {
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
              {iconNames.map((iconName) => {
                const OptionIcon = getCategoryIcon(iconName);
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
                    {React.createElement(OptionIcon, {
                      size: 20,
                      color: selected ? '#FFFFFF' : colors.textMuted,
                      strokeWidth: 2,
                    })}
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => void handleSave()}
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

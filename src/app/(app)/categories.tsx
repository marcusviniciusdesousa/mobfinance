import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useOnDataChangedWhenFocused } from '@/services/dataRefresh';
import {
  ActivityIndicator,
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
import {
  CATEGORY_ICON_NAMES,
  ENTITY_COLOR_PALETTE,
  getCategoryIcon,
} from '@/constants/categoryIcons';
import { useConfirm, useToast } from '@/components/common/FeedbackProvider';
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
  const { showToast } = useToast();
  const confirm = useConfirm();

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
        showToast({
          type: 'error',
          title: 'Erro ao carregar categorias',
          message: error instanceof Error ? error.message : 'Tente novamente.',
        });
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [showToast, userId]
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
    const sorted = [...base].sort((a, b) =>
      a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
    );
    const normalizedQuery = normalizeText(query.trim());
    if (!normalizedQuery) return sorted;
    return sorted.filter((category) => normalizeText(category.name).includes(normalizedQuery));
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
      showToast({
        type: 'error',
        title: 'Nome obrigatório',
        message: 'Informe o nome da categoria.',
      });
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
      const wasEditing = Boolean(editingCategory);
      closeEditor();
      await loadCategories('silent');
      showToast({
        type: 'success',
        title: wasEditing ? 'Categoria atualizada' : 'Categoria criada',
      });
      return true;
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível salvar',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
      return false;
    }
  }

  async function confirmArchive(category: Category) {
    const archive = !category.is_archived;
    const confirmed = await confirm({
      title: archive ? 'Arquivar categoria?' : 'Desarquivar categoria?',
      message: archive
        ? 'A categoria deixará de aparecer nas opções de novos lançamentos.'
        : 'A categoria voltará a aparecer nos lançamentos.',
      confirmText: archive ? 'Arquivar' : 'Desarquivar',
    });
    if (!confirmed || !user?.id) return;

    try {
      await toggleArchiveCategory(category.id, user.id, archive);
      await loadCategories('silent');
      showToast({
        type: 'success',
        title: archive ? 'Categoria arquivada' : 'Categoria restaurada',
      });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'Não foi possível atualizar a categoria',
        message: error instanceof Error ? error.message : 'Tente novamente.',
      });
    }
  }

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: colors.background }} edges={[]}>
      <View
        className="flex-row items-center justify-between px-5 pb-3"
        style={{ paddingTop: Math.max(insets.top, 20) + 8 }}
      >
        <Pressable
          onPress={() => router.back()}
          accessibilityLabel="Voltar"
          className="h-11 w-11 items-center justify-center rounded-full"
          style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
        >
          <ArrowLeft size={21} color={colors.text} />
        </Pressable>
        <Text className="text-xl font-extrabold" style={{ color: colors.text }}>
          Categorias
        </Text>
        <Pressable
          onPress={() => {
            if (archivedView) setTab('expense');
            setCreating(true);
          }}
          accessibilityLabel="Adicionar categoria"
          className="h-11 w-11 items-center justify-center rounded-full bg-primary"
        >
          <Plus size={22} color="#FFFFFF" />
        </Pressable>
      </View>

      <View className="px-5 pt-3">
        <View
          className="flex-row rounded-2xl p-1"
          style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
        >
          {TAB_OPTIONS.map((option) => {
            const selected = tab === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => setTab(option.value)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                className={`min-h-[44px] flex-1 items-center justify-center rounded-xl py-2.5 ${
                  selected ? 'bg-primary' : ''
                }`}
                style={selected ? ACTIVE_TAB_SHADOW : undefined}
              >
                <Text
                  className={`text-sm font-bold ${
                    selected ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View
          className="mt-3 h-13 flex-row items-center rounded-2xl border px-4"
          style={{ backgroundColor: colors.card, borderColor: colors.border }}
        >
          <Search size={19} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar categoria"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Buscar categoria"
            autoCorrect={false}
            returnKeyType="search"
            style={{ color: colors.text }}
            className="flex-1 px-3 text-base"
          />
          {hasSearch ? (
            <Pressable onPress={() => setQuery('')} accessibilityLabel="Limpar busca" hitSlop={8}>
              <X size={18} color={colors.textMuted} />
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
          <View
            className="items-center rounded-3xl px-5 py-8"
            style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
          >
            <Text className="text-center text-base font-medium text-expense">{loadError}</Text>
            <Pressable
              onPress={() => void loadCategories('initial')}
              className="mt-4 rounded-full bg-primary/10 px-5 py-2.5"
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
            className="items-center rounded-3xl border border-dashed px-6 py-9"
            style={{ backgroundColor: colors.card, borderColor: colors.border }}
          >
            <View className="mb-3 h-13 w-13 items-center justify-center rounded-full bg-primary/10">
              {hasSearch ? (
                <Search size={24} color={colors.primary} />
              ) : archivedView ? (
                <Archive size={24} color={colors.primary} />
              ) : (
                <Plus size={24} color={colors.primary} />
              )}
            </View>
            <Text className="text-center text-lg font-bold text-slate-900 dark:text-slate-100">
              {hasSearch
                ? 'Nenhuma categoria encontrada'
                : archivedView
                  ? 'Nenhuma categoria arquivada'
                  : 'Nenhuma categoria cadastrada'}
            </Text>
            <Text className="mt-1 text-center text-sm text-slate-500 dark:text-slate-400">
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
            colors={colors}
            onEdit={setEditingCategory}
            onArchive={(cat) => void confirmArchive(cat)}
          />
        )}
      </ScrollView>

      {modalVisible ? (
        <CategoryEditorModal
          key={editingCategory ? `edit-${editingCategory.id}` : `new-${categoryType}`}
          visible
          initialCategory={editingCategory}
          defaultColor={ENTITY_COLOR_PALETTE[categoryType === 'expense' ? 0 : 7]}
          onClose={closeEditor}
          onSave={saveCategory}
        />
      ) : null}
    </SafeAreaView>
  );
}

function CategoryList({
  categories,
  colors,
  onEdit,
  onArchive,
}: {
  categories: Category[];
  colors: ReturnType<typeof useAppTheme>['colors'];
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
            className="min-h-[72px] rounded-2xl border p-4"
            style={{ backgroundColor: colors.card, borderColor: colors.border }}
          >
            <View className="flex-row items-center">
              <View
                className="h-12 w-12 items-center justify-center rounded-full"
                style={{ backgroundColor: `${category.color}20` }}
              >
                {React.createElement(Icon, { size: 22, color: category.color, strokeWidth: 2 })}
              </View>
              <View className="ml-3 flex-1">
                <Text
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                  numberOfLines={1}
                >
                  {category.name}
                </Text>
                <View
                  className="mt-1 self-start rounded-full px-2.5 py-0.5"
                  style={{ backgroundColor: colors.background }}
                >
                  <Text className="text-xs font-bold text-slate-600 dark:text-slate-300">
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
                className="min-h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-primary/10 px-2"
              >
                <Pencil size={15} color={colors.primary} />
                <Text className="text-sm font-bold text-primary dark:text-primary-light">Editar</Text>
              </Pressable>
              <Pressable
                onPress={() => onArchive(category)}
                accessibilityRole="button"
                accessibilityLabel={`${category.is_archived ? 'Restaurar' : 'Arquivar'} ${category.name}`}
                className="min-h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl px-2"
                style={{ backgroundColor: colors.background }}
              >
                <Archive size={15} color={colors.textMuted} />
                <Text className="text-sm font-bold text-slate-600 dark:text-slate-200">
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
  const iconNames = CATEGORY_ICON_NAMES.includes(icon)
    ? CATEGORY_ICON_NAMES
    : [icon, ...CATEGORY_ICON_NAMES];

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
        className="flex-1 justify-end bg-black/65"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable className="flex-1" onPress={onClose} />
        <SafeAreaView
          className="max-h-[90%] rounded-t-3xl px-5 pt-5"
          style={{ backgroundColor: colors.background }}
          edges={['bottom']}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 24 }}
          >
            <View className="mb-5 flex-row items-center gap-3">
              <View
                className="h-12 w-12 items-center justify-center rounded-full"
                style={{ backgroundColor: color }}
              >
                {React.createElement(PreviewIcon, {
                  size: 22,
                  color: '#FFFFFF',
                  strokeWidth: 2,
                })}
              </View>
              <View>
                <Text className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {initialCategory ? 'Editar categoria' : 'Nova categoria'}
                </Text>
                <Text className="text-sm text-slate-500 dark:text-slate-400">
                  Personalize o nome, a cor e o ícone
                </Text>
              </View>
            </View>

            <Text className="mb-1.5 text-sm font-semibold text-slate-500 dark:text-slate-400">
              Nome da categoria
            </Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Ex.: Alimentação"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Nome da categoria"
              style={{
                backgroundColor: colors.card,
                borderColor: colors.border,
                color: colors.text,
              }}
              className="mb-5 h-14 rounded-2xl border px-4 text-base"
            />

            <Text className="mb-2 text-sm font-semibold text-slate-500 dark:text-slate-400">
              Cor ({ENTITY_COLOR_PALETTE.length} opções)
            </Text>
            <View className="mb-5 flex-row flex-wrap gap-2.5">
              {ENTITY_COLOR_PALETTE.map((item) => (
                <Pressable
                  key={item}
                  onPress={() => setColor(item)}
                  accessibilityLabel={`Selecionar cor ${item}`}
                  className={`h-10 w-10 items-center justify-center rounded-full ${
                    color === item ? 'border-2 border-slate-900 dark:border-white' : ''
                  }`}
                  style={{ backgroundColor: item }}
                >
                  {color === item ? <View className="h-2.5 w-2.5 rounded-full bg-white" /> : null}
                </Pressable>
              ))}
            </View>

            <Text className="mb-2 text-sm font-semibold text-slate-500 dark:text-slate-400">
              Ícone ({iconNames.length} opções)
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
                    className="h-13 w-[22%] items-center justify-center rounded-xl"
                    style={{ backgroundColor: selected ? colors.primary : colors.card }}
                  >
                    {React.createElement(OptionIcon, {
                      size: 21,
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
              className="items-center rounded-2xl bg-primary py-4 active:opacity-80"
            >
              <Text className="text-base font-bold text-white">
                {isSaving ? 'Salvando...' : initialCategory ? 'Salvar alterações' : 'Criar categoria'}
              </Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
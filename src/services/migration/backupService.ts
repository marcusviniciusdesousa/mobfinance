import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { supabase } from '@/services/supabase';
import {
  clearAllUserRecords,
  fetchAllPaginated,
  generateUUID,
  getAllAccountsByUser,
  getAllCategoriesByUser,
  getAllCreditCardsByUser,
  getOrCreateCreditCardInvoice,
  normalizeHomeCardsConfig,
  resolveInvoiceMonthForPurchase,
} from '@/services/supabaseRepository';
import {
  Account,
  Category,
  CreditCard,
  CreditCardInvoice,
  CreditCardTransaction,
  Goal,
  MonthlyBudget,
  PlanningCreditCardMode,
  Profile,
  Tag,
  Transaction,
} from '@/types/database';

export interface MobFinanceBackupPayload {
  app: 'MobFinance';
  version: number;
  exported_at: string;
  user_id: string;
  data: {
    profile: Profile | null;
    accounts: Account[];
    categories: Category[];
    tags: Tag[];
    credit_cards: CreditCard[];
    credit_card_invoices: CreditCardInvoice[];
    transactions: Transaction[];
    credit_card_transactions: CreditCardTransaction[];
    monthly_budgets: MonthlyBudget[];
    goals: Goal[];
  };
}

export interface RestoreBackupResult {
  accountsCount: number;
  categoriesCount: number;
  cardsCount: number;
  transactionsCount: number;
  cardTransactionsCount: number;
  budgetsCount: number;
  goalsCount: number;
}

export interface CsvImportResult {
  importedCount: number;
  skippedCount: number;
  createdAccounts: number;
  createdCategories: number;
}

const throwIfError = (error: unknown, context: string): void => {
  if (!error) return;
  const msg =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message: unknown }).message)
      : String(error);
  throw new Error(`[${context}] ${msg}`);
};

const chunkArray = <T>(items: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};

const BACKUP_COLUMNS = {
  accounts: ['id', 'user_id', 'name', 'type', 'institution', 'bank_code', 'initial_balance', 'current_balance', 'color', 'icon', 'include_in_total', 'is_archived', 'created_at', 'updated_at'],
  categories: ['id', 'user_id', 'name', 'type', 'color', 'icon', 'parent_id', 'is_archived', 'created_at', 'updated_at'],
  tags: ['id', 'user_id', 'name', 'color', 'created_at'],
  credit_cards: ['id', 'user_id', 'account_id', 'name', 'brand', 'last_four_digits', 'credit_limit', 'closing_day', 'due_day', 'color', 'is_archived', 'created_at', 'updated_at'],
  credit_card_invoices: ['id', 'user_id', 'credit_card_id', 'reference_month', 'closing_date', 'due_date', 'total_amount', 'paid_amount', 'status', 'paid_at', 'created_at', 'updated_at'],
  transactions: ['id', 'user_id', 'account_id', 'destination_account_id', 'category_id', 'type', 'amount', 'description', 'notes', 'transaction_date', 'is_paid', 'is_fixed', 'recurrence_type', 'installment_group_id', 'installment_number', 'installment_total', 'created_at', 'updated_at'],
  credit_card_transactions: ['id', 'user_id', 'credit_card_id', 'invoice_id', 'category_id', 'amount', 'description', 'notes', 'purchase_date', 'is_fixed', 'installment_group_id', 'installment_number', 'installment_total', 'created_at', 'updated_at'],
  monthly_budgets: ['id', 'user_id', 'category_id', 'reference_month', 'planned_amount', 'alert_threshold', 'created_at', 'updated_at'],
  goals: ['id', 'user_id', 'account_id', 'name', 'description', 'target_amount', 'current_amount', 'deadline', 'color', 'icon', 'status', 'created_at', 'updated_at'],
} as const;

type BackupTable = keyof typeof BACKUP_COLUMNS;

const BACKUP_TABLE_ORDER: BackupTable[] = [
  'accounts',
  'categories',
  'tags',
  'credit_cards',
  'credit_card_invoices',
  'transactions',
  'credit_card_transactions',
  'monthly_budgets',
  'goals',
];

/** Mantém só as colunas que existem no schema atual (backups antigos trazem colunas removidas). */
const pickBackupColumns = (
  table: BackupTable,
  row: unknown,
  userId: string
): Record<string, unknown> => {
  const source = row as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const column of BACKUP_COLUMNS[table]) {
    if (source[column] !== undefined) out[column] = source[column];
  }
  out.user_id = userId;
  return out;
};

const snapshotUserTables = async (
  userId: string
): Promise<Array<[string, Record<string, unknown>[]]>> => {
  const result: Array<[string, Record<string, unknown>[]]> = [];
  for (const table of BACKUP_TABLE_ORDER) {
    const rows = await fetchAllPaginated<unknown>(
      (from, to) =>
        supabase
          .from(table)
          .select('*')
          .eq('user_id', userId)
          .order('id', { ascending: true })
          .range(from, to),
      `snapshotUserTables.${table}`
    );
    result.push([
      table,
      rows.map((row) => pickBackupColumns(table, row, userId)),
    ]);
  }
  return result;
};

interface ProfileSafeSnapshot {
  home_cards_config: ReturnType<typeof normalizeHomeCardsConfig>;
  planning_cc_mode: PlanningCreditCardMode;
}

const extractSafeProfileFields = (
  raw: Partial<Profile> | null | undefined
): ProfileSafeSnapshot => ({
  home_cards_config: normalizeHomeCardsConfig(raw?.home_cards_config),
  planning_cc_mode:
    raw?.planning_cc_mode === 'purchase_date'
      ? 'purchase_date'
      : 'invoice_date',
});

const updateSafeProfileFields = async (
  userId: string,
  fields: ProfileSafeSnapshot,
  context: string
): Promise<void> => {
  const { error } = await supabase
    .from('profiles')
    .update({
      home_cards_config: fields.home_cards_config,
      planning_cc_mode: fields.planning_cc_mode,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId);
  throwIfError(error, context);
};

const upsertInBatches = async (
  table: string,
  rows: Record<string, unknown>[],
  batchSize: number = 200
): Promise<void> => {
  if (rows.length === 0) return;
  for (const batch of chunkArray(rows, batchSize)) {
    const { error } = await supabase
      .from(table)
      .upsert(batch, { onConflict: 'id' });
    throwIfError(error, `upsertInBatches.${table}`);
  }
};

const rollbackToSnapshot = async (
  userId: string,
  snapshot: Array<[string, Record<string, unknown>[]]>,
  profileSnapshot?: ProfileSafeSnapshot | null
): Promise<void> => {
  await clearAllUserRecords(userId);
  for (const [table, rows] of snapshot) {
    await upsertInBatches(table, rows);
  }
  if (profileSnapshot) {
    await updateSafeProfileFields(
      userId,
      profileSnapshot,
      'rollbackToSnapshot.profile'
    );
  }
};

export const exportFullBackupFile = async (userId: string): Promise<void> => {
  const fetchTable = <T>(table: BackupTable) =>
    fetchAllPaginated<T>(
      (from, to) =>
        supabase
          .from(table)
          .select('*')
          .eq('user_id', userId)
          .order('id', { ascending: true })
          .range(from, to),
      `exportFullBackupFile.${table}`
    );

  const [
    profileRes,
    accounts,
    categories,
    tags,
    creditCards,
    invoices,
    transactions,
    cardTransactions,
    budgets,
    goals,
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    fetchTable<Account>('accounts'),
    fetchTable<Category>('categories'),
    fetchTable<Tag>('tags'),
    fetchTable<CreditCard>('credit_cards'),
    fetchTable<CreditCardInvoice>('credit_card_invoices'),
    fetchTable<Transaction>('transactions'),
    fetchTable<CreditCardTransaction>('credit_card_transactions'),
    fetchTable<MonthlyBudget>('monthly_budgets'),
    fetchTable<Goal>('goals'),
  ]);

  throwIfError(profileRes.error, 'exportFullBackupFile.profiles');

  const payload: MobFinanceBackupPayload = {
    app: 'MobFinance',
    version: 2,
    exported_at: new Date().toISOString(),
    user_id: userId,
    data: {
      profile: (profileRes.data as Profile | null) ?? null,
      accounts,
      categories,
      tags,
      credit_cards: creditCards,
      credit_card_invoices: invoices,
      transactions,
      credit_card_transactions: cardTransactions,
      monthly_budgets: budgets,
      goals,
    },
  };

  const stamp = new Date().toISOString().slice(0, 10);
  const fileUri = `${FileSystem.cacheDirectory}mobfinance_backup_${stamp}.json`;

  await FileSystem.writeAsStringAsync(
    fileUri,
    JSON.stringify(payload, null, 2),
    { encoding: FileSystem.EncodingType.UTF8 }
  );

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error(
      'O compartilhamento de arquivos não está disponível neste dispositivo.'
    );
  }

  await Sharing.shareAsync(fileUri, {
    mimeType: 'application/json',
    dialogTitle: 'Exportar backup MobFinance',
    UTI: 'public.json',
  });
};

export const pickAndRestoreFullBackup = async (
  userId: string,
  options: { replaceExisting?: boolean } = { replaceExisting: true }
): Promise<RestoreBackupResult | null> => {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/json', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (picked.canceled || !picked.assets?.[0]) {
    return null;
  }

  const rawContent = await FileSystem.readAsStringAsync(picked.assets[0].uri, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  let parsed: MobFinanceBackupPayload;
  try {
    parsed = JSON.parse(rawContent) as MobFinanceBackupPayload;
  } catch {
    throw new Error('O arquivo selecionado não é um JSON válido.');
  }

  if (parsed?.app !== 'MobFinance' || !parsed?.data) {
    throw new Error(
      'Formato inválido. Selecione um arquivo de backup gerado pelo MobFinance.'
    );
  }

  const now = new Date().toISOString();
  const data = parsed.data;

  if (typeof parsed.version === 'number' && parsed.version > 2) {
    throw new Error(
      'Este backup foi gerado por uma versão mais nova do app. Atualize o MobFinance para restaurá-lo.'
    );
  }

  const pick = (table: BackupTable, row: unknown) =>
    pickBackupColumns(table, row, userId);

  const accounts = (data.accounts ?? []).map((item) => ({
    ...pick('accounts', item),
    include_in_total: Boolean(item.include_in_total),
    is_archived: Boolean(item.is_archived),
    updated_at: item.updated_at || now,
  }));

  const categories = (data.categories ?? []).map((item) => ({
    ...pick('categories', item),
    is_archived: Boolean(item.is_archived),
    updated_at: item.updated_at || now,
  }));

  const tags = (data.tags ?? []).map((item) => pick('tags', item));

  const creditCards = (data.credit_cards ?? []).map((item) => ({
    ...pick('credit_cards', item),
    is_archived: Boolean(item.is_archived),
    updated_at: item.updated_at || now,
  }));

  const invoices = (data.credit_card_invoices ?? []).map((item) => ({
    ...pick('credit_card_invoices', item),
    updated_at: item.updated_at || now,
  }));

  const transactions = (data.transactions ?? []).map((item) => ({
    ...pick('transactions', item),
    is_paid: Boolean(item.is_paid),
    is_fixed: Boolean(item.is_fixed),
    updated_at: item.updated_at || now,
  }));

  const cardTransactions = (data.credit_card_transactions ?? []).map(
    (item) => ({
      ...pick('credit_card_transactions', item),
      is_fixed: Boolean(item.is_fixed),
      updated_at: item.updated_at || now,
    })
  );

  const budgets = (data.monthly_budgets ?? []).map((item) => ({
    ...pick('monthly_budgets', item),
    updated_at: item.updated_at || now,
  }));

  const goals = (data.goals ?? []).map((item) => ({
    ...pick('goals', item),
    updated_at: item.updated_at || now,
  }));

  const tables: Array<[string, Record<string, unknown>[]]> = [
    ['accounts', accounts],
    ['categories', categories],
    ['tags', tags],
    ['credit_cards', creditCards],
    ['credit_card_invoices', invoices],
    ['transactions', transactions],
    ['credit_card_transactions', cardTransactions],
    ['monthly_budgets', budgets],
    ['goals', goals],
  ];

  // Tudo foi validado/montado acima: só agora os dados atuais são apagados,
  // e com um snapshot para reverter se a inserção falhar.
  let snapshot: Array<[string, Record<string, unknown>[]]> | null = null;
  let profileSnapshot: ProfileSafeSnapshot | null = null;

  if (data.profile) {
    const { data: currentProfile, error: profileSnapError } = await supabase
      .from('profiles')
      .select('home_cards_config, planning_cc_mode')
      .eq('id', userId)
      .maybeSingle();
    throwIfError(profileSnapError, 'pickAndRestoreFullBackup.snapshotProfile');
    if (currentProfile) {
      profileSnapshot = extractSafeProfileFields(currentProfile as Partial<Profile>);
    }
  }

  if (options.replaceExisting !== false) {
    snapshot = await snapshotUserTables(userId);
    await clearAllUserRecords(userId);
  }

  try {
    for (const [table, rows] of tables) {
      await upsertInBatches(table, rows);
    }
    if (data.profile) {
      await updateSafeProfileFields(
        userId,
        extractSafeProfileFields(data.profile),
        'pickAndRestoreFullBackup.updateProfile'
      );
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (!snapshot) {
      if (profileSnapshot) {
        await updateSafeProfileFields(
          userId,
          profileSnapshot,
          'pickAndRestoreFullBackup.rollbackProfile'
        ).catch(() => undefined);
      }
      throw error;
    }
    try {
      await rollbackToSnapshot(userId, snapshot, profileSnapshot);
    } catch (rollbackError) {
      const rollbackDetail =
        rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
      throw new Error(
        `Falha ao restaurar o backup e ao reverter os dados anteriores. Detalhe: ${detail} | ${rollbackDetail}`
      );
    }
    throw new Error(
      `Falha ao restaurar o backup. Seus dados anteriores foram mantidos. Detalhe: ${detail}`
    );
  }

  return {
    accountsCount: accounts.length,
    categoriesCount: categories.length,
    cardsCount: creditCards.length,
    transactionsCount: transactions.length,
    cardTransactionsCount: cardTransactions.length,
    budgetsCount: budgets.length,
    goalsCount: goals.length,
  };
};

// -----------------------------------------------------------------------------
// Importação de CSV (Formato Mobills / Planilha Financeira)
// -----------------------------------------------------------------------------

const detectDelimiter = (headerLine: string): string => {
  const semiCount = (headerLine.match(/;/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  return semiCount >= commaCount ? ';' : ',';
};

const parseCsvLine = (line: string, delimiter: string): string[] => {
  const values: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      values.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  values.push(current.trim());
  return values;
};

const normalizeHeader = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

const parseFlexibleDate = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  const brMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (brMatch) {
    const day = brMatch[1].padStart(2, '0');
    const month = brMatch[2].padStart(2, '0');
    return `${brMatch[3]}-${month}-${day}`;
  }

  return null;
};

const parseFlexibleAmount = (raw: string): number | null => {
  const cleaned = raw
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned) return null;

  if (cleaned.includes(',') && cleaned.includes('.')) {
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    if (lastComma > lastDot) {
      const normalized = cleaned.replace(/\./g, '').replace(',', '.');
      const val = Number(normalized);
      return Number.isFinite(val) ? val : null;
    }
    const normalized = cleaned.replace(/,/g, '');
    const val = Number(normalized);
    return Number.isFinite(val) ? val : null;
  }

  if (cleaned.includes(',')) {
    const val = Number(cleaned.replace(',', '.'));
    return Number.isFinite(val) ? val : null;
  }

  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
};

export const pickAndImportMobillsCsv = async (
  userId: string
): Promise<CsvImportResult | null> => {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (picked.canceled || !picked.assets?.[0]) {
    return null;
  }

  const content = await FileSystem.readAsStringAsync(picked.assets[0].uri, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error('O arquivo CSV está vazio ou não possui linhas de dados.');
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter).map(normalizeHeader);

  const findCol = (candidates: string[]): number =>
    headers.findIndex((h) => candidates.includes(h));

  const dateIdx = findCol(['data', 'date', 'datalancamento', 'vencimento']);
  const descIdx = findCol(['descricao', 'description', 'titulo', 'historico']);
  const amountIdx = findCol(['valor', 'amount', 'quantia']);
  const categoryIdx = findCol(['categoria', 'category']);
  const accountIdx = findCol(['conta', 'cartao', 'account', 'contacartao']);
  const typeIdx = findCol(['tipo', 'type', 'natureza']);
  const statusIdx = findCol(['situacao', 'status', 'pago', 'efetivado']);
  const notesIdx = findCol(['observacao', 'observacoes', 'notas', 'notes']);

  if (dateIdx === -1 || amountIdx === -1) {
    throw new Error(
      'Colunas obrigatórias não encontradas no CSV (esperado: Data e Valor).'
    );
  }

  const [existingAccounts, existingCategories, existingCards] =
    await Promise.all([
      getAllAccountsByUser(userId),
      getAllCategoriesByUser(userId),
      getAllCreditCardsByUser(userId),
    ]);

  const accountsByName = new Map(
    existingAccounts.map((a) => [a.name.trim().toLowerCase(), a])
  );
  const categoriesByKey = new Map(
    existingCategories.map((c) => [
      `${c.type}:${c.name.trim().toLowerCase()}`,
      c,
    ])
  );
  const cardsByName = new Map(
    existingCards.map((c) => [c.name.trim().toLowerCase(), c])
  );

  let createdAccounts = 0;
  let createdCategories = 0;
  let importedCount = 0;
  let skippedCount = 0;

  const ensureDefaultAccount = async (rawName?: string): Promise<Account> => {
    const label = rawName?.trim() || 'Conta Principal';
    const key = label.toLowerCase();
    const found = accountsByName.get(key);
    if (found) return found;

    const now = new Date().toISOString();
    const created: Account = {
      id: generateUUID(),
      user_id: userId,
      name: label,
      type: 'checking',
      institution: null,
      bank_code: null,
      initial_balance: 0,
      current_balance: 0,
      color: '#6366F1',
      icon: 'credit-card',
      include_in_total: true,
      is_archived: false,
      created_at: now,
      updated_at: now,
    };

    const { error } = await supabase.from('accounts').insert(created);
    throwIfError(error, 'pickAndImportMobillsCsv.createAccount');

    accountsByName.set(key, created);
    createdAccounts++;
    return created;
  };

  const ensureCategory = async (
    rawName: string | undefined,
    type: 'income' | 'expense'
  ): Promise<string | null> => {
    const label = rawName?.trim();
    if (!label) return null;

    const key = `${type}:${label.toLowerCase()}`;
    const found = categoriesByKey.get(key);
    if (found) return found.id;

    const now = new Date().toISOString();
    const created: Category = {
      id: generateUUID(),
      user_id: userId,
      name: label,
      type,
      color: type === 'income' ? '#10B981' : '#F43F5E',
      icon: 'tag',
      parent_id: null,
      is_archived: false,
      created_at: now,
      updated_at: now,
    };

    const { error } = await supabase.from('categories').insert(created);
    throwIfError(error, 'pickAndImportMobillsCsv.createCategory');

    categoriesByKey.set(key, created);
    createdCategories++;
    return created.id;
  };

  const transactionsToInsert: Record<string, unknown>[] = [];
  const cardTransactionsToInsert: Record<string, unknown>[] = [];
  const balanceDeltas = new Map<string, number>();
  const affectedInvoices = new Set<string>();
  const now = new Date().toISOString();
  const snapshot = await snapshotUserTables(userId);

  try {
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i], delimiter);
      const parsedDate = parseFlexibleDate(cols[dateIdx] ?? '');
      const parsedAmount = parseFlexibleAmount(cols[amountIdx] ?? '');

      if (!parsedDate || parsedAmount === null || parsedAmount === 0) {
        skippedCount++;
        continue;
      }

      const rawType = typeIdx !== -1 ? (cols[typeIdx] ?? '').toLowerCase() : '';
      const isIncome =
        rawType.includes('receita') ||
        rawType.includes('income') ||
        rawType.includes('entrada') ||
        (!rawType && parsedAmount > 0);

      const txType: 'income' | 'expense' = isIncome ? 'income' : 'expense';
      const absAmount = Math.abs(parsedAmount);
      const description =
        (descIdx !== -1 ? cols[descIdx]?.trim() : '') ||
        (txType === 'income' ? 'Receita importada' : 'Despesa importada');
      const notes = notesIdx !== -1 ? cols[notesIdx]?.trim() || null : null;
      const categoryName = categoryIdx !== -1 ? cols[categoryIdx] : undefined;
      const accountName = accountIdx !== -1 ? cols[accountIdx]?.trim() : '';

      const rawStatus =
        statusIdx !== -1 ? (cols[statusIdx] ?? '').toLowerCase() : 'pago';
      const isPaid =
        !rawStatus ||
        rawStatus.includes('pago') ||
        rawStatus.includes('recebido') ||
        rawStatus.includes('efetivado') ||
        rawStatus === 'sim' ||
        rawStatus === 'true' ||
        rawStatus === '1';

      const categoryId = await ensureCategory(categoryName, txType);

      const matchedCard =
        txType === 'expense' && accountName
          ? cardsByName.get(accountName.toLowerCase())
          : undefined;

      if (matchedCard) {
        const refMonth = resolveInvoiceMonthForPurchase(
          parsedDate,
          Number(matchedCard.closing_day)
        );
        const invoice = await getOrCreateCreditCardInvoice(
          userId,
          matchedCard.id,
          refMonth
        );
        affectedInvoices.add(invoice.id);

        cardTransactionsToInsert.push({
          id: generateUUID(),
          user_id: userId,
          credit_card_id: matchedCard.id,
          invoice_id: invoice.id,
          category_id: categoryId,
          amount: absAmount,
          description,
          notes,
          purchase_date: parsedDate,
          is_fixed: false,
          installment_group_id: null,
          installment_number: 1,
          installment_total: 1,
          created_at: now,
          updated_at: now,
        });
      } else {
        const account = await ensureDefaultAccount(accountName);
        transactionsToInsert.push({
          id: generateUUID(),
          user_id: userId,
          account_id: account.id,
          destination_account_id: null,
          category_id: categoryId,
          type: txType,
          amount: absAmount,
          description,
          notes,
          transaction_date: parsedDate,
          is_paid: isPaid,
          is_fixed: false,
          recurrence_type: 'none',
          installment_group_id: null,
          installment_number: null,
          installment_total: null,
          created_at: now,
          updated_at: now,
        });

        if (isPaid) {
          const delta = txType === 'income' ? absAmount : -absAmount;
          balanceDeltas.set(
            account.id,
            (balanceDeltas.get(account.id) ?? 0) + delta
          );
        }
      }

      importedCount++;
    }

    for (const batch of chunkArray(transactionsToInsert, 200)) {
      const { error } = await supabase.from('transactions').insert(batch);
      throwIfError(error, 'pickAndImportMobillsCsv.insertTransactions');
    }

    for (const batch of chunkArray(cardTransactionsToInsert, 200)) {
      const { error } = await supabase
        .from('credit_card_transactions')
        .insert(batch);
      throwIfError(error, 'pickAndImportMobillsCsv.insertCardTransactions');
    }

    for (const [accountId, delta] of balanceDeltas.entries()) {
      if (!delta) continue;
      const { error: balanceError } = await supabase.rpc('adjust_account_balance', {
        p_account_id: accountId,
        p_delta: Number(delta.toFixed(2)),
      });
      throwIfError(balanceError, 'pickAndImportMobillsCsv.adjustBalance');
    }

    for (const invoiceId of affectedInvoices) {
      const items = await fetchAllPaginated<{ amount: number }>(
        (from, to) =>
          supabase
            .from('credit_card_transactions')
            .select('amount')
            .eq('user_id', userId)
            .eq('invoice_id', invoiceId)
            .order('id', { ascending: true })
            .range(from, to),
        'pickAndImportMobillsCsv.invoiceItems'
      );

      const total = items.reduce(
        (sum, item) => sum + Number(item.amount ?? 0),
        0
      );

      const { error: invoiceError } = await supabase
        .from('credit_card_invoices')
        .update({
          total_amount: Number(total.toFixed(2)),
          updated_at: now,
        })
        .eq('id', invoiceId)
        .eq('user_id', userId);
      throwIfError(invoiceError, 'pickAndImportMobillsCsv.updateInvoice');
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    try {
      await rollbackToSnapshot(userId, snapshot);
    } catch (rollbackError) {
      const rollbackDetail =
        rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
      throw new Error(
        `Falha ao importar o arquivo CSV e ao reverter os dados anteriores. Detalhe: ${detail} | ${rollbackDetail}`
      );
    }
    throw new Error(
      `Falha ao importar o arquivo CSV. Nenhum dado foi perdido e o estado anterior foi restaurado. Detalhe: ${detail}`
    );
  }

  return {
    importedCount,
    skippedCount,
    createdAccounts,
    createdCategories,
  };
};

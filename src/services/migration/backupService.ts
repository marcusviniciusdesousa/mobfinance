import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { BRAZILIAN_BANKS } from '@/constants/banks';
import {
  enqueueSync,
  generateUUID,
  initializeDatabase,
  normalizeHomeCardsConfig,
} from '@/database/sqlite';
import type {
  Account,
  Category,
  CategoryType,
  CreditCard,
  CreditCardInvoice,
  CreditCardTransaction,
  Goal,
  MonthlyBudget,
  Profile,
  SyncableTableName,
  Tag,
  Transaction,
} from '@/types/database';

export interface MobillsCsvImportSummary {
  totalRowsRead: number;
  importedTransactions: number;
  skippedDuplicates: number;
  createdAccounts: number;
  createdCategories: number;
  createdTags: number;
}

export interface BackupTransactionMetadata {
  transaction_id: string;
  tags_json: string;
  reminder_at: string | null;
  attachment_uri: string | null;
  attachment_name: string | null;
  updated_at: string;
}

export interface BackupSpendingGoalSetting {
  frequency: 'weekly' | 'daily';
  target_category_id: string | null;
  updated_at: string;
}

export interface FullBackupPayload {
  app: 'MobFinance';
  schema_version: number;
  exported_at: string;
  source_user_id: string;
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
    transaction_metadata?: BackupTransactionMetadata[];
    planning_spending_goal_settings?: BackupSpendingGoalSetting | null;
  };
}

export interface FullBackupRestoreSummary {
  accounts: number;
  categories: number;
  tags: number;
  creditCards: number;
  invoices: number;
  transactions: number;
  creditCardTransactions: number;
  budgets: number;
  goals: number;
}

const BACKUP_SCHEMA_VERSION = 2;

const CATEGORY_PALETTE = [
  '#5E35B1',
  '#26A69A',
  '#EF5350',
  '#FF7043',
  '#42A5F5',
  '#AB47BC',
  '#FFA726',
  '#66BB6A',
  '#26C6DA',
  '#8D6E63',
];

// ---------------------------------------------------------------------------
// Decodificação Base64 -> UTF-16LE / UTF-8 (compatível com Hermes sem Node Buffer)
// ---------------------------------------------------------------------------

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const byteLength = (len * 3) / 4 - padding;
  const bytes = new Uint8Array(byteLength);
  let byteIndex = 0;

  for (let i = 0; i < len; i += 4) {
    const c1 = BASE64_CHARS.indexOf(clean[i]);
    const c2 = BASE64_CHARS.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3]);

    const triplet = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;

    if (byteIndex < byteLength) bytes[byteIndex++] = (triplet >> 16) & 0xff;
    if (byteIndex < byteLength) bytes[byteIndex++] = (triplet >> 8) & 0xff;
    if (byteIndex < byteLength) bytes[byteIndex++] = triplet & 0xff;
  }

  return bytes;
}

function decodeCsvBytes(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';

  // Detecta BOM UTF-16LE (0xFF 0xFE) ou ausência de bytes nulos típicos de UTF-16LE
  const hasUtf16LeBom = bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe;
  let nullByteCount = 0;
  const sampleSize = Math.min(bytes.length, 200);
  for (let i = 1; i < sampleSize; i += 2) {
    if (bytes[i] === 0) nullByteCount++;
  }
  const isLikelyUtf16Le = hasUtf16LeBom || nullByteCount > sampleSize / 4;

  if (isLikelyUtf16Le) {
    const startOffset = hasUtf16LeBom ? 2 : 0;
    const chunks: string[] = [];
    for (let i = startOffset; i + 1 < bytes.length; i += 2) {
      const codeUnit = bytes[i] | (bytes[i + 1] << 8);
      chunks.push(String.fromCharCode(codeUnit));
    }
    return chunks.join('');
  }

  // Fallback UTF-8 (remove BOM UTF-8 se presente)
  const startOffset =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;

  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(bytes.subarray(startOffset));
  }

  let binary = '';
  for (let i = startOffset; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return decodeURIComponent(escape(binary));
}

// ---------------------------------------------------------------------------
// Parser CSV com suporte a campos entre aspas e separador ';'
// ---------------------------------------------------------------------------

function parseSemicolonCsvLine(line: string): string[] {
  const fields: string[] = [];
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
      continue;
    }

    if (ch === ';' && !inQuotes) {
      fields.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  fields.push(current.trim());
  return fields;
}

function parseBrazilianDateToIso(rawDate: string): string | null {
  const clean = rawDate.trim();
  const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(clean);
  if (brMatch) {
    const [, day, month, year] = brMatch;
    return `${year}-${month}-${day}`;
  }

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  return null;
}

function parseBrazilianAmount(rawAmount: string): number | null {
  const cleaned = rawAmount
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/\./g, '')
    .replace(',', '.');

  const value = Number.parseFloat(cleaned);
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

function inferBankPresetFromName(accountName: string): {
  presetId: string;
  color: string;
  icon: string;
  type: Account['type'];
} {
  const normalized = accountName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (normalized.includes('carteira') || normalized.includes('dinheiro')) {
    const wallet = BRAZILIAN_BANKS.find((b) => b.id === 'wallet_cash')!;
    return {
      presetId: wallet.id,
      color: wallet.primaryColor,
      icon: wallet.icon,
      type: 'wallet',
    };
  }

  const matched = BRAZILIAN_BANKS.find((bank) => {
    const bankNorm = bank.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return normalized.includes(bankNorm) || normalized.includes(bank.shortName.toLowerCase());
  });

  if (matched) {
    return {
      presetId: matched.id,
      color: matched.primaryColor,
      icon: matched.icon,
      type: matched.defaultAccountType,
    };
  }

  return {
    presetId: 'other_bank',
    color: '#5E35B1',
    icon: 'checking' === 'checking' ? 'landmark' : 'building',
    type: 'checking',
  };
}

// ---------------------------------------------------------------------------
// 1. Importação de CSV Histórico do Mobills (RN-04)
// ---------------------------------------------------------------------------

interface ParsedMobillsRow {
  date: string;
  description: string;
  signedAmount: number;
  accountName: string;
  categoryName: string;
  subcategoryName: string;
  tagsRaw: string;
}

export async function pickAndImportMobillsCsv(
  userId: string
): Promise<MobillsCsvImportSummary | null> {
  const pickerResult = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: false,
  });

  if (pickerResult.canceled || !pickerResult.assets?.[0]?.uri) {
    return null;
  }

  const fileUri = pickerResult.assets[0].uri;
  let bytes: Uint8Array;

  try {
    const pickedFile = new File(fileUri);
    bytes = await pickedFile.bytes();
  } catch {
    const base64Content = await FileSystem.readAsStringAsync(fileUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    bytes = base64ToBytes(base64Content);
  }

  const decodedText = decodeCsvBytes(bytes);

  return importMobillsCsvText(userId, decodedText);
}

export function importMobillsCsvText(
  userId: string,
  csvContent: string
): MobillsCsvImportSummary {
  const db = initializeDatabase();
  const lines = csvContent
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length <= 1) {
    throw new Error('O arquivo CSV está vazio ou não contém transações.');
  }

  const headerFields = parseSemicolonCsvLine(lines[0]).map((h) =>
    h
      .replace(/^\uFEFF/, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
  );

  const dateIdx = headerFields.findIndex((h) => h.includes('data'));
  const descIdx = headerFields.findIndex((h) => h.includes('descri'));
  const valIdx = headerFields.findIndex((h) => h.includes('valor'));
  const accIdx = headerFields.findIndex((h) => h.includes('conta'));
  const catIdx = headerFields.findIndex((h) => h === 'categoria');
  const subCatIdx = headerFields.findIndex((h) => h.includes('subcategoria'));
  const tagsIdx = headerFields.findIndex((h) => h.includes('tag'));

  if (dateIdx === -1 || valIdx === -1 || accIdx === -1) {
    throw new Error(
      'Cabeçalho inválido. Certifique-se de selecionar o relatório CSV exportado pelo Mobills.'
    );
  }

  const parsedRows: ParsedMobillsRow[] = [];
  const categoryDirections = new Map<string, Set<'income' | 'expense'>>();

  for (let i = 1; i < lines.length; i++) {
    const cols = parseSemicolonCsvLine(lines[i]);
    const date = parseBrazilianDateToIso(cols[dateIdx] ?? '');
    const signedAmount = parseBrazilianAmount(cols[valIdx] ?? '');
    const accountName = (cols[accIdx] ?? '').trim() || 'Conta Principal';

    if (!date || signedAmount === null || signedAmount === 0) {
      continue;
    }

    const description = (descIdx >= 0 ? cols[descIdx] : '')?.trim() || 'Lançamento Mobills';
    const categoryName = (catIdx >= 0 ? cols[catIdx] : '')?.trim() || 'Outros';
    const subcategoryName = (subCatIdx >= 0 ? cols[subCatIdx] : '')?.trim() || '';
    const tagsRaw = (tagsIdx >= 0 ? cols[tagsIdx] : '')?.trim() || '';

    const catKey = categoryName.toLowerCase();
    if (!categoryDirections.has(catKey)) {
      categoryDirections.set(catKey, new Set());
    }
    categoryDirections.get(catKey)!.add(signedAmount > 0 ? 'income' : 'expense');

    parsedRows.push({
      date,
      description,
      signedAmount,
      accountName,
      categoryName,
      subcategoryName,
      tagsRaw,
    });
  }

  if (parsedRows.length === 0) {
    throw new Error('Nenhuma transação válida foi encontrada no arquivo selecionado.');
  }

  const now = new Date().toISOString();
  let importedTransactions = 0;
  let skippedDuplicates = 0;
  let createdAccounts = 0;
  let createdCategories = 0;
  let createdTags = 0;

  db.withTransactionSync(() => {
    // 1. Carrega contas existentes
    const existingAccounts = db.getAllSync<{
      id: string;
      name: string;
      initial_balance: number;
    }>(`SELECT id, name, initial_balance FROM accounts WHERE user_id = ? AND sync_status != 'deleted'`, [
      userId,
    ]);

    const accountMap = new Map<string, string>();
    for (const acc of existingAccounts) {
      accountMap.set(acc.name.trim().toLowerCase(), acc.id);
    }

    // 2. Carrega categorias existentes
    const existingCategories = db.getAllSync<{
      id: string;
      name: string;
      type: CategoryType;
    }>(`SELECT id, name, type FROM categories WHERE user_id = ? AND sync_status != 'deleted'`, [
      userId,
    ]);

    const categoryMap = new Map<string, { id: string; type: CategoryType }>();
    for (const cat of existingCategories) {
      categoryMap.set(cat.name.trim().toLowerCase(), { id: cat.id, type: cat.type });
    }

    // 3. Carrega tags existentes
    const existingTags = db.getAllSync<{ id: string; name: string }>(
      `SELECT id, name FROM tags WHERE user_id = ? AND sync_status != 'deleted'`,
      [userId]
    );
    const tagMap = new Map<string, string>();
    for (const t of existingTags) {
      tagMap.set(t.name.trim().toLowerCase(), t.id);
    }

    // 4. Assinaturas existentes para evitar duplicidade ao reimportar
    const existingTx = db.getAllSync<{
      account_id: string;
      date: string;
      amount: number;
      description: string;
      type: string;
    }>(
      `SELECT account_id, date, amount, description, type FROM transactions WHERE user_id = ? AND sync_status != 'deleted'`,
      [userId]
    );

    const existingSignatures = new Map<string, number>();
    for (const tx of existingTx) {
      const sig = `${tx.account_id}|${tx.date}|${tx.type}|${Math.abs(tx.amount).toFixed(2)}|${tx.description.trim().toLowerCase()}`;
      existingSignatures.set(sig, (existingSignatures.get(sig) ?? 0) + 1);
    }

    const touchedAccountIds = new Set<string>();
    let colorCursor = existingCategories.length;

    for (const row of parsedRows) {
      // Garante Conta
      const accKey = row.accountName.toLowerCase();
      let accountId = accountMap.get(accKey);

      if (!accountId) {
        const preset = inferBankPresetFromName(row.accountName);
        accountId = generateUUID();
        const newAccount: Account = {
          id: accountId,
          user_id: userId,
          name: row.accountName,
          type: preset.type,
          bank_preset: preset.presetId,
          icon: preset.icon,
          color: preset.color,
          initial_balance: 0,
          current_balance: 0,
          include_in_total: true,
          is_archived: false,
          sync_status: 'pending',
          updated_at: now,
        };

        db.runSync(
          `INSERT INTO accounts (
             id, user_id, name, type, bank_preset, icon, color,
             initial_balance, current_balance, include_in_total, is_archived,
             sync_status, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newAccount.id,
            newAccount.user_id,
            newAccount.name,
            newAccount.type,
            newAccount.bank_preset,
            newAccount.icon,
            newAccount.color,
            0,
            0,
            1,
            0,
            'pending',
            now,
          ]
        );
        enqueueSync('accounts', newAccount.id, 'INSERT', newAccount);
        accountMap.set(accKey, accountId);
        createdAccounts++;
      }

      touchedAccountIds.add(accountId);

      // Garante Categoria (suportando categorias híbridas 'both')
      const catKey = row.categoryName.toLowerCase();
      const directions = categoryDirections.get(catKey);
      const inferredType: CategoryType =
        directions && directions.size > 1
          ? 'both'
          : row.signedAmount > 0
            ? 'income'
            : 'expense';

      let categoryEntry = categoryMap.get(catKey);
      if (!categoryEntry) {
        const catId = generateUUID();
        const color = CATEGORY_PALETTE[colorCursor % CATEGORY_PALETTE.length];
        colorCursor++;

        const newCategory: Category = {
          id: catId,
          user_id: userId,
          name: row.categoryName,
          type: inferredType,
          icon: 'tag',
          color,
          is_archived: false,
          sync_status: 'pending',
          updated_at: now,
        };

        db.runSync(
          `INSERT INTO categories (
             id, user_id, name, type, icon, color, is_archived, sync_status, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [catId, userId, row.categoryName, inferredType, 'tag', color, 0, 'pending', now]
        );
        enqueueSync('categories', catId, 'INSERT', newCategory);
        categoryEntry = { id: catId, type: inferredType };
        categoryMap.set(catKey, categoryEntry);
        createdCategories++;
      } else if (categoryEntry.type !== 'both' && categoryEntry.type !== inferredType) {
        categoryEntry.type = 'both';
        db.runSync(
          `UPDATE categories SET type = 'both', sync_status = 'pending', updated_at = ? WHERE id = ?`,
          [now, categoryEntry.id]
        );
      }

      // Garante Tags
      const tagNames = row.tagsRaw
        ? row.tagsRaw
            .split(/[,|]/)
            .map((t) => t.trim())
            .filter(Boolean)
        : [];

      for (const tagName of tagNames) {
        const tagKey = tagName.toLowerCase();
        if (!tagMap.has(tagKey)) {
          const tagId = generateUUID();
          const newTag: Tag = {
            id: tagId,
            user_id: userId,
            name: tagName,
            color: '#5E35B1',
            sync_status: 'pending',
            updated_at: now,
          };
          db.runSync(
            `INSERT INTO tags (id, user_id, name, color, sync_status, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [tagId, userId, tagName, '#5E35B1', 'pending', now]
          );
          enqueueSync('tags', tagId, 'INSERT', newTag);
          tagMap.set(tagKey, tagId);
          createdTags++;
        }
      }

      // Verifica duplicidade
      const txType: Transaction['type'] = row.signedAmount > 0 ? 'income' : 'expense';
      const absAmount = Math.abs(row.signedAmount);
      const signature = `${accountId}|${row.date}|${txType}|${absAmount.toFixed(2)}|${row.description.toLowerCase()}`;
      const existingCount = existingSignatures.get(signature) ?? 0;

      if (existingCount > 0) {
        existingSignatures.set(signature, existingCount - 1);
        skippedDuplicates++;
        continue;
      }

      const noteParts: string[] = [];
      if (row.subcategoryName) noteParts.push(`Subcategoria: ${row.subcategoryName}`);
      if (tagNames.length > 0) noteParts.push(`Tags: ${tagNames.join(', ')}`);

      const txId = generateUUID();
      const txRecord: Transaction = {
        id: txId,
        user_id: userId,
        account_id: accountId,
        destination_account_id: null,
        category_id: categoryEntry.id,
        invoice_id: null,
        type: txType,
        description: row.description,
        amount: absAmount,
        date: row.date,
        is_paid: true,
        is_recurring: false,
        recurrence_rule: null,
        recurrence_group_id: null,
        is_favorite: false,
        is_ignored: false,
        notes: noteParts.length > 0 ? noteParts.join(' • ') : null,
        sync_status: 'pending',
        updated_at: now,
      };

      db.runSync(
        `INSERT INTO transactions (
           id, user_id, account_id, destination_account_id, category_id, invoice_id,
           type, description, amount, date, is_paid, is_recurring, recurrence_rule,
           recurrence_group_id, is_favorite, is_ignored, notes, sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          txRecord.id,
          txRecord.user_id,
          txRecord.account_id,
          null,
          txRecord.category_id,
          null,
          txRecord.type,
          txRecord.description,
          txRecord.amount,
          txRecord.date,
          1,
          0,
          null,
          null,
          0,
          0,
          txRecord.notes,
          'pending',
          now,
        ]
      );

      enqueueSync('transactions', txRecord.id, 'INSERT', txRecord);
      importedTransactions++;
    }

    // Recalcula o saldo atual exato de cada conta afetada
    for (const accId of touchedAccountIds) {
      const accRow = db.getFirstSync<{
        id: string;
        user_id: string;
        name: string;
        type: Account['type'];
        bank_preset: string | null;
        icon: string;
        color: string;
        initial_balance: number;
        include_in_total: number;
        is_archived: number;
      }>(`SELECT * FROM accounts WHERE id = ?`, [accId]);

      if (!accRow) continue;

      const deltaRow = db.getFirstSync<{ net: number | null }>(
        `SELECT SUM(
           CASE
             WHEN type = 'income' AND is_paid = 1 THEN ABS(amount)
             WHEN type = 'expense' AND is_paid = 1 THEN -ABS(amount)
             WHEN type = 'adjustment' THEN amount
             ELSE 0
           END
         ) as net
         FROM transactions
         WHERE account_id = ? AND sync_status != 'deleted'`,
        [accId]
      );

      const newBalance =
        Math.round(((accRow.initial_balance ?? 0) + (deltaRow?.net ?? 0)) * 100) / 100;

      db.runSync(
        `UPDATE accounts SET current_balance = ?, sync_status = 'pending', updated_at = ? WHERE id = ?`,
        [newBalance, now, accId]
      );

      enqueueSync('accounts', accId, 'UPDATE', {
        id: accRow.id,
        user_id: accRow.user_id,
        name: accRow.name,
        type: accRow.type,
        bank_preset: accRow.bank_preset,
        icon: accRow.icon,
        color: accRow.color,
        initial_balance: accRow.initial_balance,
        current_balance: newBalance,
        include_in_total: Boolean(accRow.include_in_total),
        is_archived: Boolean(accRow.is_archived),
        updated_at: now,
      });
    }

    // Define automaticamente a primeira conta como Conta Padrão se o perfil ainda não tiver uma
    if (accountMap.size > 0) {
      const profileRow = db.getFirstSync<Record<string, unknown>>(
        `SELECT * FROM profiles WHERE id = ?`,
        [userId]
      );
      if (profileRow && !profileRow.default_account_id) {
        const firstAccountId = Array.from(accountMap.values())[0];
        db.runSync(
          `UPDATE profiles SET default_account_id = ?, sync_status = 'pending', updated_at = ? WHERE id = ?`,
          [firstAccountId, now, userId]
        );
        enqueueSync('profiles', userId, 'UPDATE', {
          ...profileRow,
          default_account_id: firstAccountId,
          biometric_enabled: Boolean(profileRow.biometric_enabled),
          updated_at: now,
        });
      }
    }
  });

  return {
    totalRowsRead: parsedRows.length,
    importedTransactions,
    skippedDuplicates,
    createdAccounts,
    createdCategories,
    createdTags,
  };
}

// ---------------------------------------------------------------------------
// 2. Exportação de Backup Completo (RN-05 / RNF-06)
// ---------------------------------------------------------------------------

export function buildFullBackupPayload(userId: string): FullBackupPayload {
  const db = initializeDatabase();

  const rawProfile = db.getFirstSync<Record<string, unknown>>(
    `SELECT * FROM profiles WHERE id = ?`,
    [userId]
  );

  const profile: Profile | null = rawProfile
    ? {
        id: String(rawProfile.id),
        email: String(rawProfile.email),
        full_name: rawProfile.full_name ? String(rawProfile.full_name) : null,
        default_account_id: rawProfile.default_account_id
          ? String(rawProfile.default_account_id)
          : null,
        planning_cc_mode:
          rawProfile.planning_cc_mode === 'purchase_date' ? 'purchase_date' : 'due_date',
        biometric_enabled: Boolean(rawProfile.biometric_enabled),
        theme_mode: (rawProfile.theme_mode as Profile['theme_mode']) ?? 'system',
        home_cards_config: normalizeHomeCardsConfig(rawProfile.home_cards_config),
        sync_status: 'synced',
        updated_at: String(rawProfile.updated_at),
      }
    : null;

  const accounts = db
    .getAllSync<Record<string, unknown>>(
      `SELECT * FROM accounts WHERE user_id = ? AND sync_status != 'deleted'`,
      [userId]
    )
    .map((r) => ({
      ...(r as unknown as Account),
      include_in_total: Boolean(r.include_in_total),
      is_archived: Boolean(r.is_archived),
    }));

  const categories = db
    .getAllSync<Record<string, unknown>>(
      `SELECT * FROM categories WHERE user_id = ? AND sync_status != 'deleted'`,
      [userId]
    )
    .map((r) => ({
      ...(r as unknown as Category),
      is_archived: Boolean(r.is_archived),
    }));

  const tags = db.getAllSync<Tag>(
    `SELECT * FROM tags WHERE user_id = ? AND sync_status != 'deleted'`,
    [userId]
  );

  const creditCards = db
    .getAllSync<Record<string, unknown>>(
      `SELECT * FROM credit_cards WHERE user_id = ? AND sync_status != 'deleted'`,
      [userId]
    )
    .map((r) => ({
      ...(r as unknown as CreditCard),
      is_archived: Boolean(r.is_archived),
    }));

  const creditCardInvoices = db.getAllSync<CreditCardInvoice>(
    `SELECT * FROM credit_card_invoices WHERE user_id = ? AND sync_status != 'deleted'`,
    [userId]
  );

  const transactions = db
    .getAllSync<Record<string, unknown>>(
      `SELECT * FROM transactions WHERE user_id = ? AND sync_status != 'deleted'`,
      [userId]
    )
    .map((r) => ({
      ...(r as unknown as Transaction),
      is_paid: Boolean(r.is_paid),
      is_recurring: Boolean(r.is_recurring),
      is_favorite: Boolean(r.is_favorite),
      is_ignored: Boolean(r.is_ignored),
    }));

  const creditCardTransactions = db
    .getAllSync<Record<string, unknown>>(
      `SELECT * FROM credit_card_transactions WHERE user_id = ? AND sync_status != 'deleted'`,
      [userId]
    )
    .map((r) => ({
      ...(r as unknown as CreditCardTransaction),
      is_ignored: Boolean(r.is_ignored),
    }));

  const monthlyBudgets = db.getAllSync<MonthlyBudget>(
    `SELECT * FROM monthly_budgets WHERE user_id = ? AND sync_status != 'deleted'`,
    [userId]
  );

  const goals = db
    .getAllSync<Record<string, unknown>>(
      `SELECT * FROM goals WHERE user_id = ? AND sync_status != 'deleted'`,
      [userId]
    )
    .map((r) => ({
      ...(r as unknown as Goal),
      is_completed: Boolean(r.is_completed),
    }));

  const transactionMetadata = db.getAllSync<BackupTransactionMetadata>(
    `SELECT transaction_id, tags_json, reminder_at, attachment_uri, attachment_name, updated_at
     FROM transaction_metadata
     WHERE user_id = ?`,
    [userId]
  );

  const spendingGoalSetting =
    db.getFirstSync<BackupSpendingGoalSetting>(
      `SELECT frequency, target_category_id, updated_at
       FROM planning_spending_goal_settings
       WHERE user_id = ?`,
      [userId]
    ) ?? null;

  return {
    app: 'MobFinance',
    schema_version: BACKUP_SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    source_user_id: userId,
    data: {
      profile,
      accounts,
      categories,
      tags,
      credit_cards: creditCards,
      credit_card_invoices: creditCardInvoices,
      transactions,
      credit_card_transactions: creditCardTransactions,
      monthly_budgets: monthlyBudgets,
      goals,
      transaction_metadata: transactionMetadata,
      planning_spending_goal_settings: spendingGoalSetting,
    },
  };
}

export async function exportFullBackupFile(userId: string): Promise<string> {
  const payload = buildFullBackupPayload(userId);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `MobFinance_Backup_${dateStamp}.json`;
  const targetUri = `${FileSystem.cacheDirectory}${fileName}`;

  await FileSystem.writeAsStringAsync(targetUri, JSON.stringify(payload, null, 2), {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(targetUri, {
      mimeType: 'application/json',
      dialogTitle: 'Exportar Backup Completo do MobFinance',
      UTI: 'public.json',
    });
  }

  return targetUri;
}

// ---------------------------------------------------------------------------
// 3. Restauração de Backup Completo (RN-05 / RNF-06)
// ---------------------------------------------------------------------------

export async function pickAndRestoreFullBackup(
  currentUserId: string
): Promise<FullBackupRestoreSummary | null> {
  const pickerResult = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: false,
  });

  if (pickerResult.canceled || !pickerResult.assets?.[0]?.uri) {
    return null;
  }

  const fileUri = pickerResult.assets[0].uri;
  let rawJson: string;

  try {
    const pickedFile = new File(fileUri);
    rawJson = await pickedFile.text();
  } catch {
    rawJson = await FileSystem.readAsStringAsync(fileUri, {
      encoding: FileSystem.EncodingType.UTF8,
    });
  }

  return restoreFullBackupJson(currentUserId, rawJson);
}

export function restoreFullBackupJson(
  currentUserId: string,
  rawJson: string
): FullBackupRestoreSummary {
  let parsed: FullBackupPayload;
  try {
    parsed = JSON.parse(rawJson) as FullBackupPayload;
  } catch {
    throw new Error('O arquivo selecionado não é um JSON válido.');
  }

  if (
    parsed?.app !== 'MobFinance' ||
    typeof parsed.schema_version !== 'number' ||
    parsed.schema_version > BACKUP_SCHEMA_VERSION ||
    !parsed.data ||
    !Array.isArray(parsed.data.accounts) ||
    !Array.isArray(parsed.data.transactions)
  ) {
    throw new Error(
      'Arquivo incompatível ou versão de schema não suportada pelo MobFinance.'
    );
  }

  const db = initializeDatabase();
  const now = new Date().toISOString();
  const { data } = parsed;

  const queueAfterCommit: {
    table: SyncableTableName;
    id: string;
    record: Record<string, unknown>;
  }[] = [];

  db.withTransactionSync(() => {
    // 1. Contas
    for (const acc of data.accounts ?? []) {
      const record: Account = {
        ...acc,
        user_id: currentUserId,
        include_in_total: Boolean(acc.include_in_total),
        is_archived: Boolean(acc.is_archived),
        sync_status: 'pending',
        updated_at: now,
      };
      db.runSync(
        `INSERT INTO accounts (
           id, user_id, name, type, bank_preset, icon, color,
           initial_balance, current_balance, include_in_total, is_archived,
           sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           name = excluded.name,
           type = excluded.type,
           bank_preset = excluded.bank_preset,
           icon = excluded.icon,
           color = excluded.color,
           initial_balance = excluded.initial_balance,
           current_balance = excluded.current_balance,
           include_in_total = excluded.include_in_total,
           is_archived = excluded.is_archived,
           sync_status = 'pending',
           updated_at = excluded.updated_at`,
        [
          record.id,
          record.user_id,
          record.name,
          record.type,
          record.bank_preset,
          record.icon,
          record.color,
          record.initial_balance,
          record.current_balance,
          record.include_in_total ? 1 : 0,
          record.is_archived ? 1 : 0,
          now,
        ]
      );
      queueAfterCommit.push({
        table: 'accounts',
        id: record.id,
        record: record as unknown as Record<string, unknown>,
      });
    }

    // 2. Categorias
    for (const cat of data.categories ?? []) {
      const record: Category = {
        ...cat,
        user_id: currentUserId,
        is_archived: Boolean(cat.is_archived),
        sync_status: 'pending',
        updated_at: now,
      };
      db.runSync(
        `INSERT INTO categories (
           id, user_id, name, type, icon, color, is_archived, sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           name = excluded.name,
           type = excluded.type,
           icon = excluded.icon,
           color = excluded.color,
           is_archived = excluded.is_archived,
           sync_status = 'pending',
           updated_at = excluded.updated_at`,
        [
          record.id,
          record.user_id,
          record.name,
          record.type,
          record.icon,
          record.color,
          record.is_archived ? 1 : 0,
          now,
        ]
      );
      queueAfterCommit.push({
        table: 'categories',
        id: record.id,
        record: record as unknown as Record<string, unknown>,
      });
    }

    // 3. Tags
    for (const tag of data.tags ?? []) {
      const record: Tag = {
        ...tag,
        user_id: currentUserId,
        sync_status: 'pending',
        updated_at: now,
      };
      db.runSync(
        `INSERT INTO tags (id, user_id, name, color, sync_status, updated_at)
         VALUES (?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           name = excluded.name,
           color = excluded.color,
           sync_status = 'pending',
           updated_at = excluded.updated_at`,
        [record.id, record.user_id, record.name, record.color, now]
      );
      queueAfterCommit.push({
        table: 'tags',
        id: record.id,
        record: record as unknown as Record<string, unknown>,
      });
    }

    // 4. Cartões de Crédito
    for (const card of data.credit_cards ?? []) {
      const record: CreditCard = {
        ...card,
        user_id: currentUserId,
        is_archived: Boolean(card.is_archived),
        sync_status: 'pending',
        updated_at: now,
      };
      db.runSync(
        `INSERT INTO credit_cards (
           id, user_id, name, brand_preset, icon, color, credit_limit,
           closing_day, due_day, default_payment_account_id, is_archived,
           sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           name = excluded.name,
           brand_preset = excluded.brand_preset,
           icon = excluded.icon,
           color = excluded.color,
           credit_limit = excluded.credit_limit,
           closing_day = excluded.closing_day,
           due_day = excluded.due_day,
           default_payment_account_id = excluded.default_payment_account_id,
           is_archived = excluded.is_archived,
           sync_status = 'pending',
           updated_at = excluded.updated_at`,
        [
          record.id,
          record.user_id,
          record.name,
          record.brand_preset,
          record.icon,
          record.color,
          record.credit_limit,
          record.closing_day,
          record.due_day,
          record.default_payment_account_id,
          record.is_archived ? 1 : 0,
          now,
        ]
      );
      queueAfterCommit.push({
        table: 'credit_cards',
        id: record.id,
        record: record as unknown as Record<string, unknown>,
      });
    }

    // 5. Faturas de Cartão
    for (const inv of data.credit_card_invoices ?? []) {
      const record: CreditCardInvoice = {
        ...inv,
        user_id: currentUserId,
        sync_status: 'pending',
        updated_at: now,
      };
      db.runSync(
        `INSERT INTO credit_card_invoices (
           id, user_id, credit_card_id, reference_month, closing_date, due_date,
           total_amount, paid_amount, status, paid_at, paid_account_id, sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           credit_card_id = excluded.credit_card_id,
           reference_month = excluded.reference_month,
           closing_date = excluded.closing_date,
           due_date = excluded.due_date,
           total_amount = excluded.total_amount,
           paid_amount = excluded.paid_amount,
           status = excluded.status,
           paid_at = excluded.paid_at,
           paid_account_id = excluded.paid_account_id,
           sync_status = 'pending',
           updated_at = excluded.updated_at`,
        [
          record.id,
          record.user_id,
          record.credit_card_id,
          record.reference_month,
          record.closing_date,
          record.due_date,
          record.total_amount,
          record.paid_amount,
          record.status,
          record.paid_at,
          record.paid_account_id ?? null,
          now,
        ]
      );
      queueAfterCommit.push({
        table: 'credit_card_invoices',
        id: record.id,
        record: record as unknown as Record<string, unknown>,
      });
    }

    // 6. Transações em Conta
    for (const tx of data.transactions ?? []) {
      const record: Transaction = {
        ...tx,
        user_id: currentUserId,
        is_paid: Boolean(tx.is_paid),
        is_recurring: Boolean(tx.is_recurring),
        is_favorite: Boolean(tx.is_favorite),
        is_ignored: Boolean(tx.is_ignored),
        sync_status: 'pending',
        updated_at: now,
      };
      db.runSync(
        `INSERT INTO transactions (
           id, user_id, account_id, destination_account_id, category_id, invoice_id,
           type, description, amount, date, is_paid, is_recurring, recurrence_rule,
           recurrence_group_id, is_favorite, is_ignored, notes, sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           account_id = excluded.account_id,
           destination_account_id = excluded.destination_account_id,
           category_id = excluded.category_id,
           invoice_id = excluded.invoice_id,
           type = excluded.type,
           description = excluded.description,
           amount = excluded.amount,
           date = excluded.date,
           is_paid = excluded.is_paid,
           is_recurring = excluded.is_recurring,
           recurrence_rule = excluded.recurrence_rule,
           recurrence_group_id = excluded.recurrence_group_id,
           is_favorite = excluded.is_favorite,
           is_ignored = excluded.is_ignored,
           notes = excluded.notes,
           sync_status = 'pending',
           updated_at = excluded.updated_at`,
        [
          record.id,
          record.user_id,
          record.account_id,
          record.destination_account_id,
          record.category_id,
          record.invoice_id,
          record.type,
          record.description,
          record.amount,
          record.date,
          record.is_paid ? 1 : 0,
          record.is_recurring ? 1 : 0,
          record.recurrence_rule,
          record.recurrence_group_id,
          record.is_favorite ? 1 : 0,
          record.is_ignored ? 1 : 0,
          record.notes,
          now,
        ]
      );
      queueAfterCommit.push({
        table: 'transactions',
        id: record.id,
        record: record as unknown as Record<string, unknown>,
      });
    }

    // 7. Lançamentos de Cartão
    for (const cctx of data.credit_card_transactions ?? []) {
      const record: CreditCardTransaction = {
        ...cctx,
        user_id: currentUserId,
        is_ignored: Boolean(cctx.is_ignored),
        sync_status: 'pending',
        updated_at: now,
      };
      db.runSync(
        `INSERT INTO credit_card_transactions (
           id, user_id, credit_card_id, invoice_id, category_id, description,
           amount, purchase_date, installment_current, installment_total,
           installment_group_id, type, is_ignored, sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           credit_card_id = excluded.credit_card_id,
           invoice_id = excluded.invoice_id,
           category_id = excluded.category_id,
           description = excluded.description,
           amount = excluded.amount,
           purchase_date = excluded.purchase_date,
           installment_current = excluded.installment_current,
           installment_total = excluded.installment_total,
           installment_group_id = excluded.installment_group_id,
           type = excluded.type,
           is_ignored = excluded.is_ignored,
           sync_status = 'pending',
           updated_at = excluded.updated_at`,
        [
          record.id,
          record.user_id,
          record.credit_card_id,
          record.invoice_id,
          record.category_id,
          record.description,
          record.amount,
          record.purchase_date,
          record.installment_current,
          record.installment_total,
          record.installment_group_id,
          record.type,
          record.is_ignored ? 1 : 0,
          now,
        ]
      );
      queueAfterCommit.push({
        table: 'credit_card_transactions',
        id: record.id,
        record: record as unknown as Record<string, unknown>,
      });
    }

    // 8. Planejamento Mensal
    for (const budget of data.monthly_budgets ?? []) {
      const record: MonthlyBudget = {
        ...budget,
        user_id: currentUserId,
        sync_status: 'pending',
        updated_at: now,
      };
      db.runSync(
        `INSERT INTO monthly_budgets (
           id, user_id, reference_month, category_id, planned_amount, sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           reference_month = excluded.reference_month,
           category_id = excluded.category_id,
           planned_amount = excluded.planned_amount,
           sync_status = 'pending',
           updated_at = excluded.updated_at`,
        [
          record.id,
          record.user_id,
          record.reference_month,
          record.category_id,
          record.planned_amount,
          now,
        ]
      );
      queueAfterCommit.push({
        table: 'monthly_budgets',
        id: record.id,
        record: record as unknown as Record<string, unknown>,
      });
    }

    // 9. Objetivos
    for (const goal of data.goals ?? []) {
      const record: Goal = {
        ...goal,
        user_id: currentUserId,
        is_completed: Boolean(goal.is_completed),
        sync_status: 'pending',
        updated_at: now,
      };
      db.runSync(
        `INSERT INTO goals (
           id, user_id, name, target_amount, current_amount, deadline,
           icon, color, is_completed, sync_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           name = excluded.name,
           target_amount = excluded.target_amount,
           current_amount = excluded.current_amount,
           deadline = excluded.deadline,
           icon = excluded.icon,
           color = excluded.color,
           is_completed = excluded.is_completed,
           sync_status = 'pending',
           updated_at = excluded.updated_at`,
        [
          record.id,
          record.user_id,
          record.name,
          record.target_amount,
          record.current_amount,
          record.deadline,
          record.icon,
          record.color,
          record.is_completed ? 1 : 0,
          now,
        ]
      );
      queueAfterCommit.push({
        table: 'goals',
        id: record.id,
        record: record as unknown as Record<string, unknown>,
      });
    }

    // 10. Preferências do Perfil (preservando email do usuário atual)
    if (data.profile) {
      const safeHomeCards = normalizeHomeCardsConfig(data.profile.home_cards_config);
      db.runSync(
        `UPDATE profiles SET
           default_account_id = COALESCE(?, default_account_id),
           planning_cc_mode = ?,
           theme_mode = ?,
           home_cards_config = ?,
           sync_status = 'pending',
           updated_at = ?
         WHERE id = ?`,
        [
          data.profile.default_account_id,
          data.profile.planning_cc_mode ?? 'due_date',
          data.profile.theme_mode ?? 'system',
          JSON.stringify(safeHomeCards),
          now,
          currentUserId,
        ]
      );
    }

    // 11. Metadados locais das transações (tags, lembretes e anexos)
    for (const meta of data.transaction_metadata ?? []) {
      if (!meta?.transaction_id) continue;
      db.runSync(
        `INSERT INTO transaction_metadata (
           transaction_id, user_id, tags_json, reminder_at, attachment_uri, attachment_name, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(transaction_id, user_id) DO UPDATE SET
           tags_json = excluded.tags_json,
           reminder_at = excluded.reminder_at,
           attachment_uri = excluded.attachment_uri,
           attachment_name = excluded.attachment_name,
           updated_at = excluded.updated_at`,
        [
          meta.transaction_id,
          currentUserId,
          meta.tags_json ?? '[]',
          meta.reminder_at ?? null,
          meta.attachment_uri ?? null,
          meta.attachment_name ?? null,
          now,
        ]
      );
    }

    // 12. Configuração local de meta de gastos semanal/diária
    if (data.planning_spending_goal_settings) {
      const freq =
        data.planning_spending_goal_settings.frequency === 'daily' ? 'daily' : 'weekly';
      db.runSync(
        `INSERT INTO planning_spending_goal_settings (
           user_id, frequency, target_category_id, updated_at
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           frequency = excluded.frequency,
           target_category_id = excluded.target_category_id,
           updated_at = excluded.updated_at`,
        [
          currentUserId,
          freq,
          data.planning_spending_goal_settings.target_category_id ?? null,
          now,
        ]
      );
    }

    // Enfileira tudo na sync_queue na ordem de dependência relacional
    for (const item of queueAfterCommit) {
      enqueueSync(item.table, item.id, 'INSERT', item.record);
    }
  });

  return {
    accounts: data.accounts?.length ?? 0,
    categories: data.categories?.length ?? 0,
    tags: data.tags?.length ?? 0,
    creditCards: data.credit_cards?.length ?? 0,
    invoices: data.credit_card_invoices?.length ?? 0,
    transactions: data.transactions?.length ?? 0,
    creditCardTransactions: data.credit_card_transactions?.length ?? 0,
    budgets: data.monthly_budgets?.length ?? 0,
    goals: data.goals?.length ?? 0,
  };
}
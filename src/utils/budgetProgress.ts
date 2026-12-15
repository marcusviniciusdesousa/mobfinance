import type { MonthlyBudgetWithProgress } from '@/services/supabaseRepository';
import type { Transaction } from '@/types/database';

export interface BudgetCategoryProgress {
  budget: { id: string };
  category: { id: string; name: string; color: string; icon: string };
  limitAmount: number;
  paidAmount: number;
  plannedOrPendingAmount: number;
  totalSpent: number;
  remaining: number;
  percentage: number;
}

export interface MonthlyBudgetsWithProgress {
  budgets: BudgetCategoryProgress[];
  totalLimit: number;
  totalPaid: number;
  totalPending: number;
  totalSpent: number;
  totalRemaining: number;
  percentage: number;
  dailyAvailable: number;
}

function getYearMonth(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function addMonthsToMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.slice(0, 7).split('-').map(Number);
  const zeroBased = y * 12 + (m - 1) + delta;
  const targetYear = Math.floor(zeroBased / 12);
  const targetMonth = ((zeroBased % 12) + 12) % 12;
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}`;
}

export function getEffectiveInstallmentAmount(item: {
  amount: number;
  installment_total?: number | null;
  installment_group_id?: string | null;
}): number {
  const rawAmount = Number(item.amount ?? 0);
  const totalInstallments = Number(item.installment_total ?? 1);
  if (totalInstallments > 1 && !item.installment_group_id) {
    return Number((rawAmount / totalInstallments).toFixed(2));
  }
  return rawAmount;
}

export function resolveCardTransactionEffectiveMonthKey(
  item: {
    purchase_date: string;
    is_fixed?: boolean | null;
    installment_number?: number | null;
    installment_total?: number | null;
    invoice_reference_month?: string | null;
  },
  cardClosingDay?: number | null
): string {
  const basePurchaseMonth = String(item.purchase_date ?? '').slice(0, 7);
  if (!basePurchaseMonth || basePurchaseMonth.length < 7) {
    return '';
  }

  const totalInstallments = Number(item.installment_total ?? 1);
  if (!item.is_fixed && totalInstallments > 1) {
    const offset = Math.max(0, Number(item.installment_number ?? 1) - 1);
    return addMonthsToMonthKey(basePurchaseMonth, offset);
  }

  if (item.is_fixed && item.invoice_reference_month) {
    const [py, pm, pd] = item.purchase_date.split('-').map(Number);
    const closingDay = Number(cardClosingDay ?? 1);
    const purchaseBaseRef =
      pd >= closingDay
        ? addMonthsToMonthKey(`${py}-${String(pm).padStart(2, '0')}`, 1)
        : `${py}-${String(pm).padStart(2, '0')}`;
    const invoiceRefMonth = String(item.invoice_reference_month).slice(0, 7);
    const [by, bm] = purchaseBaseRef.split('-').map(Number);
    const [iy, im] = invoiceRefMonth.split('-').map(Number);
    const delta = (iy - by) * 12 + (im - bm);
    if (delta > 0) {
      return addMonthsToMonthKey(basePurchaseMonth, delta);
    }
  }

  return basePurchaseMonth;
}

export function buildBudgetProgress(
  items: MonthlyBudgetWithProgress[],
  monthTransactions: Transaction[],
  yearMonth: string
): MonthlyBudgetsWithProgress {
  const paidByCategory = new Map<string, number>();
  for (const transaction of monthTransactions) {
    if (transaction.type !== 'expense' || !transaction.is_paid || !transaction.category_id) continue;
    paidByCategory.set(
      transaction.category_id,
      (paidByCategory.get(transaction.category_id) ?? 0) +
        Math.abs(getEffectiveInstallmentAmount(transaction))
    );
  }

  const budgets: BudgetCategoryProgress[] = items.map((item) => {
    const limitAmount = Number(item.planned_amount ?? 0);
    const totalSpent = Number(item.spent_amount ?? 0);
    const paidAmount = Math.min(paidByCategory.get(item.category_id) ?? 0, totalSpent);
    return {
      budget: { id: item.id },
      category: {
        id: item.category_id,
        name: item.category_name,
        color: item.category_color,
        icon: item.category_icon,
      },
      limitAmount,
      paidAmount,
      plannedOrPendingAmount: totalSpent - paidAmount,
      totalSpent,
      remaining: limitAmount - totalSpent,
      percentage: limitAmount > 0 ? (totalSpent / limitAmount) * 100 : 0,
    };
  });

  const totalLimit = budgets.reduce((sum, item) => sum + item.limitAmount, 0);
  const totalPaid = budgets.reduce((sum, item) => sum + item.paidAmount, 0);
  const totalPending = budgets.reduce((sum, item) => sum + item.plannedOrPendingAmount, 0);
  const totalSpent = totalPaid + totalPending;
  const totalRemaining = totalLimit - totalSpent;
  const [year, month] = yearMonth.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const now = new Date();
  const currentYearMonth = getYearMonth(now);
  const remainingDays =
    yearMonth === currentYearMonth
      ? daysInMonth - now.getDate() + 1
      : yearMonth > currentYearMonth
        ? daysInMonth
        : 0;

  return {
    budgets,
    totalLimit,
    totalPaid,
    totalPending,
    totalSpent,
    totalRemaining,
    percentage: totalLimit > 0 ? (totalSpent / totalLimit) * 100 : 0,
    dailyAvailable: remainingDays > 0 ? totalRemaining / remainingDays : 0,
  };
}
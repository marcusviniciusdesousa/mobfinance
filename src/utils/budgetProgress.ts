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
      (paidByCategory.get(transaction.category_id) ?? 0) + Math.abs(transaction.amount)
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

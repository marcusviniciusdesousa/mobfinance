export type SpendingGoalFrequency = 'weekly' | 'daily';

// -----------------------------------------------------------------------------
// Meta de gastos do planejamento persistida na tabela `goals` do Supabase.
// A frequência e a categoria-alvo são serializadas em `goals.description`.
// -----------------------------------------------------------------------------

export const PLANNING_SPENDING_GOAL_ICON = 'planning-spending-goal';
export const PLANNING_SPENDING_GOAL_NAME = 'Meta de gastos do planejamento';

export interface PlanningSpendingGoalConfig {
  enabled: boolean;
  amount: number;
  frequency: SpendingGoalFrequency;
  targetCategoryId: string | null;
}

export function createPlanningSpendingGoal(
  enabled: boolean,
  amount: number,
  frequency: SpendingGoalFrequency = 'weekly',
  targetCategoryId: string | null = null
): PlanningSpendingGoalConfig {
  const safeAmount = Number.isFinite(Number(amount)) ? Math.max(0, Number(amount)) : 0;
  return {
    enabled: Boolean(enabled),
    amount: safeAmount,
    frequency: frequency === 'daily' ? 'daily' : 'weekly',
    targetCategoryId: targetCategoryId || null,
  };
}

export function serializePlanningSpendingGoalNotes(
  config: PlanningSpendingGoalConfig
): string {
  return JSON.stringify({
    v: 1,
    frequency: config.frequency,
    targetCategoryId: config.targetCategoryId,
  });
}

export function parsePlanningSpendingGoalNotes(
  notes: string | null | undefined,
  amount: number,
  enabled: boolean
): PlanningSpendingGoalConfig {
  let frequency: SpendingGoalFrequency = 'weekly';
  let targetCategoryId: string | null = null;

  if (notes) {
    try {
      const parsed = JSON.parse(notes) as {
        frequency?: unknown;
        targetCategoryId?: unknown;
      };
      if (parsed.frequency === 'daily') frequency = 'daily';
      if (typeof parsed.targetCategoryId === 'string' && parsed.targetCategoryId) {
        targetCategoryId = parsed.targetCategoryId;
      }
    } catch {
      // Notas fora do formato esperado: mantém os valores padrão.
    }
  }

  return createPlanningSpendingGoal(enabled, amount, frequency, targetCategoryId);
}

export function isPlanningSpendingGoalRecord(goal: {
  icon?: string | null;
}): boolean {
  return goal.icon === PLANNING_SPENDING_GOAL_ICON;
}

export interface SpendingGoalAllowance {
  daysInMonth: number;
  weeksInMonth: number;
  remainingDays: number;
  remainingWeeks: number;
  remainingBudget: number;
  plannedPerWeek: number;
  availablePerWeek: number;
  availablePerDay: number;
  availableAmount: number;
}

export interface CalendarWeekBreakdown {
  weekNumber: number;
  rangeLabel: string;
  daysCount: number;
  plannedAmount: number;
  spentAmount: number;
  availableAmount: number;
  isCurrentWeek: boolean;
}

const WEEKDAY_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function getDayAmount(dailyExpensesMap: Record<string, number>, day: number): number {
  let total = 0;
  for (const [key, value] of Object.entries(dailyExpensesMap)) {
    const match = /(?:^|-)(\d{1,2})$/.exec(key);
    const keyDay = match ? Number(match[1]) : Number(key);
    if (keyDay === day && Number.isFinite(value)) total += value;
  }
  return total;
}

export function buildMonthlyCalendarWeeks(
  yearMonth: string,
  budgetTarget: number,
  dailyExpensesMap: Record<string, number>,
  today = new Date()
): CalendarWeekBreakdown[] {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) throw new Error('O mês da meta deve estar no formato AAAA-MM.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) throw new Error('O mês da meta informado não é válido.');

  const daysInMonth = new Date(year, month, 0).getDate();
  const dailyAllowance = budgetTarget / daysInMonth;
  const isCurrentMonth =
    today.getFullYear() === year && today.getMonth() + 1 === month;
  const isFutureMonth =
    year > today.getFullYear() ||
    (year === today.getFullYear() && month > today.getMonth() + 1);
  const todayDay = today.getDate();
  const weeks: CalendarWeekBreakdown[] = [];
  let startDay = 1;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const weekday = new Date(year, month - 1, day).getDay();
    if (weekday !== 6 && day !== daysInMonth) continue;

    const endDay = day;
    const daysCount = endDay - startDay + 1;
    let spentAmount = 0;
    for (let spentDay = startDay; spentDay <= endDay; spentDay += 1) {
      spentAmount += getDayAmount(dailyExpensesMap, spentDay);
    }
    const plannedAmount = dailyAllowance * daysCount;
    const startWeekday = WEEKDAY_SHORT_PT[new Date(year, month - 1, startDay).getDay()];
    const endWeekday = WEEKDAY_SHORT_PT[new Date(year, month - 1, endDay).getDay()];
    const rangeLabel =
      startDay === endDay
        ? `${startWeekday} (${startDay})`
        : startWeekday === endWeekday
          ? `${startWeekday} (${startDay}–${endDay})`
          : `${startWeekday} a ${endWeekday} (${startDay}–${endDay})`;

    weeks.push({
      weekNumber: weeks.length + 1,
      rangeLabel,
      daysCount,
      plannedAmount,
      spentAmount,
      availableAmount: plannedAmount - spentAmount,
      isCurrentWeek: isFutureMonth
        ? weeks.length === 0
        : isCurrentMonth
          ? todayDay >= startDay && todayDay <= endDay
          : false,
    });
    startDay = day + 1;
  }

  return weeks;
}

export function calculateSpendingGoalAllowance(
  yearMonth: string,
  budgetTarget: number,
  spentTarget: number,
  frequency: SpendingGoalFrequency,
  today = new Date()
): SpendingGoalAllowance {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) throw new Error('O mês da meta deve estar no formato AAAA-MM.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) throw new Error('O mês da meta informado não é válido.');

  const daysInMonth = new Date(year, month, 0).getDate();
  const weeksInMonth = Math.ceil(daysInMonth / 7);
  const isSelectedMonthCurrent =
    year === today.getFullYear() && month === today.getMonth() + 1;
  const isSelectedMonthFuture =
    year > today.getFullYear() ||
    (year === today.getFullYear() && month > today.getMonth() + 1);
  const remainingDays = isSelectedMonthCurrent
    ? Math.max(1, daysInMonth - today.getDate() + 1)
    : isSelectedMonthFuture
      ? daysInMonth
      : 1;
  const remainingWeeks = Math.max(1, Math.ceil(remainingDays / 7));
  const remainingBudget = Math.max(0, budgetTarget - spentTarget);
  const plannedPerWeek = budgetTarget / weeksInMonth;
  const availablePerWeek = remainingBudget / remainingWeeks;
  const availablePerDay = remainingBudget / Math.max(1, remainingDays);

  return {
    daysInMonth,
    weeksInMonth,
    remainingDays,
    remainingWeeks,
    remainingBudget,
    plannedPerWeek,
    availablePerWeek,
    availablePerDay,
    availableAmount: frequency === 'weekly' ? availablePerWeek : availablePerDay,
  };
}

export type SpendingGoalFrequency = 'weekly' | 'daily';
export type SpendingGoalSurplusStrategy = 'next_week' | 'distribute_remaining';
export type SpendingGoalDeficitStrategy = 'next_week' | 'distribute_remaining';

// -----------------------------------------------------------------------------
// Meta de gastos do planejamento persistida na tabela `goals` do Supabase.
// A frequência, categoria-alvo e regras de repasse são serializadas em `goals.notes`.
// -----------------------------------------------------------------------------

export const PLANNING_SPENDING_GOAL_ICON = 'planning-spending-goal';
export const PLANNING_SPENDING_GOAL_NAME = 'Meta de gastos do planejamento';

export interface PlanningSpendingGoalConfig {
  enabled: boolean;
  amount: number;
  frequency: SpendingGoalFrequency;
  targetCategoryId: string | null;
  surplusStrategy: SpendingGoalSurplusStrategy;
  deficitStrategy: SpendingGoalDeficitStrategy;
}

export function createPlanningSpendingGoal(
  enabled: boolean,
  amount: number,
  frequency: SpendingGoalFrequency = 'weekly',
  targetCategoryId: string | null = null,
  surplusStrategy: SpendingGoalSurplusStrategy = 'next_week',
  deficitStrategy: SpendingGoalDeficitStrategy = 'next_week'
): PlanningSpendingGoalConfig {
  const safeAmount = Number.isFinite(Number(amount)) ? Math.max(0, Number(amount)) : 0;
  return {
    enabled: Boolean(enabled),
    amount: safeAmount,
    frequency: frequency === 'daily' ? 'daily' : 'weekly',
    targetCategoryId: targetCategoryId || null,
    surplusStrategy:
      surplusStrategy === 'distribute_remaining' ? 'distribute_remaining' : 'next_week',
    deficitStrategy:
      deficitStrategy === 'distribute_remaining' ? 'distribute_remaining' : 'next_week',
  };
}

export function serializePlanningSpendingGoalNotes(
  config: PlanningSpendingGoalConfig
): string {
  return JSON.stringify({
    v: 2,
    frequency: config.frequency,
    targetCategoryId: config.targetCategoryId,
    surplusStrategy: config.surplusStrategy,
    deficitStrategy: config.deficitStrategy,
  });
}

export function parsePlanningSpendingGoalNotes(
  notes: string | null | undefined,
  amount: number,
  enabled: boolean
): PlanningSpendingGoalConfig {
  let frequency: SpendingGoalFrequency = 'weekly';
  let targetCategoryId: string | null = null;
  let surplusStrategy: SpendingGoalSurplusStrategy = 'next_week';
  let deficitStrategy: SpendingGoalDeficitStrategy = 'next_week';

  if (notes) {
    try {
      const parsed = JSON.parse(notes) as {
        frequency?: unknown;
        targetCategoryId?: unknown;
        surplusStrategy?: unknown;
        deficitStrategy?: unknown;
      };
      if (parsed.frequency === 'daily') frequency = 'daily';
      if (typeof parsed.targetCategoryId === 'string' && parsed.targetCategoryId) {
        targetCategoryId = parsed.targetCategoryId;
      }
      if (parsed.surplusStrategy === 'distribute_remaining') {
        surplusStrategy = 'distribute_remaining';
      }
      if (parsed.deficitStrategy === 'distribute_remaining') {
        deficitStrategy = 'distribute_remaining';
      }
    } catch {
      // Notas fora do formato esperado: mantém os valores padrão.
    }
  }

  return createPlanningSpendingGoal(
    enabled,
    amount,
    frequency,
    targetCategoryId,
    surplusStrategy,
    deficitStrategy
  );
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
  basePlannedAmount: number;
  plannedAmount: number;
  rolloverAmount: number;
  surplusIn: number;
  deficitIn: number;
  outgoingAmount: number;
  outgoingStrategy: SpendingGoalSurplusStrategy | SpendingGoalDeficitStrategy | null;
  outgoingTargetWeekNumbers: number[];
  spentAmount: number;
  availableAmount: number;
  isCurrentWeek: boolean;
  isCompleted: boolean;
  isFutureMonth: boolean;
}

export interface BuildMonthlyCalendarWeeksOptions {
  surplusStrategy?: SpendingGoalSurplusStrategy;
  deficitStrategy?: SpendingGoalDeficitStrategy;
  today?: Date;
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
  optionsOrToday?: BuildMonthlyCalendarWeeksOptions | Date
): CalendarWeekBreakdown[] {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) throw new Error('O mês da meta deve estar no formato AAAA-MM.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) throw new Error('O mês da meta informado não é válido.');

  const resolvedOptions: BuildMonthlyCalendarWeeksOptions =
    optionsOrToday instanceof Date ? { today: optionsOrToday } : (optionsOrToday ?? {});
  const today = resolvedOptions.today ?? new Date();
  const surplusStrategy: SpendingGoalSurplusStrategy =
    resolvedOptions.surplusStrategy ?? 'next_week';
  const deficitStrategy: SpendingGoalDeficitStrategy =
    resolvedOptions.deficitStrategy ?? 'next_week';

  const daysInMonth = new Date(year, month, 0).getDate();
  const dailyAllowance = budgetTarget / daysInMonth;
  const isCurrentMonth =
    today.getFullYear() === year && today.getMonth() + 1 === month;
  const isPastMonth =
    year < today.getFullYear() ||
    (year === today.getFullYear() && month < today.getMonth() + 1);
  const isFutureMonth =
    year > today.getFullYear() ||
    (year === today.getFullYear() && month > today.getMonth() + 1);
  const todayDay = today.getDate();

  interface RawWeek {
    weekNumber: number;
    rangeLabel: string;
    daysCount: number;
    basePlannedAmount: number;
    spentAmount: number;
    isCurrentWeek: boolean;
    isCompleted: boolean;
  }

  const rawWeeks: RawWeek[] = [];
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
    const basePlannedAmount = dailyAllowance * daysCount;
    const startWeekday = WEEKDAY_SHORT_PT[new Date(year, month - 1, startDay).getDay()];
    const endWeekday = WEEKDAY_SHORT_PT[new Date(year, month - 1, endDay).getDay()];
    const rangeLabel =
      startDay === endDay
        ? `${startWeekday} (${startDay})`
        : startWeekday === endWeekday
          ? `${startWeekday} (${startDay}–${endDay})`
          : `${startWeekday} a ${endWeekday} (${startDay}–${endDay})`;

    const isCurrentWeek = isFutureMonth
      ? rawWeeks.length === 0
      : isCurrentMonth
        ? todayDay >= startDay && todayDay <= endDay
        : false;
    const isCompleted = isPastMonth || (isCurrentMonth && endDay < todayDay);

    rawWeeks.push({
      weekNumber: rawWeeks.length + 1,
      rangeLabel,
      daysCount,
      basePlannedAmount,
      spentAmount,
      isCurrentWeek,
      isCompleted,
    });
    startDay = day + 1;
  }

  const adjustedPlanned = rawWeeks.map((week) => week.basePlannedAmount);
  const surplusIn = rawWeeks.map(() => 0);
  const deficitIn = rawWeeks.map(() => 0);
  const outgoingAmount = rawWeeks.map(() => 0);
  const outgoingStrategy: Array<
    SpendingGoalSurplusStrategy | SpendingGoalDeficitStrategy | null
  > = rawWeeks.map(() => null);
  const outgoingTargetWeekNumbers: number[][] = rawWeeks.map(() => []);

  for (let i = 0; i < rawWeeks.length - 1; i += 1) {
    const remainingWeeksCount = rawWeeks.length - 1 - i;
    const delta = adjustedPlanned[i] - rawWeeks[i].spentAmount;
    if (Math.abs(delta) < 0.005) continue;

    const strategy = delta > 0 ? surplusStrategy : deficitStrategy;
    const targetWeeks: number[] = [];

    if (strategy === 'next_week') {
      targetWeeks.push(rawWeeks[i + 1].weekNumber);
    } else {
      for (let j = i + 1; j < rawWeeks.length; j += 1) {
        targetWeeks.push(rawWeeks[j].weekNumber);
      }
    }

    // Registra o destino da diferença tanto para semanas encerradas quanto
    // para a semana atual caso ela já tenha estourado o limite.
    if (rawWeeks[i].isCompleted || delta < 0) {
      outgoingAmount[i] = delta;
      outgoingStrategy[i] = strategy;
      outgoingTargetWeekNumbers[i] = targetWeeks;
    }

    // Só aplica o repasse financeiro no cálculo das próximas semanas quando
    // a semana já encerrou (ou se a semana atual já estourou o limite).
    if (!rawWeeks[i].isCompleted && delta >= 0) continue;

    if (strategy === 'next_week') {
      adjustedPlanned[i + 1] += delta;
      if (delta > 0) {
        surplusIn[i + 1] += delta;
      } else {
        deficitIn[i + 1] += Math.abs(delta);
      }
    } else {
      const share = delta / remainingWeeksCount;
      for (let j = i + 1; j < rawWeeks.length; j += 1) {
        adjustedPlanned[j] += share;
        if (delta > 0) {
          surplusIn[j] += share;
        } else {
          deficitIn[j] += Math.abs(share);
        }
      }
    }
  }

  return rawWeeks.map((week, index) => {
    const plannedAmount = adjustedPlanned[index];
    return {
      weekNumber: week.weekNumber,
      rangeLabel: week.rangeLabel,
      daysCount: week.daysCount,
      basePlannedAmount: week.basePlannedAmount,
      plannedAmount,
      rolloverAmount: plannedAmount - week.basePlannedAmount,
      surplusIn: surplusIn[index],
      deficitIn: deficitIn[index],
      outgoingAmount: outgoingAmount[index],
      outgoingStrategy: outgoingStrategy[index],
      outgoingTargetWeekNumbers: outgoingTargetWeekNumbers[index],
      spentAmount: week.spentAmount,
      availableAmount: plannedAmount - week.spentAmount,
      isCurrentWeek: week.isCurrentWeek,
      isCompleted: week.isCompleted,
      isFutureMonth,
    };
  });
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
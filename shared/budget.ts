/*
 * Helping you set up a monthly budget from what you actually spend.
 */
import type { MonthTotals } from './trends';

/** Budget per category, in cents. */
export type Budget = Record<string, number>;

/**
 * Categories that are easier to cut back on. "Fit to income" trims these first and
 * leaves bills and essentials (health, insurance, groceries, education…) alone.
 */
export const FLEXIBLE_CATEGORIES = new Set([
  'dining_drinks',
  'shopping',
  'entertainment',
  'sent_to_people',
  'gifts_donations',
  'travel',
  'other',
]);

export type CategorySuggestion = {
  category: string;
  /** Average spent per month over the months used. */
  averageCents: number;
  /** Suggested starting budget: the average, rounded up to the next $5. */
  suggestedCents: number;
};

export type Suggestion = {
  /** The months the averages come from ('YYYY-MM'). */
  months: string[];
  averageIncomeCents: number;
  averageSpentCents: number;
  categories: CategorySuggestion[];
};

/**
 * Averages from your last few full months (the current month is left out because it isn't over,
 * unless it's the only month there is). Biggest categories first.
 */
export function suggestBudget(totals: MonthTotals[], currentMonth: string, maxMonths = 3): Suggestion | null {
  let used = totals.filter((m) => m.month < currentMonth).slice(-maxMonths);
  if (used.length === 0) used = totals.filter((m) => m.month === currentMonth);
  if (used.length === 0) return null;

  const n = used.length;
  const sums = new Map<string, number>();
  for (const m of used) {
    for (const [cat, cents] of m.byCategory) sums.set(cat, (sums.get(cat) ?? 0) + cents);
  }
  const categories = [...sums.entries()]
    .map(([category, total]) => {
      const averageCents = Math.round(total / n);
      return { category, averageCents, suggestedCents: roundUpTo(averageCents, 500) };
    })
    .filter((c) => c.averageCents > 0)
    .sort((a, b) => b.averageCents - a.averageCents);

  return {
    months: used.map((m) => m.month),
    averageIncomeCents: Math.round(used.reduce((s, m) => s + m.incomeCents, 0) / n),
    averageSpentCents: Math.round(used.reduce((s, m) => s + m.spentCents, 0) / n),
    categories,
  };
}

export function budgetTotal(budget: Budget): number {
  return Object.values(budget).reduce((s, c) => s + c, 0);
}

export type FitResult = {
  budget: Budget;
  /** True if the new total is at or under the target. */
  fits: boolean;
  /** How much the flexible categories were cut, in total. */
  trimmedCents: number;
};

/**
 * Lowers the flexible categories (all by the same percentage) so the whole budget is at most
 * `targetCents`. Amounts are rounded down to whole $5. Other categories aren't changed.
 */
export function fitToTarget(budget: Budget, targetCents: number): FitResult {
  const total = budgetTotal(budget);
  if (total <= targetCents) return { budget: { ...budget }, fits: true, trimmedCents: 0 };

  let fixed = 0;
  let flexible = 0;
  for (const [cat, cents] of Object.entries(budget)) {
    if (FLEXIBLE_CATEGORIES.has(cat)) flexible += cents;
    else fixed += cents;
  }
  const room = Math.max(0, targetCents - fixed);
  const factor = flexible > 0 ? Math.min(1, room / flexible) : 1;

  const result: Budget = {};
  for (const [cat, cents] of Object.entries(budget)) {
    result[cat] = FLEXIBLE_CATEGORIES.has(cat) ? roundDownTo(cents * factor, 500) : cents;
  }
  const newTotal = budgetTotal(result);
  return { budget: result, fits: newTotal <= targetCents, trimmedCents: total - newTotal };
}

function roundUpTo(cents: number, step: number): number {
  return Math.ceil(cents / step) * step;
}

function roundDownTo(cents: number, step: number): number {
  return Math.floor(cents / step) * step;
}

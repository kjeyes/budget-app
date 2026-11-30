/*
 * "Stay on track": when you overspend in one category, shrink what's left in your other
 * wants so your needs (incl. bills) stay covered and your savings/debt goals still happen.
 *
 * Order of protection:
 *   1. Needs and bills — never reduced
 *   2. Your savings and debt goals — only reduced if wants can't cover the overspending
 *   3. Wants — absorb overspending first, all by the same percentage
 */
import type { Budget } from './budget';
import { isNeed } from './categories';
import { classify } from './rules';
import { summarizeMonth } from './summary';
import type { Transaction } from './types';

export type CategoryStatus = {
  category: string;
  isNeed: boolean;
  budgetCents: number;
  spentCents: number;
  /** budget - spent (negative = over) */
  leftCents: number;
  /** What you can still spend here after covering overspending elsewhere. */
  canSpendCents: number;
};

export type OnTrack = {
  categories: CategoryStatus[];
  /** Categories that went over budget (or have spending but no budget). */
  overspent: { category: string; overCents: number }[];
  totalOverCents: number;
  /** Still spendable on wants this month, after adjusting. */
  wantsCanSpendCents: number;
  /** Still reserved for needs (incl. bills not charged yet). */
  needsLeftCents: number;
  /** Overspending that wants couldn't cover; comes out of savings, then debt payment. */
  shortfallCents: number;
  savingsGoalCents: number;
  debtGoalCents: number;
  savingsAfterCents: number;
  debtAfterCents: number;
  /** Overspending beyond what even your savings + debt goals can cover (comes from your balance or a card). */
  beyondGoalsCents: number;
  daysLeft: number;
  perDayCents: number;
  /** Predicted next paycheck date (YYYY-MM-DD), if it's before the month ends. */
  nextPayday: string | null;
  /** Wants you can spend until that paycheck. */
  untilPaydayCents: number | null;
};

const round100Down = (c: number) => Math.max(0, Math.floor(c / 100) * 100); // whole dollars

export function computeOnTrack(opts: {
  budgets: Budget;
  /** This month's transactions. */
  monthTransactions: Transaction[];
  /** All transactions (to predict payday). */
  allTransactions: Transaction[];
  savingsGoalCents: number;
  debtGoalCents: number;
  /** Today, YYYY-MM-DD (in your time zone). */
  today: string;
  /** Last day of the period (pay-period view). Defaults to the end of the month. */
  endDate?: string;
}): OnTrack {
  const { budgets, today } = opts;
  const spent = new Map(summarizeMonth(opts.monthTransactions).byCategory.map((c) => [c.category, c.cents]));
  const cats = [...new Set([...Object.keys(budgets), ...spent.keys()])];

  const base = cats.map((category) => {
    const budgetCents = budgets[category] ?? 0;
    const spentCents = spent.get(category) ?? 0;
    return { category, isNeed: isNeed(category), budgetCents, spentCents, leftCents: budgetCents - spentCents };
  });

  const overspent = base
    .filter((c) => c.leftCents < 0)
    .map((c) => ({ category: c.category, overCents: -c.leftCents }))
    .sort((a, b) => b.overCents - a.overCents);
  const totalOver = overspent.reduce((s, o) => s + o.overCents, 0);
  const wantsLeft = base.filter((c) => !c.isNeed && c.leftCents > 0).reduce((s, c) => s + c.leftCents, 0);
  const needsLeft = base.filter((c) => c.isNeed && c.leftCents > 0).reduce((s, c) => s + c.leftCents, 0);

  const absorbed = Math.min(totalOver, wantsLeft);
  const factor = wantsLeft > 0 ? (wantsLeft - absorbed) / wantsLeft : 0;
  const categories: CategoryStatus[] = base.map((c) => ({
    ...c,
    canSpendCents: c.leftCents <= 0 ? 0 : c.isNeed ? c.leftCents : round100Down(c.leftCents * factor),
  }));

  const shortfall = totalOver - absorbed;
  const fromSavings = Math.min(shortfall, opts.savingsGoalCents);
  const fromDebt = Math.min(shortfall - fromSavings, opts.debtGoalCents);

  const wantsCanSpend = categories.filter((c) => !c.isNeed).reduce((s, c) => s + c.canSpendCents, 0);
  const [y, m, d] = today.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const daysLeft = opts.endDate ? Math.max(1, daysBetween(today, opts.endDate) + 1) : daysInMonth - d + 1; // including today
  const perDay = Math.floor(wantsCanSpend / daysLeft);

  const payday = predictPayday(opts.allTransactions, today);
  const monthEnd = `${today.slice(0, 7)}-${String(daysInMonth).padStart(2, '0')}`;
  const nextPayday = !opts.endDate && payday && payday <= monthEnd ? payday : null;
  const untilPayday = nextPayday ? Math.min(wantsCanSpend, perDay * daysBetween(today, nextPayday)) : null;

  return {
    categories: categories.sort((a, b) => b.spentCents - a.spentCents || b.budgetCents - a.budgetCents),
    overspent,
    totalOverCents: totalOver,
    wantsCanSpendCents: wantsCanSpend,
    needsLeftCents: needsLeft,
    shortfallCents: shortfall,
    savingsGoalCents: opts.savingsGoalCents,
    debtGoalCents: opts.debtGoalCents,
    savingsAfterCents: opts.savingsGoalCents - fromSavings,
    debtAfterCents: opts.debtGoalCents - fromDebt,
    beyondGoalsCents: shortfall - fromSavings - fromDebt,
    daysLeft,
    perDayCents: perDay,
    nextPayday,
    untilPaydayCents: untilPayday,
  };
}

/**
 * Next paycheck, guessed from past income of $300+ (paychecks): last payday + the usual gap.
 * Returns null if there aren't at least 2 paychecks to learn from.
 */
export function predictPayday(transactions: Transaction[], today: string): string | null {
  const days = [
    ...new Set(
      transactions.filter((t) => t.amountCents >= 30000 && classify(t).kind === 'income').map((t) => t.date)
    ),
  ].sort();
  if (days.length < 2) return null;
  const gaps = days.slice(1).map((d, i) => daysBetween(days[i], d)).filter((g) => g >= 5).sort((a, b) => a - b);
  if (gaps.length === 0) return null;
  const gap = gaps[Math.floor(gaps.length / 2)];
  let next = addDays(days[days.length - 1], gap);
  while (next <= today) next = addDays(next, gap);
  return next;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

function addDays(date: string, n: number): string {
  return new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

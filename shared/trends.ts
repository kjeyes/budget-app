import { shiftMonth, summarizeMonth } from './summary';
import type { Transaction } from './types';

export type MonthTotals = {
  /** 'YYYY-MM' */
  month: string;
  spentCents: number;
  incomeCents: number;
  /** income - spending. Negative means you spent more than came in. */
  savedCents: number;
  byCategory: Map<string, number>;
};

/** One entry per month from the first month with data to `lastMonth`, oldest first. Empty months are zero. */
export function monthlyTotals(transactions: Transaction[], lastMonth: string): MonthTotals[] {
  const byMonth = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    const m = tx.date.slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m)!.push(tx);
  }
  if (byMonth.size === 0) return [];

  const firstMonth = [...byMonth.keys()].sort()[0];
  const result: MonthTotals[] = [];
  for (let m = firstMonth; m <= lastMonth; m = shiftMonth(m, 1)) {
    const s = summarizeMonth(byMonth.get(m) ?? []);
    result.push({
      month: m,
      spentCents: s.spentCents,
      incomeCents: s.incomeCents,
      savedCents: s.incomeCents - s.spentCents,
      byCategory: new Map(s.byCategory.map((c) => [c.category, c.cents])),
    });
  }
  return result;
}

export type Average = {
  cents: number;
  /** The months the average is based on. */
  months: string[];
};

/**
 * Average monthly spending over full months only. The current month is left out
 * because it isn't over yet (unless it's the only month there is).
 */
export function averageSpending(months: MonthTotals[], currentMonth: string): Average | null {
  let used = months.filter((m) => m.month < currentMonth);
  if (used.length === 0) used = months.filter((m) => m.month === currentMonth);
  if (used.length === 0) return null;
  const total = used.reduce((sum, m) => sum + m.spentCents, 0);
  return { cents: Math.round(total / used.length), months: used.map((m) => m.month) };
}

export type CategoryChange = {
  category: string;
  thisCents: number;
  lastCents: number;
  /** this - last. Positive = spent more than last month. */
  diffCents: number;
};

/** Every category spent in this month or last month, biggest this month first. */
export function compareCategories(thisMonth?: MonthTotals, lastMonth?: MonthTotals): CategoryChange[] {
  const cats = new Set([...(thisMonth?.byCategory.keys() ?? []), ...(lastMonth?.byCategory.keys() ?? [])]);
  return [...cats]
    .map((category) => {
      const thisCents = thisMonth?.byCategory.get(category) ?? 0;
      const lastCents = lastMonth?.byCategory.get(category) ?? 0;
      return { category, thisCents, lastCents, diffCents: thisCents - lastCents };
    })
    .sort((a, b) => b.thisCents - a.thisCents || b.lastCents - a.lastCents);
}

import { kindOf } from './rules';
import type { Kind, Transaction } from './types';

export type CategoryTotal = { category: string; cents: number };

export type MonthSummary = {
  /** Total spending in cents (refunds already subtracted). */
  spentCents: number;
  incomeCents: number;
  /** Biggest category first. */
  byCategory: CategoryTotal[];
};

export function summarizeMonth(transactions: Transaction[]): MonthSummary {
  let spentCents = 0;
  let incomeCents = 0;
  const byCat = new Map<string, number>();

  for (const tx of transactions) {
    const kind: Kind = kindOf(tx);
    if (kind === 'income') {
      incomeCents += tx.amountCents;
    } else if (kind === 'spending') {
      // Money out is negative, so flip it. A refund (positive) lowers spending.
      const spent = -tx.amountCents;
      spentCents += spent;
      byCat.set(tx.category, (byCat.get(tx.category) ?? 0) + spent);
    }
  }

  const byCategory = [...byCat.entries()]
    .map(([category, cents]) => ({ category, cents }))
    .filter((c) => c.cents > 0)
    .sort((a, b) => b.cents - a.cents);

  return { spentCents, incomeCents, byCategory };
}

/** 'YYYY-MM' for today, in the phone's time zone. */
export function currentMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** '2026-11' + (-1) -> '2026-10' */
export function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return currentMonthKey(d);
}

/** '2026-11' -> 'November 2026' */
export function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function formatMoney(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

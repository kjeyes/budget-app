import { classify } from './rules';
import type { Transaction } from './types';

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
    const c = classify(tx);
    if (c.kind === 'income') {
      incomeCents += c.cents;
    } else if (c.kind === 'spending') {
      // A refund is negative here, so it lowers spending.
      spentCents += c.cents;
      byCat.set(c.category, (byCat.get(c.category) ?? 0) + c.cents);
    }
  }

  const byCategory = [...byCat.entries()]
    .map(([category, cents]) => ({ category, cents }))
    .filter((c) => c.cents > 0)
    .sort((a, b) => b.cents - a.cents);

  return { spentCents, incomeCents, byCategory };
}

/** 'YYYY-MM' for today, in this device's time zone. */
export function currentMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' for a moment in a given time zone (the server runs on UTC, you don't). */
export function dateInZone(date: Date, timeZone: string): string {
  // en-CA formats dates as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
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

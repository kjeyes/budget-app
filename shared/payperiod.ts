/*
 * Pay periods: from one paycheck to the day before the next.
 * Paychecks are income of $300+ (e.g. your Audubon Dermatology deposits).
 */
import { classify } from './rules';
import type { Transaction } from './types';

export type Period = {
  /** First day (the payday), YYYY-MM-DD */
  start: string;
  /** Last day (the day before the next payday), YYYY-MM-DD */
  end: string;
  /** True if the next payday is a prediction (the current period). */
  estimated: boolean;
};

export function paydays(transactions: Transaction[]): string[] {
  return [...new Set(transactions.filter((t) => t.amountCents >= 30000 && classify(t).kind === 'income').map((t) => t.date))].sort();
}

/** Every pay period up to today, oldest first. Empty if there aren't at least 2 paychecks to learn from. */
export function payPeriods(transactions: Transaction[], today: string): Period[] {
  const days = paydays(transactions).filter((d) => d <= today);
  if (days.length < 2) return [];
  const periods: Period[] = [];
  for (let i = 0; i < days.length - 1; i++) {
    // Two deposits a few days apart (e.g. a bonus) count as the same paycheck
    if (daysBetween(days[i], days[i + 1]) < 5) continue;
    periods.push({ start: days[i], end: addDays(days[i + 1], -1), estimated: false });
  }
  const last = days[days.length - 1];
  const next = predictPayday(transactions.filter((t) => t.date <= today), last) ?? addDays(last, 14);
  periods.push({ start: last, end: addDays(next, -1), estimated: true });
  return periods;
}

export function periodDays(p: Period): number {
  return daysBetween(p.start, p.end) + 1;
}

/** 'Nov 23 – Dec 6' */
export function periodLabel(p: Period): string {
  const f = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${f(p.start)} – ${f(p.end)}`;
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

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

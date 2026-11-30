/*
 * Goals you set up yourself (none by default):
 *  - payoff : pay a card down to $0 (progress from the card's balance)
 *  - save   : save up to a target in a savings account/vault (progress from its balance)
 *  - spend  : keep a group or category under a limit, per pay period or per month
 */
import { addDays, daysBetween, type Period } from './payperiod';
import type { BankAccount } from './types';

export type GoalType = 'payoff' | 'save' | 'spend';

export type Goal = {
  id: string;
  type: GoalType;
  name: string;
  /** payoff / save: the account it follows. */
  accountId?: string;
  /** payoff: what you owed when you set the goal. */
  startCents?: number;
  /** save: target amount. spend: the limit. */
  targetCents?: number;
  /** Optional finish-by date (YYYY-MM-DD). */
  targetDate?: string;
  /** spend: 'wants', 'needs', or one of your categories. */
  bucket?: string;
  /** spend: per pay period (default) or per month. */
  per?: 'period' | 'month';
  createdOn: string;
  /** Set once you've celebrated finishing it. */
  doneOn?: string;
};

export type BalancePoint = { accountId: string; date: string; cents: number };

export type PayoffProgress = {
  owedNow: number;
  start: number;
  paidCents: number;
  /** 0..1 */
  fraction: number;
  /** Owed over time (for the chart), oldest first. */
  points: { date: string; cents: number }[];
  /** Estimated paid-off date at your recent pace (null if not enough history or not going down). */
  payoffDate: string | null;
  reached: boolean;
};

export function payoffProgress(goal: Goal, accounts: BankAccount[], history: BalancePoint[], today: string): PayoffProgress | null {
  const acc = accounts.find((a) => a.id === goal.accountId);
  if (!acc) return null;
  const owedNow = Math.max(0, -acc.balanceCents);
  const start = Math.max(goal.startCents ?? owedNow, owedNow, 1);
  const points = history
    .filter((h) => h.accountId === acc.id)
    .map((h) => ({ date: h.date, cents: Math.max(0, -h.cents) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!points.length || points[points.length - 1].date !== today) points.push({ date: today, cents: owedNow });
  // Pace: change over the last ~60 days of history (at least a week of it)
  const recent = points.filter((p) => p.date >= addDays(today, -60));
  let payoffDate: string | null = null;
  if (recent.length >= 2) {
    const first = recent[0];
    const days = daysBetween(first.date, today);
    const perDay = days >= 7 ? (first.cents - owedNow) / days : 0;
    if (perDay > 0 && owedNow > 0) payoffDate = addDays(today, Math.ceil(owedNow / perDay));
  }
  return { owedNow, start, paidCents: start - owedNow, fraction: Math.min(1, Math.max(0, (start - owedNow) / start)), points, payoffDate, reached: owedNow <= 100 };
}

export type SaveProgress = {
  savedNow: number;
  target: number;
  fraction: number;
  /** With a target date: how much to add each paycheck (~2 weeks) to make it. */
  perPaycheckNeeded: number | null;
  reached: boolean;
};

export function saveProgress(goal: Goal, accounts: BankAccount[], today: string): SaveProgress | null {
  const acc = accounts.find((a) => a.id === goal.accountId);
  if (!acc || !goal.targetCents) return null;
  const savedNow = Math.max(0, acc.balanceCents);
  const target = goal.targetCents;
  let perPaycheckNeeded: number | null = null;
  if (goal.targetDate && goal.targetDate > today && savedNow < target) {
    const paychecks = Math.max(1, Math.ceil(daysBetween(today, goal.targetDate) / 14));
    perPaycheckNeeded = Math.ceil((target - savedNow) / paychecks);
  }
  return { savedNow, target, fraction: Math.min(1, savedNow / target), perPaycheckNeeded, reached: savedNow >= target };
}

export type SpendProgress = {
  spentCents: number;
  limit: number;
  fraction: number;
  /** Previous periods: under (true) or over (false) the limit, oldest first. */
  history: { label: string; under: boolean; cents: number }[];
  label: string;
};

/**
 * `spentIn(start, end)` returns how much was spent in the goal's group/category between two dates.
 * `ranges` are the periods to look at (pay periods or months), oldest first; the last one is the current one.
 */
export function spendProgress(goal: Goal, ranges: (Period | { start: string; end: string })[], spentIn: (start: string, end: string) => number, labelOf: (r: { start: string; end: string }) => string): SpendProgress | null {
  if (!goal.targetCents || !ranges.length) return null;
  const limit = goal.targetCents;
  const current = ranges[ranges.length - 1];
  const spentCents = spentIn(current.start, current.end);
  const history = ranges.slice(-7, -1).map((r) => {
    const cents = spentIn(r.start, r.end);
    return { label: labelOf(r), under: cents <= limit, cents };
  });
  return { spentCents, limit, fraction: spentCents / limit, history, label: labelOf(current) };
}

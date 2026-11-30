/*
 * No budgets — the app learns your "usual" and reacts.
 *
 *  Left from this paycheck = money in − spent so far − bills still due before payday
 *  Your usual             = per category, your typical spending per day over past pay periods
 *                            (the median, so one big one-off purchase doesn't skew it)
 *  Nudges                  = short notes when something is above/below usual, bills coming up,
 *                            how you're pacing, and when it's a good moment to set money aside
 */
import { merchantKey } from './categorize';
import { addDays, daysBetween, payPeriods, type Period } from './payperiod';
import { findBills, type BillOverrides } from './bills';
import { categoryLabel, classify } from './rules';
import type { Transaction } from './types';

export type NudgeAction = 'not-bill' | 'plan-done';
export type Nudge = {
  /** Stable id so you can hide it ("Got it"). */
  id: string;
  tone: 'alert' | 'good' | 'info';
  text: string;
  category?: string;
  /** Extra buttons, e.g. "Not a bill". */
  actions?: { action: NudgeAction; label: string; target: string }[];
};

export type CategoryPace = {
  category: string;
  spentCents: number;
  /** Spent so far, not counting bills. */
  /** What you'd usually have spent by today in this period (bills not included). */
  usualByNowCents: number;
  /** What you'd usually spend over the whole period. */
  usualFullCents: number;
};

export type Insight = {
  start: string;
  end: string;
  inCents: number;
  spentCents: number;
  /** Bills you usually pay that haven't come out yet before `end`. */
  billsDue: { merchant: string; cents: number; date: string }[];
  billsDueCents: number;
  /** in − spent − bills still due */
  leftCents: number;
  daysLeft: number;
  perDayCents: number;
  /** Where you'd end up if the rest of the period goes like usual. */
  projectedEndCents: number;
  categories: CategoryPace[];
  nudges: Nudge[];
  /** True when there's enough history to know your usual. */
  learned: boolean;
};

const dollars = (c: number) => '$' + Math.round(Math.abs(c) / 100).toLocaleString('en-US');
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Typical spending per day, per category (bills left out — they're handled separately). */
export function usualPerDay(
  transactions: Transaction[],
  past: { start: string; end: string }[],
  billKeys: Set<string>,
  /** How to group purchases (default: by category). */
  keyOf: (t: Transaction) => string | null = (t) => (classify(t).kind === 'spending' ? classify(t).category : null)
) {
  const perCat = new Map<string, number[]>();
  const totals: number[] = [];
  for (const p of past) {
    const days = daysBetween(p.start, p.end) + 1;
    const sums = new Map<string, number>();
    let total = 0;
    for (const t of transactions) {
      if (t.date < p.start || t.date > p.end || billKeys.has(merchantKey(t.merchant))) continue;
      const key = keyOf(t);
      if (!key) continue;
      const c = classify(t);
      sums.set(key, (sums.get(key) ?? 0) + c.cents);
      total += c.cents;
    }
    totals.push(total / days);
    for (const [cat, cents] of sums) {
      if (!perCat.has(cat)) perCat.set(cat, []);
      perCat.get(cat)!.push(cents / days);
    }
  }
  const byCategory = new Map<string, number>();
  const seenIn = new Map<string, number>();
  for (const [cat, vals] of perCat) {
    seenIn.set(cat, vals.length);
    // Periods where you didn't spend in this category count as 0
    const all = [...vals, ...new Array(past.length - vals.length).fill(0)];
    byCategory.set(cat, median(all));
  }
  return { byCategory, totalPerDay: median(totals), seenIn };
}

export function computeInsight(opts: {
  transactions: Transaction[];
  /** The period to look at (a pay period or a month). */
  start: string;
  end: string;
  today: string;
  billOverrides?: BillOverrides;
  /** Whether the period is a pay period (changes the wording). */
  payPeriod: boolean;
  /** How to group purchases (default: by category). */
  keyOf?: (t: Transaction) => string | null;
  /** Upcoming payment-plan payments (Afterpay, Earnin…) — set aside like bills. */
  planPayments?: { merchant: string; cents: number; date: string }[];
}): Insight {
  const keyOf = opts.keyOf ?? ((t: Transaction) => (classify(t).kind === 'spending' ? classify(t).category : null));
  const { transactions, start, end, today } = opts;
  const upTo = today < end ? today : end;
  const inRange = transactions.filter((t) => t.date >= start && t.date <= upTo);
  const word = opts.payPeriod ? 'paycheck' : 'month';

  const bills = findBills(transactions, opts.billOverrides ?? {});
  const billKeys = new Set(bills.map((b) => merchantKey(b.merchant)));

  // Money in and out so far
  let inCents = 0;
  let spentCents = 0;
  const spentBy = new Map<string, number>();
  /** Spending without bills — compared against your usual (which also leaves bills out). */
  const flexBy = new Map<string, number>();
  const nudges: Nudge[] = [];
  for (const t of inRange) {
    const c = classify(t);
    if (c.kind === 'income') inCents += c.cents;
    if (c.kind === 'spending') {
      spentCents += c.cents;
      const key = keyOf(t) ?? c.category;
      spentBy.set(key, (spentBy.get(key) ?? 0) + c.cents);
      if (!billKeys.has(merchantKey(t.merchant))) flexBy.set(key, (flexBy.get(key) ?? 0) + c.cents);
    }
  }

  // Bills still to come before the period ends
  const paidKeys = new Set(inRange.map((t) => merchantKey(t.merchant)));
  const billsDue: Insight['billsDue'] = [];
  const seen = new Set<string>();
  for (const b of bills) {
    const key = merchantKey(b.merchant);
    if (paidKeys.has(key)) continue;
    const day = usualBillDay(transactions, key);
    if (!day) continue;
    const date = nextDateWithDay(upTo, day);
    if (date > upTo && date <= end) {
      billsDue.push({ merchant: b.merchant, cents: b.monthlyCents, date });
      if (!seen.has(key)) seen.add(key);
    }
  }
  const planDue = (opts.planPayments ?? []).filter((p) => p.date > upTo && p.date <= end);
  billsDue.sort((a, b) => a.date.localeCompare(b.date));
  const billsDueCents = billsDue.reduce((s, b) => s + b.cents, 0) + planDue.reduce((s, p) => s + p.cents, 0);

  // Your usual: learned from past pay periods (or the last 60 days if there aren't any yet)
  const periods = payPeriods(transactions, today).filter((p) => p.end < start);
  const past: { start: string; end: string }[] = periods.length >= 2 ? periods.slice(-6) : [{ start: addDays(start, -60), end: addDays(start, -1) }];
  const learned = transactions.some((t) => t.date < start);
  const usual = usualPerDay(transactions, past, billKeys, keyOf);

  const totalDays = daysBetween(start, end) + 1;
  const elapsed = Math.min(totalDays, daysBetween(start, upTo) + 1);
  const daysLeft = Math.max(0, daysBetween(upTo, end)); // days after today
  const leftCents = inCents - spentCents - billsDueCents;
  const perDayCents = daysLeft > 0 ? Math.floor(Math.max(0, leftCents) / daysLeft) : Math.max(0, leftCents);
  const projectedEndCents = leftCents - Math.round(usual.totalPerDay * daysLeft);

  const cats = new Set([...spentBy.keys(), ...usual.byCategory.keys()]);
  const categories: CategoryPace[] = [...cats]
    .map((category) => {
      const perDay = usual.byCategory.get(category) ?? 0;
      return {
        category,
        spentCents: flexBy.get(category) ?? 0,
        usualByNowCents: Math.round(perDay * elapsed),
        usualFullCents: Math.round(perDay * totalDays),
      };
    })
    .filter((c) => c.spentCents > 0 || c.usualFullCents >= 1000)
    .sort((a, b) => b.spentCents - a.spentCents || b.usualFullCents - a.usualFullCents);

  if (learned && today <= end) {
    // How you're pacing
    if (inCents === 0 && opts.payPeriod) {
      nudges.unshift({ id: `nopay:${start}`, tone: 'info', text: 'Your paycheck hasn’t shown up yet in this period.' });
    } else if (daysLeft > 0 && projectedEndCents < -2500) {
      nudges.unshift({
        id: `pace:${start}`,
        tone: 'alert',
        text: `At your usual pace you’d run about ${dollars(projectedEndCents)} short before ${opts.payPeriod ? 'payday' : 'the month ends'}. About ${dollars(perDayCents)}/day gets you there.`,
      });
    } else if (daysLeft > 0 && projectedEndCents > 5000) {
      const suggest = Math.floor((projectedEndCents * 0.6) / 500) * 500;
      nudges.push({
        id: `ahead:${start}`,
        tone: 'good',
        text: `You’re on pace to have about ${dollars(projectedEndCents)} left at ${opts.payPeriod ? 'payday' : 'the end of the month'}.${suggest >= 1000 ? ` Moving ${dollars(suggest)} to savings or your card now would still leave a cushion.` : ''}`,
      });
    }
    // Categories running above / below usual
    const above = categories
      .map((c) => ({ ...c, diff: c.spentCents - c.usualByNowCents }))
      .filter((c) => c.diff > Math.max(2500, c.usualByNowCents * 0.3))
      .sort((a, b) => b.diff - a.diff)
      .slice(0, 2);
    for (const c of above) {
      nudges.push({
        id: `above:${c.category}:${start}`,
        tone: 'alert',
        category: c.category,
        text:
          (usual.seenIn.get(c.category) ?? 0) > 0
            ? `${categoryLabel(c.category)} is ${dollars(c.diff)} above your usual for this point in the ${word}.`
            : `${categoryLabel(c.category)}: ${dollars(c.spentCents)} so far — new for you.`,
      });
    }
    const under = categories
      .filter((c) => c.usualByNowCents >= 4000 && c.spentCents < c.usualByNowCents * 0.5)
      .sort((a, b) => b.usualByNowCents - b.spentCents - (a.usualByNowCents - a.spentCents))[0];
    if (under) {
      nudges.push({
        id: `under:${under.category}:${start}`,
        tone: 'good',
        category: under.category,
        text: `${categoryLabel(under.category)} is ${dollars(under.usualByNowCents - under.spentCents)} under your usual. Nice.`,
      });
    }
  }
  if (planDue.length) {
    const total = planDue.reduce((s, p) => s + p.cents, 0);
    nudges.push({
      id: `plans:${start}`,
      tone: 'info',
      text:
        planDue.length === 1
          ? `${planDue[0].merchant} (~${dollars(planDue[0].cents)}) comes out around ${short(planDue[0].date)}. Already set aside.`
          : `${planDue.length} payment-plan payments (~${dollars(total)}) before ${opts.payPeriod ? 'payday' : 'the month ends'}. Already set aside.`,
    });
  }
  if (billsDue.length) {
    const b = billsDue[0];
    nudges.push({
      id: `bills:${start}`,
      tone: 'info',
      text:
        billsDue.length === 1
          ? `${b.merchant} (~${dollars(b.cents)}) usually comes out around ${short(b.date)}. It’s already set aside.`
          : `${billsDue.length} bills (~${dollars(billsDueCents)}) still to come before ${opts.payPeriod ? 'payday' : 'the month ends'}, starting with ${b.merchant} around ${short(b.date)}. Already set aside.`,
    });
  }

  // Things to watch first, then reminders, then good news
  const order = { alert: 0, info: 1, good: 2 } as const;
  nudges.sort((a, b) => order[a.tone] - order[b.tone]);

  return { start, end, inCents, spentCents, billsDue, billsDueCents, leftCents, daysLeft, perDayCents, projectedEndCents, categories, nudges, learned };
}

/** How the previous pay period ended: money in − money out. */
export function lastPeriodRecap(transactions: Transaction[], periods: Period[]): { cents: number; label: string } | null {
  if (periods.length < 2) return null;
  const p = periods[periods.length - 2];
  let net = 0;
  for (const t of transactions) {
    if (t.date < p.start || t.date > p.end) continue;
    const c = classify(t);
    if (c.kind === 'income') net += c.cents;
    if (c.kind === 'spending') net -= c.cents;
  }
  return { cents: net, label: `${short(p.start)} – ${short(p.end)}` };
}

/** The day of the month a bill usually comes out. */
function usualBillDay(transactions: Transaction[], key: string): number | null {
  const days = transactions.filter((t) => t.amountCents < 0 && merchantKey(t.merchant) === key).map((t) => Number(t.date.slice(8, 10)));
  return days.length ? Math.round(median(days)) : null;
}

/** The next date after `from` that falls on day-of-month `day` (clamped to short months). */
function nextDateWithDay(from: string, day: number): string {
  let [y, m] = from.split('-').map(Number);
  for (let i = 0; i < 3; i++) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const d = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
    if (d > from) return d;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return addDays(from, 31);
}

function short(d: string): string {
  return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

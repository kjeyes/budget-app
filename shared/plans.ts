/*
 * Budget plans: find your bills, then build a budget three ways.
 *
 *  - 50/30/20  : 50% needs, 30% wants, 20% savings & debt
 *  - Get ahead : for overspending or debt; 30%+ to one goal (debt payoff OR savings); wants capped at 20%
 *  - Balanced  : for living within your means; keeps spending about the same, sets aside 10%
 *
 * Bills are always fully budgeted. Only the flexible part of each category is adjusted.
 */
import type { Budget } from './budget';
import { merchantKey } from './categorize';
import { isNeed, isSubcategory } from './categories';
import { classify } from './rules';
import type { Transaction } from './types';

/** Whether a category is a Need comes from your category settings (see categories.ts). */
export { isNeed } from './categories';

/** Categories where a repeating charge is just a habit, not a bill (coffee, lunch…). */
const NOT_BILL_CATEGORIES = new Set(['dining_drinks', 'groceries', 'shopping', 'sent_to_people', 'gifts_donations', 'other', 'travel']);

export type Bill = { merchant: string; category: string; monthlyCents: number; months: number };

/** Your corrections: merchant key -> true ("this is a bill") or false ("not a bill"). */
export type BillOverrides = Record<string, boolean>;

/**
 * Bills = charges from the same merchant for about the same amount, month after month:
 * within 3% in at least 2 months, or within 10% in 3+ months (insurance varies a little).
 * Small charges under $3 are ignored.
 */
export function findBills(transactions: Transaction[], overrides: BillOverrides = {}): Bill[] {
  const groups = new Map<string, { merchant: string; category: string; charges: { month: string; cents: number }[] }>();
  for (const tx of transactions) {
    const c = classify(tx);
    if (c.kind !== 'spending' || c.cents <= 0) continue;
    const key = merchantKey(tx.merchant);
    if (overrides[key] === false) continue; // you said it's not a bill
    // Your own categories live inside Needs/Wants, so they're never auto-detected as bills (mark one as a bill yourself if it is)
    if (overrides[key] !== true && (c.cents < 300 || NOT_BILL_CATEGORIES.has(c.category) || isSubcategory(c.category))) continue;
    const g = groups.get(key) ?? { merchant: tx.merchant, category: c.category, charges: [] };
    g.charges.push({ month: tx.date.slice(0, 7), cents: c.cents });
    groups.set(key, g);
  }

  const bills: Bill[] = [];
  for (const [key, g] of groups) {
    if (overrides[key] === true) {
      // You said it's a bill: use its usual (median) monthly total.
      const byMonth = new Map<string, number>();
      for (const ch of g.charges) byMonth.set(ch.month, (byMonth.get(ch.month) ?? 0) + ch.cents);
      const totals = [...byMonth.values()].sort((a, b) => a - b);
      bills.push({ merchant: g.merchant, category: g.category, monthlyCents: totals[Math.floor(totals.length / 2)], months: byMonth.size });
      continue;
    }
    // Cluster charges of about the same amount (e.g. Apple $9.99 and Apple $37.30 are separate bills).
    const sorted = [...g.charges].sort((a, b) => a.cents - b.cents);
    const clusters: { month: string; cents: number }[][] = [];
    for (const ch of sorted) {
      const last = clusters[clusters.length - 1];
      if (last && ch.cents <= last[0].cents * 1.1) last.push(ch);
      else clusters.push([ch]);
    }
    for (const cl of clusters) {
      const months = new Set(cl.map((c) => c.month));
      const amounts = cl.map((c) => c.cents).sort((a, b) => a - b);
      const spread = amounts[amounts.length - 1] / amounts[0];
      const isBill = (months.size >= 2 && spread <= 1.03) || (months.size >= 3 && spread <= 1.1);
      if (!isBill) continue;
      const median = amounts[Math.floor(amounts.length / 2)];
      // Charged every month, sometimes more than once? Count only the regular monthly charges.
      const perMonth = Math.max(1, Math.floor(cl.length / months.size));
      bills.push({ merchant: g.merchant, category: g.category, monthlyCents: median * perMonth, months: months.size });
    }
  }
  return bills.sort((a, b) => b.monthlyCents - a.monthlyCents);
}

export type OneOff = { merchant: string; category: string; cents: number; date: string };

/**
 * Average monthly spending per category over `months`, leaving out one-time costs:
 * a charge of $150+ from a merchant seen in only one of those months (e.g. a $750 fee).
 */
export function typicalAverages(
  transactions: Transaction[],
  months: string[],
  bills: Bill[]
): { averages: Record<string, number>; oneOffs: OneOff[] } {
  const used = new Set(months);
  const inRange = transactions.filter((t) => used.has(t.date.slice(0, 7)));
  const monthsByMerchant = new Map<string, Set<string>>();
  for (const t of inRange) {
    const k = merchantKey(t.merchant);
    const set = monthsByMerchant.get(k) ?? new Set<string>();
    set.add(t.date.slice(0, 7));
    monthsByMerchant.set(k, set);
  }
  const billKeys = new Set(bills.map((b) => merchantKey(b.merchant)));

  const totals: Record<string, number> = {};
  const oneOffs: OneOff[] = [];
  for (const t of inRange) {
    const c = classify(t);
    if (c.kind !== 'spending') continue;
    const k = merchantKey(t.merchant);
    if (c.cents >= 15000 && (monthsByMerchant.get(k)?.size ?? 0) === 1 && !billKeys.has(k)) {
      oneOffs.push({ merchant: t.merchant, category: c.category, cents: c.cents, date: t.date });
      continue;
    }
    totals[c.category] = (totals[c.category] ?? 0) + c.cents;
  }
  const n = Math.max(1, months.length);
  const averages = Object.fromEntries(
    Object.entries(totals)
      .map(([cat, cents]) => [cat, Math.round(cents / n)] as const)
      .filter(([, cents]) => cents > 0)
  );
  return { averages, oneOffs: oneOffs.sort((a, b) => b.cents - a.cents) };
}

export type PlanId = 'fifty' | 'ahead' | 'balanced';
export type GoalFocus = 'savings' | 'debt';

export type PlanInput = {
  /** Average monthly income, in cents. */
  incomeCents: number;
  /** Average monthly spending per category, in cents. */
  averages: Record<string, number>;
  bills: Bill[];
  /** Total owed on credit cards, in cents (0 if none). */
  debtCents: number;
};

export type Plan = {
  id: PlanId;
  budget: Budget;
  needsCents: number;
  wantsCents: number;
  savingsCents: number;
  debtPaymentCents: number;
  /** Months to pay off the debt at this pace (null if no debt or no payment). */
  payoffMonths: number | null;
  /** False if bills and essentials alone are more than what comes in. */
  fits: boolean;
  /** The real split of income, in whole percent: needs / wants / savings+debt. */
  split: { needs: number; wants: number; setAside: number };
  /** Plain-language notes about how this plan was adjusted for you. */
  notes: string[];
};

const round5Down = (c: number) => Math.max(0, Math.floor(c / 500) * 500);
const round5Up = (c: number) => Math.ceil(c / 500) * 500;

/**
 * Budgets for a group of categories that together should be at most `target`.
 * Each category keeps at least its bills; the rest of each is cut by the same percentage.
 * If the group already fits, each category gets its average (rounded up to $5).
 */
function fitGroup(cats: string[], input: PlanInput, target: number): Budget {
  const billFloor = (cat: string) =>
    round5Up(input.bills.filter((b) => b.category === cat).reduce((s, b) => s + b.monthlyCents, 0));
  const avg = (cat: string) => Math.max(input.averages[cat] ?? 0, billFloor(cat));
  const total = cats.reduce((s, c) => s + round5Up(avg(c)), 0);
  if (total <= target) return Object.fromEntries(cats.map((c) => [c, round5Up(avg(c))]));

  const floors = cats.reduce((s, c) => s + billFloor(c), 0);
  const flexible = cats.reduce((s, c) => s + (avg(c) - billFloor(c)), 0);
  const factor = flexible > 0 ? Math.max(0, Math.min(1, (target - floors) / flexible)) : 0;
  return Object.fromEntries(cats.map((c) => [c, billFloor(c) + round5Down((avg(c) - billFloor(c)) * factor)]));
}

const sum = (b: Budget) => Object.values(b).reduce((s, c) => s + c, 0);

export function buildPlan(id: PlanId, input: PlanInput, focus: GoalFocus = 'debt'): Plan {
  const income = input.incomeCents;
  const cats = Object.keys(input.averages);
  for (const b of input.bills) if (!cats.includes(b.category)) cats.push(b.category);
  const needCats = cats.filter((c) => isNeed(c));
  const wantCats = cats.filter((c) => !isNeed(c));
  const hasDebt = input.debtCents > 0;

  let needs: Budget;
  let wants: Budget;
  let setAsideTarget: number;

  if (id === 'fifty') {
    // Needs stay at what they really cost (they're needs). If they're over 50%, the extra
    // comes out of wants so the 20% for savings and debt stays protected.
    needs = fitGroup(needCats, input, Number.MAX_SAFE_INTEGER);
    const wantsRoom = Math.max(0, Math.round(income * 0.8) - sum(needs));
    wants = fitGroup(wantCats, input, Math.min(Math.round(income * 0.3), wantsRoom));
    setAsideTarget = Math.round(income * 0.2);
  } else if (id === 'ahead') {
    // At least 30% to the goal. Essentials trimmed a little (10% of their flexible part),
    // wants capped at 20% of income; everything left over goes to the goal too.
    setAsideTarget = Math.round(income * 0.3);
    const needsAvg = needCats.reduce((s, c) => s + (input.averages[c] ?? 0), 0);
    needs = fitGroup(needCats, input, Math.min(needsAvg * 0.9, income - setAsideTarget));
    wants = fitGroup(wantCats, input, Math.max(0, Math.min(Math.round(income * 0.2), income - setAsideTarget - sum(needs))));
  } else {
    setAsideTarget = Math.round(income * 0.1);
    needs = fitGroup(needCats, input, Number.MAX_SAFE_INTEGER); // keep essentials as they are
    wants = fitGroup(wantCats, input, Math.max(0, income - setAsideTarget - sum(needs)));
  }

  const budget = { ...needs, ...wants };
  const setAside = Math.max(0, income - sum(budget));
  let debtPayment = 0;
  if (hasDebt) {
    const share = id === 'ahead' ? (focus === 'debt' ? 1 : 0) : 0.5;
    debtPayment = Math.min(input.debtCents, round5Down(setAside * share));
  }
  const savings = setAside - debtPayment;

  const pctOf = (c: number) => (income > 0 ? Math.round((c / income) * 100) : 0);
  const split = { needs: pctOf(sum(needs)), wants: pctOf(sum(wants)), setAside: pctOf(setAside) };
  const notes: string[] = [];
  const nowWants = wantCats.reduce((s, c) => s + (input.averages[c] ?? 0), 0);
  if (id === 'fifty') {
    if (split.needs > 50) {
      notes.push(
        `Your needs are ${split.needs}% of what comes in — more than 50%. To still set aside 20%, wants get ${split.wants}% instead of 30%.`
      );
      if (split.setAside < 20) notes.push(`Even with wants cut down to your bills, only ${split.setAside}% is left to set aside.`);
    } else if (split.needs < 45) {
      notes.push(`Your needs are only ${split.needs}% of what comes in, so the unused part of the 50% goes to savings and debt.`);
    }
    if (sum(wants) < nowWants) notes.push(`Wants are capped at 30%, so spending money drops from about ${dollars(nowWants)} to ${dollars(sum(wants))}.`);
  } else if (id === 'ahead') {
    if (split.setAside < 30) notes.push(`Your needs and bills are high, so this plan can only set aside ${split.setAside}%, not 30%.`);
    else notes.push(`Spending money drops from about ${dollars(nowWants)} to ${dollars(sum(wants))}, so ${split.setAside}% of what comes in goes to your goal.`);
  } else if (sum(wants) < nowWants) {
    notes.push(`Spending money is trimmed by about ${dollars(nowWants - sum(wants))} a month from what you usually spend.`);
  } else {
    notes.push('You can keep spending about what you do now and still set aside 10%.');
  }

  return {
    id,
    budget,
    split,
    notes,
    needsCents: sum(needs),
    wantsCents: sum(wants),
    savingsCents: savings,
    debtPaymentCents: debtPayment,
    payoffMonths: hasDebt && debtPayment > 0 ? Math.ceil(input.debtCents / debtPayment) : null,
    fits: sum(budget) <= income && setAside >= Math.min(setAsideTarget, income) * 0.5,
  };
}

function dollars(cents: number): string {
  return '$' + Math.round(cents / 100).toLocaleString('en-US');
}

export type Recommendation = { id: PlanId; focus: GoalFocus; reason: string; short: string };

/**
 * Which plan to suggest, from your situation:
 *  - Spending more than comes in, or carrying card debt while using cash advances / pay-later:
 *      - needs under 40% of income → Get ahead (the overspending is in wants; pay off debt first, then save)
 *      - needs 40% or more         → 50/30/20 (needs are a big share, so wants are limited instead of slashed)
 *  - Living within what comes in but carrying some card debt → 50/30/20 (steady payoff)
 *  - Living within what comes in, no debt → Balanced (keep track, set a little aside)
 */
export function recommendPlan(
  input: PlanInput,
  plans: Record<PlanId, Plan>,
  averageSpentCents: number,
  advanceApps: string[] = []
): Recommendation {
  const income = input.incomeCents;
  const overspending = averageSpentCents > income;
  const hasDebt = input.debtCents > 0;
  const focus: GoalFocus = hasDebt ? 'debt' : 'savings';

  /** Needs at or above this share of income mean the problem isn't mainly wants. */
  const HIGH_NEEDS_PERCENT = 40;
  const needsPercent = plans.fifty.split.needs;

  if ((overspending || (hasDebt && advanceApps.length > 0)) && needsPercent >= HIGH_NEEDS_PERCENT) {
    return {
      id: 'fifty',
      focus: 'debt',
      short: 'Your needs are a big share of your income, so a steady split fits best.',
      reason: `You’re ${overspending ? 'spending more than comes in' : 'carrying card debt'}, but your needs and bills already take ${needsPercent}% of what comes in, so there isn’t much room to cut wants hard. 50/30/20 keeps your needs as they are and limits wants so at least 20% still goes to savings and debt.`,
    };
  }
  if (overspending || (hasDebt && advanceApps.length > 0)) {
    const ahead = buildPlan('ahead', input, focus);
    const nowWants = Object.entries(input.averages)
      .filter(([c]) => !isNeed(c))
      .reduce((s, [, v]) => s + v, 0);
    const why = [
      overspending ? `you’ve been spending more than comes in (about ${dollars(averageSpentCents)} vs ${dollars(income)} a month)` : '',
      hasDebt ? `you owe ${dollars(input.debtCents)} on your card` : '',
      advanceApps.length ? `you’ve been using ${advanceApps.join(', ')}` : '',
    ].filter(Boolean);
    const goal =
      hasDebt && ahead.payoffMonths !== null
        ? `It pays off your card in about ${ahead.payoffMonths} month${ahead.payoffMonths === 1 ? '' : 's'}, then everything goes to savings.`
        : 'It puts at least 30% of what comes in toward savings.';
    return {
      id: 'ahead',
      focus,
      short: overspending ? 'You’re spending more than comes in — mostly on wants.' : 'Clear your card and stop needing advances.',
      reason: `Get ahead is built for getting back in control, and ${joinWords(why)}. Your needs are only ${needsPercent}% of what comes in, so the overspending is in wants — that’s where this plan cuts. ${goal} It’s a big change — spending money goes from about ${dollars(nowWants)} to ${dollars(ahead.wantsCents)} a month.`,
    };
  }
  if (hasDebt) {
    return {
      id: 'fifty',
      focus: 'debt',
      short: 'You’re living within your means — pay your card down steadily.',
      reason: `You’re living within what comes in, and you owe ${dollars(input.debtCents)} on your card. 50/30/20 pays it down steadily (about ${plans.fifty.payoffMonths ?? '?'} months) while keeping a solid amount of spending money.`,
    };
  }
  return {
    id: 'balanced',
    focus: 'savings',
    short: 'You’re living within your means with no card debt.',
    reason: 'You’re living within what comes in and have no card debt. Balanced keeps your spending about the same, sets a little aside, and makes it easy to see where you stand.',
  };
}

function joinWords(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Money-related habits worth calling out (cash advances, buy-now-pay-later, card interest). */
export function findDebtSignals(transactions: Transaction[], months: string[]): { apps: string[]; interestPerMonthCents: number } {
  const used = new Set(months);
  const apps = new Set<string>();
  let interest = 0;
  for (const tx of transactions) {
    if (!used.has(tx.date.slice(0, 7))) continue;
    const m = tx.merchant;
    if (/earnin/i.test(m)) apps.add('Earnin');
    if (/payactiv/i.test(m)) apps.add('Payactiv');
    if (/afterpay/i.test(m)) apps.add('AfterPay');
    if (/pay in 4|pay-in-4/i.test(m)) apps.add('Pay in 4');
    if (/klarna/i.test(m)) apps.add('Klarna');
    if (/affirm/i.test(m)) apps.add('Affirm');
    if (/interest charge/i.test(m) && tx.amountCents < 0) interest += -tx.amountCents;
  }
  return { apps: [...apps], interestPerMonthCents: months.length ? Math.round(interest / months.length) : 0 };
}

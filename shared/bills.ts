/*
 * Finding your bills: charges from the same place for about the same amount, month after month.
 */
import { merchantKey } from './categorize';
import { isNeed, isSubcategory } from './categories';
import { isPlanMerchant } from './paymentplans';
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
    if (isPlanMerchant(tx.merchant) && overrides[key] !== true) continue; // payment plans are tracked separately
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

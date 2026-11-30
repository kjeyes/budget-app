/*
 * This month's bills: which are paid, which are still coming, and which look late.
 */
import { merchantKey } from './categorize';
import { addDays } from './payperiod';
import { findBills, type BillOverrides } from './plans';
import type { Transaction } from './types';

export type BillStatus = {
  merchant: string;
  /** Usual total per month (all of this merchant's bills, e.g. several Apple subscriptions). */
  cents: number;
  /** How many separate charges a month (e.g. 6 for Apple). */
  count: number;
  paidCount: number;
  paidCents: number;
  /** Last payment date this month, if any. */
  paidOn: string | null;
  /** When it usually comes out this month. */
  dueOn: string;
  status: 'paid' | 'due' | 'late';
  /** Due before your next payday (needs this paycheck). */
  beforePayday: boolean;
};

export function billsThisMonth(transactions: Transaction[], overrides: BillOverrides, today: string, nextPayday: string | null): BillStatus[] {
  const month = today.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byMerchant = new Map<string, { merchant: string; cents: number; amounts: number[] }>();
  for (const b of findBills(transactions, overrides)) {
    const k = merchantKey(b.merchant);
    const e = byMerchant.get(k) ?? { merchant: b.merchant, cents: 0, amounts: [] };
    e.cents += b.monthlyCents;
    e.amounts.push(b.monthlyCents);
    byMerchant.set(k, e);
  }

  const out: BillStatus[] = [];
  for (const [k, e] of byMerchant) {
    const charges = transactions.filter((t) => t.amountCents < 0 && merchantKey(t.merchant) === k);
    const days = charges.map((t) => Number(t.date.slice(8, 10))).sort((a, b) => a - b);
    const usualDay = days.length ? days[Math.floor(days.length / 2)] : 1;
    const dueOn = `${month}-${String(Math.min(usualDay, lastDay)).padStart(2, '0')}`;
    const thisMonth = charges.filter((t) => t.date.startsWith(month) && t.date <= today);
    // Count a bill as paid when a charge of about its amount (within 10%) came out this month
    const left = [...thisMonth];
    let paidCount = 0;
    for (const amt of e.amounts) {
      const i = left.findIndex((t) => Math.abs(-t.amountCents - amt) <= amt * 0.1 + 100);
      if (i >= 0) {
        paidCount++;
        left.splice(i, 1);
      }
    }
    if (paidCount === 0 && thisMonth.length > 0 && e.amounts.length === 1) paidCount = 1; // amount changed a bit
    const paidCents = thisMonth.reduce((s, t) => s - t.amountCents, 0);
    const paid = paidCount >= e.amounts.length;
    const status = paid ? 'paid' : dueOn < addDays(today, -3) ? 'late' : 'due';
    out.push({
      merchant: e.merchant,
      cents: e.cents,
      count: e.amounts.length,
      paidCount: Math.min(paidCount, e.amounts.length),
      paidCents,
      paidOn: thisMonth.length ? thisMonth.map((t) => t.date).sort().at(-1)! : null,
      dueOn,
      status,
      beforePayday: !paid && !!nextPayday && dueOn < nextPayday,
    });
  }
  const rank = { late: 0, due: 1, paid: 2 } as const;
  return out.sort((a, b) => rank[a.status] - rank[b.status] || a.dueOn.localeCompare(b.dueOn));
}

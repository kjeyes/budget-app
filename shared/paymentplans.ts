/*
 * Payment plans: buy-now-pay-later (Afterpay, Pay in 4, Klarna, Affirm…) and paycheck advances (Earnin…).
 *
 * Installment plans are found by their repeating amount: the same provider charging the same amount
 * every ~2 weeks is one plan (usually 4 payments, the first at checkout).
 * Advances: money in from the app, paid back out of a later paycheck (with a small fee/tip).
 */
import { merchantKey } from './categorize';
import { addDays, daysBetween } from './payperiod';
import type { Transaction } from './types';

export const INSTALLMENT_PROVIDERS: [RegExp, string][] = [
  [/afterpay/i, 'Afterpay'],
  [/pay[- ]in[- ]4/i, 'Pay in 4'],
  [/klarna/i, 'Klarna'],
  [/affirm/i, 'Affirm'],
  [/sezzle/i, 'Sezzle'],
  [/\bzip\b|quadpay/i, 'Zip'],
];
export const ADVANCE_PROVIDERS: [RegExp, string][] = [
  [/earnin/i, 'Earnin'],
  [/payactiv/i, 'Payactiv'],
  [/dave\b/i, 'Dave'],
  [/brigit/i, 'Brigit'],
  [/cleo/i, 'Cleo'],
];

export function isPlanMerchant(merchant: string): boolean {
  return [...INSTALLMENT_PROVIDERS, ...ADVANCE_PROVIDERS].some(([re]) => re.test(merchant));
}

/** Your corrections, by plan id: finished, or how many payments are left. */
export type PlanOverrides = Record<string, { done?: boolean; left?: number }>;

export type PaymentPlan = {
  id: string;
  provider: string;
  kind: 'installments' | 'advance';
  /** Each payment (installments) or the expected repayment (advance). */
  paymentCents: number;
  paidCount: number;
  totalCount: number;
  leftCount: number;
  leftCents: number;
  lastPaid: string | null;
  /** Next expected payment date (estimate). */
  nextDue: string | null;
  /** When the advance was taken (advances only). */
  startedOn: string;
  done: boolean;
  /** True when you corrected it. */
  edited: boolean;
};

const INSTALLMENTS = 4;
const EVERY_DAYS = 14;

export function detectPaymentPlans(transactions: Transaction[], today: string, nextPayday: string | null, overrides: PlanOverrides = {}): PaymentPlan[] {
  const plans: PaymentPlan[] = [];
  const sorted = [...transactions].sort((a, b) => a.date.localeCompare(b.date));

  // Installment plans: same provider + same amount, about every 2 weeks
  for (const [re, provider] of INSTALLMENT_PROVIDERS) {
    const charges = sorted.filter((t) => re.test(t.merchant) && t.amountCents <= -100);
    const groups: Transaction[][] = [];
    for (const c of charges) {
      const g = groups.find((x) => Math.abs(x[0].amountCents - c.amountCents) <= 2 && daysBetween(x[x.length - 1].date, c.date) <= 40);
      if (g) g.push(c);
      else groups.push([c]);
    }
    for (const g of groups) {
      const payment = -g[0].amountCents;
      const id = `${merchantKey(provider)}:${payment}:${g[0].date}`;
      const o = overrides[id] ?? {};
      const last = g[g.length - 1].date;
      const paid = g.length;
      // Finished when 4 are paid, or when it hasn't shown up in over 5 weeks (paid off or ended)
      let left = o.left ?? Math.max(0, INSTALLMENTS - paid);
      let done = o.done ?? (left === 0 || daysBetween(last, today) > 35);
      if (done) left = 0;
      plans.push({
        id,
        provider,
        kind: 'installments',
        paymentCents: payment,
        paidCount: paid,
        totalCount: paid + left,
        leftCount: left,
        leftCents: left * payment,
        lastPaid: last,
        nextDue: done ? null : nextDate(last, today),
        startedOn: g[0].date,
        done,
        edited: o.done !== undefined || o.left !== undefined,
      });
    }
  }

  // Advances: money in, paid back (with a fee) out of a later paycheck
  for (const [re, provider] of ADVANCE_PROVIDERS) {
    const open: Transaction[] = [];
    for (const t of sorted.filter((x) => re.test(x.merchant))) {
      if (t.amountCents >= 1000) open.push(t);
      else if (t.amountCents < 0) {
        // A repayment clears the oldest advance it covers
        const i = open.findIndex((a) => a.amountCents <= -t.amountCents);
        if (i >= 0) open.splice(i, 1);
      }
    }
    for (const a of open) {
      const id = `${merchantKey(provider)}:advance:${a.date}`;
      const o = overrides[id] ?? {};
      // Some apps take repayment straight from your paycheck, so it never shows up — call it done after 3 weeks
      const done = o.done ?? daysBetween(a.date, today) > 21;
      const fee = provider === 'Earnin' ? 599 : 0;
      plans.push({
        id,
        provider,
        kind: 'advance',
        paymentCents: a.amountCents + fee,
        paidCount: 0,
        totalCount: 1,
        leftCount: done ? 0 : 1,
        leftCents: done ? 0 : a.amountCents + fee,
        lastPaid: null,
        nextDue: done ? null : nextPayday && nextPayday > today ? nextPayday : addDays(a.date, EVERY_DAYS),
        startedOn: a.date,
        done,
        edited: o.done !== undefined,
      });
    }
  }

  return plans.sort((a, b) => Number(a.done) - Number(b.done) || (a.nextDue ?? '9').localeCompare(b.nextDue ?? '9'));
}

/** Upcoming plan payments between (after) `from` and `to`, for setting money aside. */
export function planPaymentsBetween(plans: PaymentPlan[], from: string, to: string): { merchant: string; cents: number; date: string }[] {
  const out: { merchant: string; cents: number; date: string }[] = [];
  for (const p of plans) {
    if (p.done || !p.nextDue) continue;
    let d = p.nextDue;
    for (let i = 0; i < p.leftCount && d <= to; i++) {
      if (d > from) out.push({ merchant: `${p.provider} payment`, cents: p.paymentCents, date: d });
      d = addDays(d, EVERY_DAYS);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function nextDate(last: string, today: string): string {
  let d = addDays(last, EVERY_DAYS);
  while (d < today) d = addDays(d, EVERY_DAYS);
  return d;
}

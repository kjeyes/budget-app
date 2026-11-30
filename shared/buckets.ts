/*
 * Every purchase lands in one of three groups — Bills, Needs or Wants —
 * and optionally in one of your own categories inside Needs or Wants.
 *
 *   bucket = 'bills'            if the merchant is a bill (recurring)
 *          = your category key  if you (or a rule you accepted) put it in one
 *          = 'needs' / 'wants'  otherwise (the app's guess — tap to flip it)
 */
import { merchantKey } from './categorize';
import { categoryName, isNeed, isSubcategory } from './categories';
import { findBills, type BillOverrides } from './bills';
import { classify } from './rules';
import type { Transaction } from './types';

export type Group = 'bills' | 'needs' | 'wants';
export const GROUPS: Group[] = ['bills', 'needs', 'wants'];

export type Bucketer = {
  /** Which bucket a purchase is in (null if it isn't spending). */
  bucketOf: (tx: Transaction) => string | null;
  billKeys: Set<string>;
};

export function makeBucketer(transactions: Transaction[], overrides: BillOverrides = {}): Bucketer {
  const billKeys = new Set(findBills(transactions, overrides).map((b) => merchantKey(b.merchant)));
  return {
    billKeys,
    bucketOf: (tx) => {
      const c = classify(tx);
      if (c.kind !== 'spending') return null;
      if (billKeys.has(merchantKey(tx.merchant))) return 'bills';
      if (isSubcategory(c.category)) return c.category;
      return isNeed(c.category) ? 'needs' : 'wants';
    },
  };
}

export function groupOf(bucket: string): Group {
  if (bucket === 'bills') return 'bills';
  return isNeed(bucket) ? 'needs' : 'wants';
}

export function bucketLabel(bucket: string): string {
  return categoryName(bucket);
}

/** Spending per bucket (refunds reduce it). */
export function bucketTotals(transactions: Transaction[], b: Bucketer): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of transactions) {
    const k = b.bucketOf(t);
    if (k) out.set(k, (out.get(k) ?? 0) + classify(t).cents);
  }
  return out;
}

/** Spending per group. */
export function groupTotals(transactions: Transaction[], b: Bucketer): Record<Group, number> {
  const out: Record<Group, number> = { bills: 0, needs: 0, wants: 0 };
  for (const [k, cents] of bucketTotals(transactions, b)) out[groupOf(k)] += cents;
  return out;
}

import type { Kind, Transaction } from './types';

/*
 * Rules that decide what counts as spending, income, or neither.
 * Edit these lists if something is being counted wrong.
 */

/**
 * Only checking and credit-card accounts count toward spending and income.
 * Savings, vaults (Emergency Fund, Travel, Dental…) and investments are left out:
 * money moving in or out of them is just moving your own money.
 * If a new card or checking account isn't being counted, add a pattern for its name here.
 */
const COUNTED_ACCOUNTS: RegExp[] = [/checking/i, /ventureone/i, /credit/i, /\bcard\b/i];

/** True if this account's transactions count. Rows with no account name always count. */
export function isCountedAccount(account: string): boolean {
  return account.trim() === '' || COUNTED_ACCOUNTS.some((re) => re.test(account));
}

/** Merchants that are really just money moving between your own accounts. */
const TRANSFER_MERCHANTS: RegExp[] = [
  /^roundup\b/i, // SoFi round-ups into savings
  /capital one/i, // paying the credit card (the card purchases are already counted)
  /^(to|from) (savings|checking)/i,
  /money manual adjustment/i,
  /^move money/i,
];

/** Money you send to people. Counts as spending ("Sent to People"). */
const SENT_TO_PEOPLE: RegExp[] = [/apple cash sent money/i, /apple cash balance add/i, /zelle.*payment to/i, /^cash app\*/i];

/** Money people send you. Counts as money in. */
const FROM_PEOPLE: RegExp[] = [/zelle.*payment from/i, /apple cash inst xfer/i, /^cash app\*/i];

/**
 * Cash-advance apps (a loan against your paycheck).
 * The advance isn't income and paying back the loan isn't spending (what you bought
 * with it was already counted). Only the fee/tip counts, as "Financial".
 * To count the whole repayment instead, set COUNT_FULL_LOAN_REPAYMENT to true.
 */
const LOAN_APPS: RegExp[] = [/^earnin\b/i];
const COUNT_FULL_LOAN_REPAYMENT = false;

export type Counted = {
  kind: Kind;
  /** Category used in totals (may differ from the bank's). */
  category: string;
  /**
   * How much this adds to its total, in cents.
   * Spending: positive = spent, negative = refund. Income: amount received. Transfer: 0.
   */
  cents: number;
  /** Short explanation shown in the transaction list, if any. */
  note?: string;
};

type Classifiable = Pick<Transaction, 'merchant' | 'category' | 'account' | 'amountCents' | 'userCategory'>;

export function classify(tx: Classifiable): Counted {
  const category = tx.category.toLowerCase();
  const amount = tx.amountCents;
  const transfer = (note = 'Transfer · not counted'): Counted => ({ kind: 'transfer', category, cents: 0, note });

  // A category you picked yourself always wins.
  if (tx.userCategory) {
    if (category === 'transfers') return transfer();
    if (category === 'income' || category === 'from_people') return { kind: 'income', category, cents: amount };
    return { kind: 'spending', category, cents: -amount };
  }

  if (!isCountedAccount(tx.account)) return transfer('Savings or investment account · not counted');
  if (TRANSFER_MERCHANTS.some((re) => re.test(tx.merchant))) return transfer();

  if (LOAN_APPS.some((re) => re.test(tx.merchant))) {
    if (amount >= 0) return transfer('Loan received · not counted');
    const paid = -amount;
    const fee = COUNT_FULL_LOAN_REPAYMENT ? paid : loanFee(paid);
    if (fee === 0) return transfer('Loan repayment · not counted');
    const note = fee === paid ? undefined : `Loan repayment · only ${formatCents(fee)} fee counted`;
    return { kind: 'spending', category: 'financial', cents: fee, note };
  }

  if (amount < 0 && SENT_TO_PEOPLE.some((re) => re.test(tx.merchant))) {
    return { kind: 'spending', category: 'sent_to_people', cents: -amount };
  }
  if (amount > 0 && FROM_PEOPLE.some((re) => re.test(tx.merchant))) {
    return { kind: 'income', category: 'from_people', cents: amount };
  }

  if (category === 'transfers') return transfer();
  if (category === 'income') return { kind: 'income', category, cents: amount };
  return { kind: 'spending', category, cents: -amount };
}

/** Shortcut when only the kind matters. */
export function kindOf(tx: Classifiable): Kind {
  return classify(tx).kind;
}

/**
 * Cash advances are taken in whole $50 steps ($100, $150…), and the repayment adds a
 * small fee/tip on top ($105.99 = $100 + $5.99). The fee is what's above the last $50.
 * If that's $20 or more, we can't tell, so the whole repayment counts.
 */
function loanFee(paidCents: number): number {
  const fee = paidCents % 5000;
  return fee < 2000 ? fee : paidCents;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

const LABELS: Record<string, string> = {
  dining_drinks: 'Dining & Drinks',
  health_wellness: 'Health & Wellness',
  gifts_donations: 'Gifts & Donations',
  sent_to_people: 'Sent to People',
  from_people: 'From People',
  transfers: 'Transfer (not counted)',
};

/** Categories always offered in the picker, even before they've been used. */
export const STANDARD_CATEGORIES = [
  'dining_drinks', 'groceries', 'shopping', 'health_wellness', 'services', 'financial',
  'transportation', 'travel', 'entertainment', 'education', 'housing', 'gifts_donations',
  'sent_to_people', 'other', 'income', 'transfers',
];

/** 'dining_drinks' -> 'Dining & Drinks', 'pet_care' -> 'Pet Care' */
export function categoryLabel(category: string): string {
  if (LABELS[category]) return LABELS[category];
  return category
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** A name you type for a new category -> its stored key. 'Pet care!' -> 'pet_care' */
export function categoryKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z\s]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 40);
}

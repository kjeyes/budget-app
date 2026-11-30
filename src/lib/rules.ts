import type { Kind, Transaction } from './types';

/*
 * Rules that decide what counts as "spending".
 * Edit these lists if something is being counted wrong.
 */

/** Accounts that only hold savings. Anything in them is moving money, not spending. */
const SAVINGS_ACCOUNTS: RegExp[] = [/savings/i, /emergency fund/i, /vault/i, /^travel$/i];

/** Merchants that are really just money moving between your own accounts. */
const TRANSFER_MERCHANTS: RegExp[] = [
  /^roundup\b/i, // SoFi round-ups into savings
  /capital one/i, // paying the credit card (the card purchases are already counted)
  /^(to|from) (savings|checking)/i,
  /money manual adjustment/i,
  /^move money/i,
];

export function kindOf(tx: Pick<Transaction, 'merchant' | 'category' | 'account'>): Kind {
  const category = tx.category.toLowerCase();
  if (category === 'transfers') return 'transfer';
  if (SAVINGS_ACCOUNTS.some((re) => re.test(tx.account))) return 'transfer';
  if (TRANSFER_MERCHANTS.some((re) => re.test(tx.merchant))) return 'transfer';
  if (category === 'income') return 'income';
  return 'spending';
}

/** 'dining_drinks' -> 'Dining & Drinks' */
export function categoryLabel(category: string): string {
  return category
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' & ');
}

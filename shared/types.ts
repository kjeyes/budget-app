/** One bank transaction, as stored on the phone. */
export type Transaction = {
  /** Unique key so re-importing the same CSV doesn't create duplicates. */
  id: string;
  /** YYYY-MM-DD */
  date: string;
  merchant: string;
  /** Whole cents. Negative = money out, positive = money in. */
  amountCents: number;
  category: string;
  account: string;
  /** Where it came from: 'csv' or 'simplefin'. */
  source: string;
  /** True when you picked the category yourself. Your choice always wins over the automatic rules. */
  userCategory?: boolean;
};

/** How a transaction counts toward the budget. */
export type Kind = 'spending' | 'income' | 'transfer';

/** A bank account from SimpleFIN. */
export type BankAccount = {
  id: string;
  name: string;
  org: string;
  balanceCents: number;
  balanceDate: string;
};

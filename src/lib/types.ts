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
  /** Where it came from: 'csv' now, 'simplefin' in Phase 3. */
  source: string;
};

/** How a transaction counts toward the budget. */
export type Kind = 'spending' | 'income' | 'transfer';

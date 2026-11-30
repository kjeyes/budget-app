import type { SQLiteDatabase } from 'expo-sqlite';
import type { Transaction } from './types';

export const DATABASE_NAME = 'budget.db';

/** Creates/upgrades the tables. Runs once each time the app starts. */
export async function migrate(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  if (version < 1) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY NOT NULL,
        date TEXT NOT NULL,
        merchant TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        category TEXT NOT NULL,
        account TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL,
        imported_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
    `);
    version = 1;
  }

  await db.execAsync(`PRAGMA user_version = ${version}`);
}

/** Saves transactions, skipping ones already saved. Returns how many were new. */
export async function insertTransactions(db: SQLiteDatabase, txs: Transaction[]): Promise<number> {
  let added = 0;
  const now = new Date().toISOString();
  await db.withExclusiveTransactionAsync(async (txn) => {
    const stmt = await txn.prepareAsync(
      `INSERT OR IGNORE INTO transactions
         (id, date, merchant, amount_cents, category, account, source, imported_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    try {
      for (const t of txs) {
        const r = await stmt.executeAsync(
          t.id, t.date, t.merchant, t.amountCents, t.category, t.account, t.source, now
        );
        added += r.changes;
      }
    } finally {
      await stmt.finalizeAsync();
    }
  });
  return added;
}

type Row = {
  id: string;
  date: string;
  merchant: string;
  amount_cents: number;
  category: string;
  account: string;
  source: string;
};

const toTransaction = (r: Row): Transaction => ({
  id: r.id,
  date: r.date,
  merchant: r.merchant,
  amountCents: r.amount_cents,
  category: r.category,
  account: r.account,
  source: r.source,
});

/** All transactions in a month ('YYYY-MM'), newest first. */
export async function getMonthTransactions(db: SQLiteDatabase, monthKey: string): Promise<Transaction[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT * FROM transactions WHERE substr(date, 1, 7) = ? ORDER BY date DESC, rowid ASC`,
    monthKey
  );
  return rows.map(toTransaction);
}

export async function countTransactions(db: SQLiteDatabase): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM transactions');
  return r?.n ?? 0;
}

export async function deleteAllTransactions(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM transactions');
}

/** Every transaction, oldest first. Used for trends across months. */
export async function getAllTransactions(db: SQLiteDatabase): Promise<Transaction[]> {
  const rows = await db.getAllAsync<Row>('SELECT * FROM transactions ORDER BY date ASC');
  return rows.map(toTransaction);
}

import type { SQLiteDatabase } from 'expo-sqlite';
import { merchantKey } from './categorize';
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

  if (version < 2) {
    await db.execAsync(`
      ALTER TABLE transactions ADD COLUMN user_category INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE IF NOT EXISTS category_rules (
        merchant_key TEXT PRIMARY KEY NOT NULL,
        category TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_accounts (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        org TEXT NOT NULL,
        balance_cents INTEGER NOT NULL,
        balance_date TEXT NOT NULL
      );
    `);
    version = 2;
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
         (id, date, merchant, amount_cents, category, account, source, imported_at, user_category)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    try {
      for (const t of txs) {
        const r = await stmt.executeAsync(
          t.id, t.date, t.merchant, t.amountCents, t.category, t.account, t.source, now, t.userCategory ? 1 : 0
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
  user_category: number;
};

const toTransaction = (r: Row): Transaction => ({
  id: r.id,
  date: r.date,
  merchant: r.merchant,
  amountCents: r.amount_cents,
  category: r.category,
  account: r.account,
  source: r.source,
  userCategory: r.user_category === 1,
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

/* ---------- Categories you chose ---------- */

/** Changes one transaction's category. */
export async function setTransactionCategory(db: SQLiteDatabase, id: string, category: string): Promise<void> {
  await db.runAsync('UPDATE transactions SET category = ?, user_category = 1 WHERE id = ?', category, id);
}

/** Saves "always use this category for this merchant" and applies it to every matching transaction. */
export async function saveCategoryRule(db: SQLiteDatabase, key: string, category: string): Promise<number> {
  await db.runAsync(
    'INSERT INTO category_rules (merchant_key, category) VALUES (?, ?) ON CONFLICT(merchant_key) DO UPDATE SET category = excluded.category',
    key,
    category
  );
  const rows = await db.getAllAsync<{ id: string; merchant: string }>('SELECT id, merchant FROM transactions');
  const ids = rows.filter((r) => merchantKey(r.merchant) === key).map((r) => r.id);
  await db.withExclusiveTransactionAsync(async (txn) => {
    for (const id of ids) {
      await txn.runAsync('UPDATE transactions SET category = ?, user_category = 1 WHERE id = ?', category, id);
    }
  });
  return ids.length;
}

export async function getCategoryRules(db: SQLiteDatabase): Promise<Map<string, string>> {
  const rows = await db.getAllAsync<{ merchant_key: string; category: string }>('SELECT * FROM category_rules');
  return new Map(rows.map((r) => [r.merchant_key, r.category]));
}

/** Every category in use, for the category picker. */
export async function getUsedCategories(db: SQLiteDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ category: string }>('SELECT DISTINCT category FROM transactions');
  return rows.map((r) => r.category);
}

/* ---------- Settings (nothing secret here; secrets go in SecureStore) ---------- */

export async function getSetting(db: SQLiteDatabase, key: string): Promise<string | null> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return r?.value ?? null;
}

export async function setSetting(db: SQLiteDatabase, key: string, value: string | null): Promise<void> {
  if (value === null) {
    await db.runAsync('DELETE FROM settings WHERE key = ?', key);
  } else {
    await db.runAsync(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      value
    );
  }
}

/** Latest date among CSV-imported transactions, or null. */
export async function getLatestCsvDate(db: SQLiteDatabase): Promise<string | null> {
  const r = await db.getFirstAsync<{ d: string | null }>("SELECT MAX(date) AS d FROM transactions WHERE source = 'csv'");
  return r?.d ?? null;
}

/* ---------- Bank accounts from SimpleFIN ---------- */

export type BankAccount = { id: string; name: string; org: string; balanceCents: number; balanceDate: string };

export async function saveBankAccounts(db: SQLiteDatabase, accounts: BankAccount[]): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    for (const a of accounts) {
      await txn.runAsync(
        `INSERT INTO bank_accounts (id, name, org, balance_cents, balance_date) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, org = excluded.org,
           balance_cents = excluded.balance_cents, balance_date = excluded.balance_date`,
        a.id, a.name, a.org, a.balanceCents, a.balanceDate
      );
    }
  });
}

export async function getBankAccounts(db: SQLiteDatabase): Promise<BankAccount[]> {
  const rows = await db.getAllAsync<{ id: string; name: string; org: string; balance_cents: number; balance_date: string }>(
    'SELECT * FROM bank_accounts ORDER BY org, name'
  );
  return rows.map((r) => ({ id: r.id, name: r.name, org: r.org, balanceCents: r.balance_cents, balanceDate: r.balance_date }));
}

export async function deleteBankAccounts(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM bank_accounts');
}

/** Every transaction, oldest first. Used for trends across months. */
export async function getAllTransactions(db: SQLiteDatabase): Promise<Transaction[]> {
  const rows = await db.getAllAsync<Row>('SELECT * FROM transactions ORDER BY date ASC');
  return rows.map(toTransaction);
}

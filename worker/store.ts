/*
 * Reading and writing the D1 database.
 */
import { merchantKey } from '../shared/categorize';
import type { BankAccount, Transaction } from '../shared/types';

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

/* ---------- transactions ---------- */

export async function allTransactions(db: D1Database): Promise<Transaction[]> {
  const { results } = await db.prepare('SELECT * FROM transactions ORDER BY date DESC, rowid ASC').all<Row>();
  return results.map(toTransaction);
}

export async function monthTransactions(db: D1Database, month: string): Promise<Transaction[]> {
  const { results } = await db
    .prepare('SELECT * FROM transactions WHERE substr(date, 1, 7) = ? ORDER BY date DESC')
    .bind(month)
    .all<Row>();
  return results.map(toTransaction);
}

/** Saves transactions, skipping ones already saved. Returns how many were new. */
export async function insertTransactions(db: D1Database, txs: Transaction[]): Promise<number> {
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO transactions
       (id, date, merchant, amount_cents, category, account, source, imported_at, user_category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  let added = 0;
  for (let i = 0; i < txs.length; i += 100) {
    const chunk = txs.slice(i, i + 100);
    const results = await db.batch(
      chunk.map((t) =>
        stmt.bind(t.id, t.date, t.merchant, t.amountCents, t.category, t.account, t.source, now, t.userCategory ? 1 : 0)
      )
    );
    added += results.reduce((s, r) => s + (r.meta.changes ?? 0), 0);
  }
  return added;
}

export async function deleteAllTransactions(db: D1Database): Promise<void> {
  await db.prepare('DELETE FROM transactions').run();
}

export async function latestCsvDate(db: D1Database): Promise<string | null> {
  const r = await db.prepare("SELECT MAX(date) AS d FROM transactions WHERE source = 'csv'").first<{ d: string | null }>();
  return r?.d ?? null;
}

/* ---------- categories ---------- */

export async function setTransactionCategory(db: D1Database, id: string, category: string): Promise<void> {
  await db.prepare('UPDATE transactions SET category = ?, user_category = 1 WHERE id = ?').bind(category, id).run();
}

/** Saves "always use this category for this merchant" and applies it to matching transactions. */
export async function saveCategoryRule(db: D1Database, merchant: string, category: string): Promise<number> {
  const key = merchantKey(merchant);
  await db
    .prepare(
      'INSERT INTO category_rules (merchant_key, category) VALUES (?, ?) ON CONFLICT(merchant_key) DO UPDATE SET category = excluded.category'
    )
    .bind(key, category)
    .run();
  const { results } = await db.prepare('SELECT id, merchant FROM transactions').all<{ id: string; merchant: string }>();
  const ids = results.filter((r) => merchantKey(r.merchant) === key).map((r) => r.id);
  const stmt = db.prepare('UPDATE transactions SET category = ?, user_category = 1 WHERE id = ?');
  for (let i = 0; i < ids.length; i += 100) {
    await db.batch(ids.slice(i, i + 100).map((id) => stmt.bind(category, id)));
  }
  return ids.length;
}

export async function categoryRules(db: D1Database): Promise<Map<string, string>> {
  const { results } = await db.prepare('SELECT * FROM category_rules').all<{ merchant_key: string; category: string }>();
  return new Map(results.map((r) => [r.merchant_key, r.category]));
}

/* ---------- settings ---------- */

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const r = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return r?.value ?? null;
}

export async function setSetting(db: D1Database, key: string, value: string | null): Promise<void> {
  if (value === null) {
    await db.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
  } else {
    await db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .bind(key, value)
      .run();
  }
}

/* ---------- bank accounts ---------- */

export async function saveBankAccounts(db: D1Database, accounts: BankAccount[]): Promise<void> {
  if (accounts.length === 0) return;
  const stmt = db.prepare(
    `INSERT INTO bank_accounts (id, name, org, balance_cents, balance_date) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, org = excluded.org,
       balance_cents = excluded.balance_cents, balance_date = excluded.balance_date`
  );
  await db.batch(accounts.map((a) => stmt.bind(a.id, a.name, a.org, a.balanceCents, a.balanceDate)));
}

/** Saves today's balance for each account (one per day; later syncs replace it). */
export async function saveBalanceSnapshot(db: D1Database, accounts: BankAccount[], date: string): Promise<void> {
  if (accounts.length === 0) return;
  const stmt = db.prepare(
    'INSERT INTO balance_history (account_id, date, balance_cents) VALUES (?, ?, ?) ON CONFLICT(account_id, date) DO UPDATE SET balance_cents = excluded.balance_cents'
  );
  await db.batch(accounts.map((a) => stmt.bind(a.id, date, a.balanceCents)));
}

export async function balanceHistory(db: D1Database): Promise<{ accountId: string; date: string; cents: number }[]> {
  const { results } = await db
    .prepare('SELECT account_id, date, balance_cents FROM balance_history ORDER BY date')
    .all<{ account_id: string; date: string; balance_cents: number }>();
  return results.map((r) => ({ accountId: r.account_id, date: r.date, cents: r.balance_cents }));
}

export async function bankAccounts(db: D1Database): Promise<BankAccount[]> {
  const { results } = await db
    .prepare('SELECT * FROM bank_accounts ORDER BY org, name')
    .all<{ id: string; name: string; org: string; balance_cents: number; balance_date: string }>();
  return results.map((r) => ({
    id: r.id,
    name: r.name,
    org: r.org,
    balanceCents: r.balance_cents,
    balanceDate: r.balance_date,
  }));
}

export async function deleteBankAccounts(db: D1Database): Promise<void> {
  await db.prepare('DELETE FROM bank_accounts').run();
}

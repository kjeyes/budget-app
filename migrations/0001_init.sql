-- Your transactions (from CSV import or SimpleFIN sync)
CREATE TABLE transactions (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,              -- YYYY-MM-DD
  merchant TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,   -- negative = money out
  category TEXT NOT NULL,
  account TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,            -- 'csv' or 'simplefin'
  imported_at TEXT NOT NULL,
  user_category INTEGER NOT NULL DEFAULT 0  -- 1 = you picked the category
);
CREATE INDEX idx_transactions_date ON transactions(date);

-- "Always use this category for this merchant"
CREATE TABLE category_rules (
  merchant_key TEXT PRIMARY KEY NOT NULL,
  category TEXT NOT NULL
);

-- Monthly budget per category
CREATE TABLE budgets (
  category TEXT PRIMARY KEY NOT NULL,
  cents INTEGER NOT NULL
);

-- Misc settings (time zone, sync dates, password hash, encrypted SimpleFIN access…)
CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

-- Bank accounts and balances from SimpleFIN
CREATE TABLE bank_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  org TEXT NOT NULL,
  balance_cents INTEGER NOT NULL,
  balance_date TEXT NOT NULL
);

-- Logged-in browsers (only a hash of each session token is stored)
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Failed password attempts, to slow down guessing
CREATE TABLE login_failures (
  at INTEGER NOT NULL
);

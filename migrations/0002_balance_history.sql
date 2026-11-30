-- One balance per account per day, saved on each sync (for "your progress" charts)
CREATE TABLE balance_history (
  account_id TEXT NOT NULL,
  date TEXT NOT NULL,
  balance_cents INTEGER NOT NULL,
  PRIMARY KEY (account_id, date)
);

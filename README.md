# Budget

A private budgeting website (works on iPhone via **Add to Home Screen**) plus a
**Scriptable** Home Screen widget. Runs free on Cloudflare.

- **Website** — This Month, Trends, Budget (helps you set one up), Bank & Settings
- **Server** — a Cloudflare Worker that stores your data (D1 database), syncs with
  SimpleFIN 4× a day, and serves the website
- **Widget** — a Scriptable script that shows spent vs. budget; it only reads a summary

## Where things are

- `web/src/pages/` — Home (made vs spent, heads-ups, bills, recent), Spending (Bills/Needs/Wants,
  your usual, suggestions, trends), Bills (this month, payment plans, progress), Settings, Categories
- `shared/` — the logic: what counts (`rules.ts`), Bills/Needs/Wants (`buckets.ts`), bills
  (`bills.ts`, `billcheck.ts`), payment plans (`paymentplans.ts`), pay periods, nudges
  (`insights.ts`), category suggestions, SimpleFIN parsing
- `worker/` — the server (API, scheduled sync, security, database)
- `migrations/` — database tables (the old `budgets` table is no longer used)
- `scripts/` — tests (`npm test`) and checks

## Security

- Login: one password (stored only as a salted hash). Sessions are HttpOnly,
  Secure, SameSite=Strict cookies. 10 wrong attempts per hour locks login.
- First visit needs a one-time **setup code** (a Cloudflare secret) to create the password.
- The SimpleFIN access URL is stored **encrypted** (AES-GCM) with a key that exists
  only as a Cloudflare secret (`ENCRYPTION_KEY`) — never in code or git.
- The widget uses its own key that can only read the monthly summary.

## What counts as spending

Rules live in `shared/rules.ts`:
- **Only checking and credit-card accounts count.** Savings, vaults (Emergency Fund,
  Travel, Dental…) and investments are left out (`COUNTED_ACCOUNTS`).
- **Not counted:** category `transfers`, round-ups, credit-card payments, and
  cash-advance loans received.
- **Earnin repayments:** only the fee counts (as Financial). Set
  `COUNT_FULL_LOAN_REPAYMENT = true` to change.
- **Apple Cash / Zelle / Cash App:** money sent counts as spending ("Sent to People");
  money received counts as money in.
- A category you pick yourself (tap a transaction) always wins.

To avoid counting purchases twice, bank sync adds transactions from the day after
your newest CSV transaction; CSV import only adds transactions before that date.

## Commands

```bash
npm install          # once
npm test             # logic tests
npm run typecheck    # type checks
npm run dev          # run locally at http://localhost:8787 (needs a .dev.vars file)
npm run deploy       # build + update the database + publish to Cloudflare
```

`.dev.vars` (local only, git-ignored) needs `ENCRYPTION_KEY` (32 random bytes,
base64) and `SETUP_CODE`.

CSV files are git-ignored so bank data never ends up on GitHub.

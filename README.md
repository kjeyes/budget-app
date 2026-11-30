# Budget

A personal budgeting app for iPhone (Expo + React Native + TypeScript).

## Run it (Chromebook Linux terminal)

```bash
npm install
npx expo start --tunnel
```

Scan the QR code with the iPhone Camera app to open it in Expo Go.

## Check a CSV without the phone

```bash
npx tsx scripts/check-csv.ts ~/path/to/transactions.csv
```

## What counts as spending

Rules live in `src/lib/rules.ts`:
- **Only checking and credit-card accounts count.** Savings, vaults (Emergency Fund, Travel,
  Dental…) and investments are left out (`COUNTED_ACCOUNTS`).
- **Not counted:** category `transfers`,
  round-ups, credit-card payments, and cash-advance loans received.
- **Earnin repayments:** only the fee counts (as Financial), because what you bought
  with the advance was already counted. Set `COUNT_FULL_LOAN_REPAYMENT = true` to change.
- **Apple Cash / Zelle / Cash App:** money sent counts as spending ("Sent to People");
  money received counts as money in.
- Category `income` counts as income. Everything else is spending; refunds reduce it.

## Bank sync (SimpleFIN)

- Paste a SimpleFIN setup token on the Bank tab. The app claims it once and stores the
  resulting access URL **only in the iPhone Keychain** (`expo-secure-store`) — never in the
  database, the code, or git.
- To avoid counting purchases twice, bank sync only adds transactions from the day after
  your newest CSV transaction; CSV import only adds transactions before that date.
- SimpleFIN sends no categories. The app guesses from your history, and you can tap any
  transaction to change its category (optionally for every transaction from that merchant).

Test the SimpleFIN parsing without a phone:

```bash
npx tsx scripts/test-simplefin.ts ~/path/to/transactions.csv
```

CSV files are git-ignored so bank data never ends up on GitHub.

## Where things are

- `src/app/index.tsx` — "This Month" tab (import, total, categories, transactions)
- `src/app/trends.tsx` — "Trends" tab (average, money in vs. out, vs. last month)
- `src/app/bank.tsx` — "Bank" tab (connect SimpleFIN, sync, account balances)
- `src/lib/` — CSV reading, database, rules and math (no screen code)
- `scripts/check-csv.ts` — prints the same numbers the app shows, for checking

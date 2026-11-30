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
- **Not counted:** category `transfers`, savings accounts (Savings, Emergency Fund,
  Vault, Travel), round-ups, credit-card payments, and cash-advance loans received.
- **Earnin repayments:** only the fee counts (as Financial), because what you bought
  with the advance was already counted. Set `COUNT_FULL_LOAN_REPAYMENT = true` to change.
- **Apple Cash / Zelle / Cash App:** money sent counts as spending ("Sent to People");
  money received counts as money in.
- Category `income` counts as income. Everything else is spending; refunds reduce it.

CSV files are git-ignored so bank data never ends up on GitHub.

## Where things are

- `src/app/index.tsx` — "This Month" tab (import, total, categories, transactions)
- `src/app/trends.tsx` — "Trends" tab (average, savings chart, vs. last month)
- `src/lib/` — CSV reading, database, rules and math (no screen code)
- `scripts/check-csv.ts` — prints the same numbers the app shows, for checking

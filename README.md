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
- Category `transfers`, savings accounts (Savings, Emergency Fund, Vault, Travel),
  round-ups and credit-card payments are **not** counted as spending.
- Category `income` counts as income.
- Everything else is spending. Refunds (positive amounts) reduce it.

CSV files are git-ignored so bank data never ends up on GitHub.

## Where things are

- `src/app/index.tsx` — "This Month" tab (import, total, categories, transactions)
- `src/app/trends.tsx` — "Trends" tab (average, savings chart, vs. last month)
- `src/lib/` — CSV reading, database, rules and math (no screen code)
- `scripts/check-csv.ts` — prints the same numbers the app shows, for checking

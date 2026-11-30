// Usage: npx tsx scripts/check-csv.ts path/to/file.csv
// Prints the same monthly numbers the app will show, so you can compare.
import { readFileSync } from 'node:fs';
import { parseTransactionsCsv } from '../src/lib/csv';
import { categoryLabel } from '../src/lib/rules';
import { formatMoney, monthLabel, summarizeMonth } from '../src/lib/summary';
import { averageSpending, compareCategories, monthlyTotals } from '../src/lib/trends';

const file = process.argv[2];
if (!file) throw new Error('Pass a CSV file path');
const { transactions, badRows, error } = parseTransactionsCsv(readFileSync(file, 'utf8'));
if (error) throw new Error(error);
console.log(`${transactions.length} transactions, unreadable rows: ${badRows.join(', ') || 'none'}`);
console.log(`unique ids: ${new Set(transactions.map((t) => t.id)).size}`);

const months = [...new Set(transactions.map((t) => t.date.slice(0, 7)))].sort().reverse();
for (const m of months) {
  const s = summarizeMonth(transactions.filter((t) => t.date.startsWith(m)));
  console.log(`\n${monthLabel(m)}: spent ${formatMoney(s.spentCents)}, income ${formatMoney(s.incomeCents)}`);
  for (const c of s.byCategory) console.log(`  ${categoryLabel(c.category).padEnd(20)} ${formatMoney(c.cents)}`);
}

// Phase 2: trends
const current = months[0];
const totals = monthlyTotals(transactions, current);
const avg = averageSpending(totals, current);
console.log(`\nAverage monthly spending: ${avg ? formatMoney(avg.cents) : 'n/a'} (from ${avg?.months.join(', ')})`);
for (const m of totals) console.log(`  ${m.month} saved ${formatMoney(m.savedCents)}`);
const [last, prev] = [totals.at(-1), totals.at(-2)];
console.log(`\n${current} vs previous month:`);
for (const c of compareCategories(last, prev)) {
  const arrow = c.diffCents > 0 ? '▲' : c.diffCents < 0 ? '▼' : '=';
  console.log(`  ${categoryLabel(c.category).padEnd(20)} ${formatMoney(c.thisCents).padStart(10)}  ${arrow} ${formatMoney(Math.abs(c.diffCents))}`);
}

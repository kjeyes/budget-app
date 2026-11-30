// Tests the budget helper. Usage: npx tsx scripts/test-budget.ts [your-transactions.csv]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { budgetTotal, fitToTarget, suggestBudget } from '../shared/budget';
import { parseTransactionsCsv } from '../shared/csv';
import { categoryLabel } from '../shared/rules';
import { formatMoney } from '../shared/summary';
import { monthlyTotals } from '../shared/trends';

// fitToTarget trims only flexible categories, in $5 steps
const fit = fitToTarget({ dining_drinks: 50000, shopping: 30000, health_wellness: 40000 }, 100000);
assert.equal(fit.budget.health_wellness, 40000, 'essentials untouched');
assert.ok(fit.fits);
assert.ok(budgetTotal(fit.budget) <= 100000);
assert.equal(fit.budget.dining_drinks % 500, 0);
// Can't fit when essentials alone are over the target
assert.equal(fitToTarget({ health_wellness: 200000, shopping: 1000 }, 100000).fits, false);
// Already under target -> unchanged
assert.deepEqual(fitToTarget({ shopping: 1000 }, 5000).budget, { shopping: 1000 });

const file = process.argv[2];
if (file) {
  const txs = parseTransactionsCsv(readFileSync(file, 'utf8')).transactions;
  const s = suggestBudget(monthlyTotals(txs, '2026-11'), '2026-11');
  assert.ok(s);
  console.log(`Based on ${s.months.join(', ')}: income ${formatMoney(s.averageIncomeCents)}, spent ${formatMoney(s.averageSpentCents)}`);
  const budget = Object.fromEntries(s.categories.map((c) => [c.category, c.suggestedCents]));
  for (const c of s.categories) console.log(`  ${categoryLabel(c.category).padEnd(20)} avg ${formatMoney(c.averageCents).padStart(10)}  suggest ${formatMoney(c.suggestedCents)}`);
  console.log(`Suggested total ${formatMoney(budgetTotal(budget))}`);
  const f = fitToTarget(budget, s.averageIncomeCents);
  console.log(`Fit to income: total ${formatMoney(budgetTotal(f.budget))}, fits=${f.fits}, trimmed ${formatMoney(f.trimmedCents)}`);
}
console.log('All budget tests passed.');

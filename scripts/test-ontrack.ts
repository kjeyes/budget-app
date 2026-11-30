// Tests "Stay on track". Usage: npx tsx scripts/test-ontrack.ts [transactions.csv]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeOnTrack, predictPayday } from '../shared/ontrack';
import { parseTransactionsCsv } from '../shared/csv';
import { categoryLabel } from '../shared/rules';
import { formatMoney as $ } from '../shared/summary';
import type { Transaction } from '../shared/types';

const tx = (date: string, merchant: string, dollars: number, category: string): Transaction => ({
  id: `${date}${merchant}${dollars}`, date, merchant, amountCents: Math.round(dollars * 100), category, account: 'Checking', source: 'csv',
});

// Overspend $60 on shopping; dining/entertainment absorb it; groceries (need) untouched.
const budgets = { shopping: 10000, dining_drinks: 20000, entertainment: 10000, groceries: 30000 };
const month = [tx('2026-12-05', 'Target', -160, 'shopping'), tx('2026-12-06', 'Cafe', -50, 'dining_drinks'), tx('2026-12-06', 'Aldi', -100, 'groceries')];
let r = computeOnTrack({ budgets, monthTransactions: month, allTransactions: month, savingsGoalCents: 20000, debtGoalCents: 10000, today: '2026-12-10' });
assert.equal(r.totalOverCents, 6000);
const cat = (c: string) => r.categories.find((x) => x.category === c)!;
assert.equal(cat('groceries').canSpendCents, 20000, 'needs protected');
assert.equal(cat('shopping').canSpendCents, 0);
// wants left were 150 + 100 = 250; minus 60 = 190
assert.ok(Math.abs(r.wantsCanSpendCents - 19000) <= 200, `wants ${r.wantsCanSpendCents}`);
assert.equal(r.shortfallCents, 0);
assert.equal(r.savingsAfterCents, 20000);

// Overspend more than all wants -> savings then debt take the hit
const big = [...month, tx('2026-12-07', 'Store', -400, 'shopping')];
r = computeOnTrack({ budgets, monthTransactions: big, allTransactions: big, savingsGoalCents: 20000, debtGoalCents: 10000, today: '2026-12-10' });
assert.equal(r.wantsCanSpendCents, 0);
assert.equal(r.shortfallCents, 46000 - 25000);
assert.equal(r.savingsAfterCents, 0);
assert.equal(r.debtAfterCents, 10000 - 1000);

// Payday every 14 days
const pays = [tx('2026-11-06', 'Job', 1200, 'income'), tx('2026-11-20', 'Job', 1200, 'income')];
assert.equal(predictPayday(pays, '2026-11-25'), '2026-12-04');

const file = process.argv[2];
if (file) {
  const all = parseTransactionsCsv(readFileSync(file, 'utf8')).transactions;
  console.log('Predicted next paycheck after 2026-11-29:', predictPayday(all, '2026-11-29'));
  const nov = all.filter((t) => t.date.startsWith('2026-11'));
  const balanced = { dining_drinks: 70500, health_wellness: 29500, shopping: 26500, financial: 24500, sent_to_people: 13000, services: 11500, transportation: 9500, groceries: 7000, gifts_donations: 6500, entertainment: 5500, travel: 2500, other: 2500, education: 1500 };
  const t = computeOnTrack({ budgets: balanced, monthTransactions: nov.filter((x) => x.date <= '2026-11-15'), allTransactions: all, savingsGoalCents: 13375, debtGoalCents: 12500, today: '2026-11-15' });
  console.log(`\nBalanced plan, as of Nov 15: over ${$(t.totalOverCents)} in`, t.overspent.map((o) => `${categoryLabel(o.category)} ${$(o.overCents)}`).join(', '));
  console.log(`wants can spend ${$(t.wantsCanSpendCents)} (${$(t.perDayCents)}/day for ${t.daysLeft} days), needs left ${$(t.needsLeftCents)}, shortfall ${$(t.shortfallCents)}, savings ${$(t.savingsAfterCents)}, debt ${$(t.debtAfterCents)}, payday ${t.nextPayday} → ${t.untilPaydayCents === null ? '-' : $(t.untilPaydayCents)}`);
}
console.log('On-track tests passed.');

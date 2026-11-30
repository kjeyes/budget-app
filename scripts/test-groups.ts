// Shows Bills/Needs/Wants, suggested categories, and this month's bills. Usage: npx tsx scripts/test-groups.ts [csv]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import assert2 from 'node:assert/strict';
import { billsThisMonth } from '../shared/billcheck';
import { findBills } from '../shared/bills';
import { bucketTotals, groupTotals, makeBucketer } from '../shared/buckets';
import { configureCategories } from '../shared/categories';
import { parseTransactionsCsv } from '../shared/csv';
import { formatMoney as $ } from '../shared/summary';
import { suggestCategories } from '../shared/suggestions';

const file = process.argv[2];
if (file) {
  const all = parseTransactionsCsv(readFileSync(file, 'utf8')).transactions;
  const nov = all.filter((t) => t.date.startsWith('2026-11'));
  configureCategories(null);
  let b = makeBucketer(all);
  console.log('November groups:', Object.entries(groupTotals(nov, b)).map(([g, c]) => `${g} ${$(c)}`).join(' · '));
  const sugg = suggestCategories(all, b, [], []);
  console.log('\nSuggestions:');
  for (const s of sugg) console.log(`  ${s.name} (${s.kind}) — ${s.count} purchases, ${$(s.cents)}: ${s.merchants.slice(0, 4).join(', ')}${s.merchants.length > 4 ? '…' : ''}`);
  // Accept "Coffee & Treats": becomes your category; Starbucks purchases then land in it
  configureCategories([{ key: 'coffee_treats', name: 'Coffee & Treats', kind: 'want', sub: true }]);
  const withRule = all.map((t) => (/starbucks/i.test(t.merchant) ? { ...t, category: 'coffee_treats', userCategory: true } : t));
  b = makeBucketer(withRule);
  const nb = bucketTotals(withRule.filter((t) => t.date.startsWith('2026-11')), b);
  console.log('\nAfter accepting Coffee & Treats (Nov):', [...nb].map(([k, c]) => `${k} ${$(c)}`).join(' · '));
  assert.ok(nb.has('coffee_treats'));
  assert.ok(!suggestCategories(withRule, b, [], ['coffee_treats']).some((s) => s.id === 'coffee_treats'), 'dismissed stays dismissed');
  console.log('\nBills this month (as of Nov 29, next payday Dec 7):');
  for (const s of billsThisMonth(all, {}, '2026-11-29', '2026-12-07'))
    console.log(`  ${s.status.padEnd(5)} ${s.merchant.padEnd(26)} ${$(s.cents).padStart(8)}  paid ${s.paidCount}/${s.count}  due ${s.dueOn}${s.beforePayday ? '  (before payday)' : ''}`);
}
// Your bill corrections win over the automatic guess
const billTx = (d: string, m: string, c: number, cat: string) => ({ id: d + m, date: d, merchant: m, amountCents: -c, category: cat, account: '', source: 'csv' });
const sample = [billTx('2026-09-05', 'Gym', 3000, 'health_wellness'), billTx('2026-10-05', 'Gym', 3000, 'health_wellness'), billTx('2026-09-09', 'Rent Co', 90000, 'housing'), billTx('2026-10-11', 'Rent Co', 95000, 'housing')];
configureCategories(null);
assert2.deepEqual(findBills(sample).map((b) => b.merchant), ['Gym']);
assert2.deepEqual(findBills(sample, { gym: false, 'rent co': true }).map((b) => b.merchant), ['Rent Co']);
// Payment plans aren't bills (they're tracked separately)
assert2.deepEqual(findBills([billTx('2026-09-05', 'Afterpay', 2500, 'financial'), billTx('2026-10-05', 'Afterpay', 2500, 'financial')]), []);
console.log('\nGroup tests passed.');

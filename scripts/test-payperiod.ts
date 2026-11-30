// Tests pay periods. Usage: npx tsx scripts/test-payperiod.ts [transactions.csv]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTransactionsCsv } from '../shared/csv';
import { payPeriods, periodBudget, periodLabel } from '../shared/payperiod';
import type { Transaction } from '../shared/types';

const pay = (date: string): Transaction => ({ id: date, date, merchant: 'Job', amountCents: 120000, category: 'income', account: '', source: 'csv' });
const ps = payPeriods([pay('2026-11-06'), pay('2026-11-20')], '2026-11-25');
assert.deepEqual(ps.map((p) => [p.start, p.end, p.estimated]), [['2026-11-06', '2026-11-19', false], ['2026-11-20', '2026-12-03', true]]);
assert.equal(periodBudget({ dining_drinks: 60880 }, ps[1]).dining_drinks, 28000, '14 of 30.44 days');
assert.deepEqual(payPeriods([pay('2026-11-06')], '2026-11-25'), [], 'need 2 paychecks');

const file = process.argv[2];
if (file) {
  const all = parseTransactionsCsv(readFileSync(file, 'utf8')).transactions;
  for (const p of payPeriods(all, '2026-11-29')) console.log(periodLabel(p), p.estimated ? '(current, next payday estimated)' : '');
}
console.log('Pay period tests passed.');

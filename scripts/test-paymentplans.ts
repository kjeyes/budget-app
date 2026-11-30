// Tests payment plan detection. Usage: npx tsx scripts/test-paymentplans.ts [transactions.csv]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTransactionsCsv } from '../shared/csv';
import { detectPaymentPlans, planPaymentsBetween } from '../shared/paymentplans';
import { formatMoney as $ } from '../shared/summary';
import type { Transaction } from '../shared/types';

const t = (date: string, merchant: string, d: number): Transaction => ({ id: date + merchant + d, date, merchant, amountCents: Math.round(d * 100), category: 'financial', account: 'Checking', source: 'csv' });
// A 4-payment plan with 2 paid
let plans = detectPaymentPlans([t('2026-11-01', 'Afterpay', -25), t('2026-11-15', 'Afterpay', -25)], '2026-11-20', null);
assert.equal(plans[0].leftCount, 2);
assert.equal(plans[0].nextDue, '2026-11-29');
assert.deepEqual(planPaymentsBetween(plans, '2026-11-20', '2026-12-20').map((p) => p.date), ['2026-11-29', '2026-12-13']);
// All 4 paid -> done
plans = detectPaymentPlans(['2026-10-01', '2026-10-15', '2026-10-29', '2026-11-12'].map((d) => t(d, 'Afterpay', -25)), '2026-11-20', null);
assert.ok(plans[0].done);
// Your correction wins
plans = detectPaymentPlans([t('2026-11-15', 'Afterpay', -25)], '2026-11-20', null, { 'afterpay:2500:2026-11-15': { done: true } });
assert.ok(plans[0].done && plans[0].edited);
// Advance repaid -> nothing open; second advance open until payday
plans = detectPaymentPlans([t('2026-11-01', 'Earnin', 100), t('2026-11-05', 'Earnin', -105.99), t('2026-11-18', 'Earnin', 100)], '2026-11-20', '2026-11-27');
assert.equal(plans.filter((p) => !p.done).length, 1);
assert.equal(plans.find((p) => !p.done)!.nextDue, '2026-11-27');

const file = process.argv[2];
if (file) {
  const all = parseTransactionsCsv(readFileSync(file, 'utf8')).transactions;
  for (const p of detectPaymentPlans(all, '2026-11-29', '2026-12-07'))
    console.log(`${p.done ? 'done  ' : 'ACTIVE'} ${p.provider.padEnd(9)} ${p.kind.padEnd(12)} ${$(p.paymentCents).padStart(8)}  paid ${p.paidCount}/${p.totalCount}  left ${$(p.leftCents)}  next ${p.nextDue ?? '-'}  (started ${p.startedOn})`);
}
console.log('Payment plan tests passed.');

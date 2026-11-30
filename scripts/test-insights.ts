// Shows what the app would say, using your CSV. Usage: npx tsx scripts/test-insights.ts [transactions.csv] [today]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTransactionsCsv } from '../shared/csv';
import { computeInsight } from '../shared/insights';
import { payPeriods } from '../shared/payperiod';
import { categoryLabel } from '../shared/rules';
import { formatMoney as $ } from '../shared/summary';
import type { Transaction } from '../shared/types';

// Small synthetic check
const tx = (date: string, merchant: string, d: number, category: string): Transaction => ({ id: date + merchant + d, date, merchant, amountCents: Math.round(d * 100), category, account: '', source: 'csv' });
const toy = [tx('2026-11-01', 'Job', 1000, 'income'), tx('2026-11-03', 'Cafe', -50, 'dining_drinks')];
const i0 = computeInsight({ transactions: toy, start: '2026-11-01', end: '2026-11-14', today: '2026-11-04', payPeriod: true });
assert.equal(i0.inCents, 100000);
assert.equal(i0.spentCents, 5000);
assert.equal(i0.leftCents, 95000);
assert.equal(i0.daysLeft, 10);

const file = process.argv[2];
if (file) {
  const all = parseTransactionsCsv(readFileSync(file, 'utf8')).transactions;
  for (const today of [process.argv[3] ?? '2026-11-29', '2026-11-12']) {
    const p = payPeriods(all.filter((t) => t.date <= today), today).at(-1)!;
    const i = computeInsight({ transactions: all.filter((t) => t.date <= today), start: p.start, end: p.end, today, payPeriod: true });
    console.log(`\n=== As of ${today} · pay period ${p.start} – ${p.end}`);
    console.log(`in ${$(i.inCents)} · spent ${$(i.spentCents)} · bills still due ${$(i.billsDueCents)} → LEFT ${$(i.leftCents)} · ${$(i.perDayCents)}/day for ${i.daysLeft} days · projected end ${$(i.projectedEndCents)}`);
    for (const n of i.nudges) console.log(`  [${n.tone}] ${n.text}`);
    console.log('  vs usual:', i.categories.slice(0, 6).map((c) => `${categoryLabel(c.category)} ${$(c.spentCents)} (usual by now ${$(c.usualByNowCents)})`).join('; '));
  }
}
console.log('\nInsight tests passed.');

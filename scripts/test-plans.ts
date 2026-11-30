// Shows the three budget plans for a CSV. Usage: npx tsx scripts/test-plans.ts [transactions.csv] [debt in dollars]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { suggestBudget } from '../shared/budget';
import { parseTransactionsCsv } from '../shared/csv';
import { buildPlan, findBills, findDebtSignals, typicalAverages, type PlanInput } from '../shared/plans';
import { categoryLabel } from '../shared/rules';
import { formatMoney as $ } from '../shared/summary';
import { monthlyTotals } from '../shared/trends';

// Small synthetic check: bills are kept, totals never exceed income
const toy: PlanInput = { incomeCents: 200000, averages: { financial: 50000, dining_drinks: 120000, groceries: 40000 }, bills: [{ merchant: 'Ins', category: 'financial', monthlyCents: 16000, months: 3 }], debtCents: 50000 };
for (const id of ['fifty', 'ahead', 'balanced'] as const) {
  const p = buildPlan(id, toy);
  assert.ok(p.budget.financial >= 16000, 'bill covered');
  assert.ok(p.needsCents + p.wantsCents + p.savingsCents + p.debtPaymentCents <= 200000 + 1);
}

const file = process.argv[2];
if (file) {
  const txs = parseTransactionsCsv(readFileSync(file, 'utf8')).transactions;
  const s = suggestBudget(monthlyTotals(txs, '2026-11'), '2026-11')!;
  const bills = findBills(txs);
  console.log('Bills found:');
  for (const b of bills) console.log(`  ${b.merchant.padEnd(28)} ${categoryLabel(b.category).padEnd(18)} ${$(b.monthlyCents)}/mo (${b.months} months)`);
  const signals = findDebtSignals(txs, s.months);
  console.log('Signals:', signals);
  const typical = typicalAverages(txs, s.months, bills);
  console.log('One-time costs left out:', typical.oneOffs.map((o) => `${o.merchant} ${$(o.cents)} (${o.date})`));
  const input: PlanInput = {
    incomeCents: s.averageIncomeCents,
    averages: typical.averages,
    bills,
    debtCents: Math.round(Number(process.argv[3] ?? 0) * 100),
  };
  console.log(`\nIncome ${$(input.incomeCents)} · spending now ${$(s.averageSpentCents)} · debt ${$(input.debtCents)}`);
  for (const [id, focus] of [['fifty', 'debt'], ['ahead', 'debt'], ['ahead', 'savings'], ['balanced', 'debt']] as const) {
    const p = buildPlan(id, input, focus);
    console.log(`\n${id}${id === 'ahead' ? ` (${focus})` : ''}: needs ${$(p.needsCents)} · wants ${$(p.wantsCents)} · savings ${$(p.savingsCents)} · debt ${$(p.debtPaymentCents)} · payoff ${p.payoffMonths ?? '-'} mo · fits ${p.fits}`);
    console.log('   ' + Object.entries(p.budget).sort((a, b) => b[1] - a[1]).map(([c, v]) => `${categoryLabel(c)} ${$(v)}`).join(', '));
  }
}
console.log('\nPlan tests passed.');

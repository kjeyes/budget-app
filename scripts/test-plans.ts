// Shows the three budget plans for a CSV. Usage: npx tsx scripts/test-plans.ts [transactions.csv] [debt in dollars]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { suggestBudget } from '../shared/budget';
import { parseTransactionsCsv } from '../shared/csv';
import { buildPlan, findBills, findDebtSignals, recommendPlan, typicalAverages, type PlanInput } from '../shared/plans';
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
    console.log(`   split ${p.split.needs}/${p.split.wants}/${p.split.setAside} · ${p.notes.join(' | ')}`);
    console.log('   ' + Object.entries(p.budget).sort((a, b) => b[1] - a[1]).map(([c, v]) => `${categoryLabel(c)} ${$(v)}`).join(', '));
  }
  const all = { fifty: buildPlan('fifty', input), ahead: buildPlan('ahead', input), balanced: buildPlan('balanced', input) };
  const rec = recommendPlan(input, all, s.averageSpentCents, signals.apps);
  console.log('\nRecommended:', rec);
  assert.equal(rec.id, 'ahead', 'overspending + debt -> Get ahead');
}

// Needs over 50%: 50/30/20 keeps needs as they are and shrinks wants to protect the 20%
const heavy: PlanInput = { incomeCents: 200000, averages: { housing: 120000, dining_drinks: 60000 }, bills: [{ merchant: 'Rent', category: 'housing', monthlyCents: 120000, months: 3 }], debtCents: 0 };
const h = buildPlan('fifty', heavy);
assert.equal(h.budget.housing, 120000, 'needs not cut');
assert.equal(h.split.needs, 60);
assert.equal(h.split.wants, 20);
assert.equal(h.split.setAside, 20);
assert.match(h.notes[0], /more than 50%/);
// Living within means: no debt -> Balanced; with debt -> 50/30/20
const calm: PlanInput = { incomeCents: 300000, averages: { groceries: 50000, dining_drinks: 50000 }, bills: [], debtCents: 0 };
const calmPlans = { fifty: buildPlan('fifty', calm), ahead: buildPlan('ahead', calm), balanced: buildPlan('balanced', calm) };
assert.equal(recommendPlan(calm, calmPlans, 100000).id, 'balanced');
assert.equal(recommendPlan({ ...calm, debtCents: 50000 }, calmPlans, 100000).id, 'fifty');
assert.equal(recommendPlan(calm, calmPlans, 400000).id, 'ahead', 'overspending');
assert.equal(recommendPlan({ ...calm, debtCents: 50000 }, calmPlans, 100000, ['Earnin']).id, 'ahead', 'debt + advances');
// High needs (40%+) while overspending -> 50/30/20, not Get ahead
const highNeeds: PlanInput = { incomeCents: 200000, averages: { housing: 90000, dining_drinks: 150000 }, bills: [], debtCents: 50000 };
const hp = { fifty: buildPlan('fifty', highNeeds), ahead: buildPlan('ahead', highNeeds), balanced: buildPlan('balanced', highNeeds) };
assert.equal(hp.fifty.split.needs, 45);
assert.equal(recommendPlan(highNeeds, hp, 240000).id, 'fifty', 'needs 45% + overspending -> 50/30/20');
const lowNeeds: PlanInput = { ...highNeeds, averages: { housing: 70000, dining_drinks: 170000 } };
const lp = { fifty: buildPlan('fifty', lowNeeds), ahead: buildPlan('ahead', lowNeeds), balanced: buildPlan('balanced', lowNeeds) };
assert.equal(recommendPlan(lowNeeds, lp, 240000).id, 'ahead', 'needs 35% + overspending -> Get ahead');
// Your bill corrections win over the automatic guess
const billTx = (d: string, m: string, c: number, cat: string) => ({ id: d + m, date: d, merchant: m, amountCents: -c, category: cat, account: '', source: 'csv' });
const sample = [billTx('2026-09-05', 'Gym', 3000, 'health_wellness'), billTx('2026-10-05', 'Gym', 3000, 'health_wellness'), billTx('2026-09-09', 'Rent Co', 90000, 'housing'), billTx('2026-10-11', 'Rent Co', 95000, 'housing')];
assert.deepEqual(findBills(sample).map((b) => b.merchant), ['Gym'], 'rent varies too much to be auto-detected with 2 months');
assert.deepEqual(findBills(sample, { gym: false, 'rent co': true }).map((b) => b.merchant), ['Rent Co'], 'overrides');
console.log('\nPlan tests passed.');

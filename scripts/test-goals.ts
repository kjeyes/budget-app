// Tests goal progress. Usage: npx tsx scripts/test-goals.ts
import assert from 'node:assert/strict';
import { payoffProgress, saveProgress, spendProgress, type Goal } from '../shared/goals';

const card = { id: 'cap', name: 'VentureOne (7516)', org: 'Capital One', balanceCents: -40000, balanceDate: '2026-12-20' };
const sav = { id: 'sav', name: 'Savings', org: 'SoFi', balanceCents: 60000, balanceDate: '2026-12-20' };
const payoff: Goal = { id: 'g1', type: 'payoff', name: 'Pay off VentureOne', accountId: 'cap', startCents: 50000, createdOn: '2026-11-30' };
const hist = [{ accountId: 'cap', date: '2026-11-30', cents: -50000 }, { accountId: 'cap', date: '2026-12-10', cents: -45000 }];
const p = payoffProgress(payoff, [card], hist, '2026-12-20')!;
assert.equal(p.owedNow, 40000);
assert.equal(p.paidCents, 10000);
assert.equal(Math.round(p.fraction * 100), 20);
assert.equal(p.payoffDate, '2027-03-10', '$100 paid in 20 days = $5/day -> $400 more takes 80 days');
assert.equal(payoffProgress(payoff, [{ ...card, balanceCents: 0 }], hist, '2026-12-20')!.reached, true);

const save: Goal = { id: 'g2', type: 'save', name: 'Save for Dental', accountId: 'sav', targetCents: 100000, targetDate: '2027-02-28', createdOn: '2026-11-30' };
const s = saveProgress(save, [sav], '2026-12-20')!;
assert.equal(Math.round(s.fraction * 100), 60);
assert.equal(s.perPaycheckNeeded, Math.ceil(40000 / 5), '70 days = 5 paychecks');
assert.equal(saveProgress(save, [{ ...sav, balanceCents: 100000 }], '2026-12-20')!.reached, true);

const spend: Goal = { id: 'g3', type: 'spend', name: 'Wants under $300', bucket: 'wants', targetCents: 30000, per: 'period', createdOn: '2026-11-30' };
const ranges = [{ start: '2026-11-09', end: '2026-11-22' }, { start: '2026-11-23', end: '2026-12-06' }];
const sp = spendProgress(spend, ranges, (a) => (a === '2026-11-23' ? 17200 : 41000), (r) => r.start)!;
assert.equal(sp.spentCents, 17200);
assert.deepEqual(sp.history.map((h) => h.under), [false]);
console.log('Goal tests passed.');

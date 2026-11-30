import { useMemo, useState } from 'react';
import { bucketLabel, makeBucketer } from '../../../shared/buckets';
import { subcategories } from '../../../shared/categories';
import { suggestCategories } from '../../../shared/suggestions';
import { merchantKey } from '../../../shared/categorize';
import { usualPerDay } from '../../../shared/insights';
import { payPeriods, periodDays, paydays } from '../../../shared/payperiod';
import { findBills, findDebtSignals } from '../../../shared/plans';
import { categoryLabel, classify } from '../../../shared/rules';
import { currentMonthKey, formatMoney } from '../../../shared/summary';
import { api, type AppData } from '../api';
import { CategoryIcon, makeCategoryColors } from '../categoryStyle';
import { BillsEditor } from '../components/BillsEditor';
import { SuggestionReview } from '../components/SuggestionReview';
import type { Suggestion } from '../../../shared/suggestions';

const noCents = (c: number) => formatMoney(c).replace(/\.\d\d$/, '');
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** No budget to fill in: what the app has learned about your money. */
export function InsightsPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const now = new Date();
  const today = `${currentMonthKey()}-${String(now.getDate()).padStart(2, '0')}`;
  const colors = useMemo(() => makeCategoryColors(data.transactions), [data.transactions]);

  const learned = useMemo(() => {
    const periods = payPeriods(data.transactions, today);
    const past = periods.slice(0, -1).slice(-6);
    const bills = findBills(data.transactions, data.billOverrides);
    const billKeys = new Set(bills.map((b) => merchantKey(b.merchant)));
    const bucketer = makeBucketer(data.transactions, data.billOverrides);
    const usual = usualPerDay(data.transactions, past, billKeys, bucketer.bucketOf);
    const days = past.length ? median(past.map(periodDays)) : 14;
    const paycheckAmounts = paydays(data.transactions).map((d) =>
      data.transactions.filter((t) => t.date === d && classify(t).kind === 'income').reduce((s, t) => s + t.amountCents, 0)
    );
    const months = [...new Set(data.transactions.map((t) => t.date.slice(0, 7)))].sort().slice(-3);
    return {
      past,
      days,
      bills,
      billsTotal: bills.reduce((s, b) => s + b.monthlyCents, 0),
      perPaycheck: [...usual.byCategory.entries()].map(([c, perDay]) => ({ category: c, cents: Math.round(perDay * days) })).filter((c) => c.cents >= 500).sort((a, b) => b.cents - a.cents),
      totalPerPaycheck: Math.round(usual.totalPerDay * days),
      paycheck: median(paycheckAmounts.slice(-6)),
      signals: findDebtSignals(data.transactions, months),
      suggestions: suggestCategories(data.transactions, bucketer, subcategories(), data.dismissedSuggestions ?? []),
    };
  }, [data.transactions, data.billOverrides, data.categories, data.dismissedSuggestions, today]);
  const [error, setError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<Suggestion | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await reload();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <main className="page">
      <h1>Insights</h1>
      <p className="muted" style={{ marginTop: 0 }}>Nothing to fill in. The app learns your usual and lets you know when something changes.</p>

      <section className="card">
        <h2>A usual paycheck</h2>
        <div className="hero-split num" style={{ marginTop: 0 }}>
          <div><span className="label">Comes in</span><strong>{noCents(learned.paycheck)}</strong></div>
          <div><span className="label">You spend</span><strong>{noCents(learned.totalPerPaycheck)}</strong></div>
          <div><span className="label">Bills / month</span><strong>{noCents(learned.billsTotal)}</strong></div>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          Based on your last {learned.past.length || 'few'} paychecks (about every {learned.days} days). Spending here doesn’t include bills.
        </p>
      </section>

      {learned.perPaycheck.length > 0 && (
        <section className="card">
          <div className="title-row">
            <h2>Your usual, per paycheck</h2>
            <a href="#/categories" className="small-link" style={{ marginBottom: 10 }}>Categories ›</a>
          </div>
          {learned.perPaycheck.map((c) => {
            const { color, tint } = colors(c.category);
            return (
              <div key={c.category} className="row">
                <span className="tx-icon" style={{ background: tint, color }}>
                  <CategoryIcon category={c.category} />
                </span>
                <span className="grow">{c.category === 'needs' ? 'Needs — no category' : c.category === 'wants' ? 'Wants — no category' : bucketLabel(c.category)}</span>
                <span className="num">{noCents(c.cents)}</span>
              </div>
            );
          })}
        </section>
      )}

      {error && <div className="banner error">{error}</div>}
      {learned.suggestions.length > 0 && (
        <section className="card">
          <h2>Suggested categories</h2>
          <p className="muted" style={{ marginTop: -4 }}>Optional. Tap Review to pick which purchases go in. “No thanks” keeps them in Needs or Wants.</p>
          {learned.suggestions.map((s) => (
            <div key={s.id} className="row" style={{ alignItems: 'flex-start' }}>
              <div className="grow">
                <div>
                  <strong>{s.name}</strong> <span className="pill">{s.kind === 'need' ? 'Need' : 'Want'}</span>
                </div>
                <div className="muted" style={{ fontSize: 13 }}>
                  {s.merchants.slice(0, 4).join(', ')}
                  {s.merchants.length > 4 ? ` +${s.merchants.length - 4}` : ''} · {s.count} purchases · {noCents(s.cents)}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button className="mini-btn" onClick={() => setReviewing(s)}>Review</button>
                <button className="mini-btn" style={{ background: 'transparent', color: 'var(--muted)' }} onClick={() => act(() => api.dismissSuggestion(s.id))}>No thanks</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {learned.signals.apps.length > 0 && (
        <div className="banner">
          You’ve used {learned.signals.apps.join(', ')} recently. When the app says you’re on pace to have money left, that’s the moment to
          build a cushion so you won’t need them.
        </div>
      )}

      {reviewing && <SuggestionReview suggestion={reviewing} onClose={() => setReviewing(null)} onSaved={reload} />}

      <details className="card" open>
        <summary>
          <strong>Your bills</strong> <span className="muted">· {learned.bills.length} · {noCents(learned.billsTotal)}/month</span>
        </summary>
        <p className="muted">Set aside automatically before showing what’s left.</p>
        <BillsEditor bills={learned.bills} overrides={data.billOverrides} transactions={data.transactions} reload={reload} />
      </details>
    </main>
  );
}

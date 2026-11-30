import { useMemo, useState } from 'react';
import { budgetTotal } from '../../../shared/budget';
import { categoryLabel, classify } from '../../../shared/rules';
import { currentMonthKey, formatMoney, monthLabel, summarizeMonth } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';
import { api, type AppData } from '../api';
import { computeOnTrack } from '../../../shared/ontrack';
import { allCategories, CategorySheet } from '../components/CategorySheet';
import { OnTrackCard } from '../components/OnTrackCard';
import { MonthSwitcher } from '../components/MonthSwitcher';
import { TransactionList } from '../components/TransactionList';

const PLAN_NAMES = { balanced: 'Balanced', fifty: '50/30/20', ahead: 'Get ahead', custom: 'Custom' } as const;

export function ThisMonthPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const thisMonth = currentMonthKey();
  const [month, setMonth] = useState(thisMonth);
  const [picking, setPicking] = useState<Transaction | null>(null);
  const [error, setError] = useState<string | null>(null);

  const monthTxs = useMemo(() => data.transactions.filter((t) => t.date.startsWith(month)), [data.transactions, month]);
  const summary = useMemo(() => summarizeMonth(monthTxs), [monthTxs]);
  const categories = useMemo(() => allCategories(data.transactions), [data.transactions]);

  const budget = budgetTotal(data.budgets);
  const now = new Date();
  const todayKey = `${thisMonth}-${String(now.getDate()).padStart(2, '0')}`;
  const onTrack = useMemo(
    () =>
      month === thisMonth && budget > 0
        ? computeOnTrack({
            budgets: data.budgets,
            monthTransactions: monthTxs,
            allTransactions: data.transactions,
            savingsGoalCents: data.plan?.savingsCents ?? 0,
            debtGoalCents: data.plan?.debtPaymentCents ?? 0,
            today: todayKey,
          })
        : null,
    [month, thisMonth, budget, data, monthTxs, todayKey]
  );
  const hasBudget = budget > 0;
  const left = budget - summary.spentCents;

  // Pace: how much of the month has gone by (only for the current month)
  const today = new Date();
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const pace = month === thisMonth ? today.getDate() / daysInMonth : 1;

  // Budgeted categories with no spending yet still show
  const rows = [
    ...summary.byCategory,
    ...Object.keys(data.budgets)
      .filter((c) => !summary.byCategory.some((s) => s.category === c))
      .map((c) => ({ category: c, cents: 0 })),
  ];

  async function pick(category: string, applyToAll: boolean) {
    const tx = picking;
    setPicking(null);
    if (!tx) return;
    try {
      await api.setCategory(tx, category, applyToAll);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <main className="page">
      <h1>Budget</h1>
      <MonthSwitcher month={month} onChange={setMonth} />
      {error && <div className="banner error">{error}</div>}

      {data.transactions.length === 0 ? (
        <div className="card">
          <h2>No transactions yet</h2>
          <p className="muted">
            Go to <a href="#/settings">Bank &amp; Settings</a> to connect your bank or import a CSV.
          </p>
        </div>
      ) : (
        <>
          {onTrack && <OnTrackCard t={onTrack} />}

          <section className="card">
            <div className="label">Spent{month === thisMonth ? ' so far' : ''}</div>
            <div className="big">{formatMoney(summary.spentCents)}</div>
            {hasBudget ? (
              <>
                <div className="track" style={{ height: 10, marginTop: 8 }}>
                  <div
                    className={`fill ${left < 0 ? 'over' : ''}`}
                    style={{ width: `${Math.min(100, (summary.spentCents / budget) * 100)}%` }}
                  />
                </div>
                <div className="mt" style={{ fontSize: 15 }}>
                  of {formatMoney(budget)} budget ·{' '}
                  <strong className={left < 0 ? 'up' : 'down'}>
                    {left >= 0 ? `${formatMoney(left)} left` : `${formatMoney(-left)} over`}
                  </strong>
                </div>
                {data.plan && (data.plan.savingsCents > 0 || data.plan.debtPaymentCents > 0) && (
                  <div className="muted mt">
                    {PLAN_NAMES[data.plan.id]} plan · set aside{' '}
                    {[
                      data.plan.savingsCents > 0 ? `${formatMoney(data.plan.savingsCents)} for savings` : '',
                      data.plan.debtPaymentCents > 0 ? `${formatMoney(data.plan.debtPaymentCents)} for debt` : '',
                    ]
                      .filter(Boolean)
                      .join(' and ')}{' '}
                    this month
                  </div>
                )}
                {month === thisMonth && left > 0 && (
                  <div className="muted mt">
                    {Math.round(pace * 100)}% of the month is gone and you've used{' '}
                    {Math.round((summary.spentCents / budget) * 100)}% of your budget.
                  </div>
                )}
              </>
            ) : (
              <div className="muted">
                Income {formatMoney(summary.incomeCents)} · <a href="#/budget">Set up a budget</a>
              </div>
            )}
          </section>

          <section className="card">
            <div className="title-row">
              <h2>By category</h2>
              <a href="#/categories" className="small-link">
                Fix categories ›
              </a>
            </div>
            {rows.length === 0 && <div className="muted">No spending in {monthLabel(month)}.</div>}
            {rows.map((c) => {
              const b = data.budgets[c.category];
              const share = b ? c.cents / b : summary.spentCents > 0 ? c.cents / summary.spentCents : 0;
              const over = b !== undefined && c.cents > b;
              return (
                <div key={c.category} className="cat-row">
                  <div className="line">
                    <span>{categoryLabel(c.category)}</span>
                    <span className="num">{formatMoney(c.cents)}</span>
                  </div>
                  <div className="track">
                    <div className={`fill ${over ? 'over' : ''}`} style={{ width: `${Math.min(100, share * 100)}%` }} />
                  </div>
                  {b !== undefined && (
                    <div className={`sub num ${over ? 'up' : ''}`}>
                      {over ? `${formatMoney(c.cents - b)} over` : `${formatMoney(b - c.cents)} left`} of {formatMoney(b)}
                      {(() => {
                        const adj = onTrack?.categories.find((x) => x.category === c.category);
                        return adj && !over && adj.canSpendCents < b - c.cents ? (
                          <strong> · spend up to {formatMoney(adj.canSpendCents)} to stay on track</strong>
                        ) : null;
                      })()}
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <TransactionList key={month} transactions={monthTxs} onPick={setPicking} />
        </>
      )}

      <CategorySheet
        target={
          picking
            ? {
                merchant: picking.merchant,
                id: picking.id,
                subtitle: `${formatMoney(picking.amountCents)} · ${picking.date}`,
                current: classify(picking).kind === 'transfer' && picking.category === 'transfers' ? 'transfers' : classify(picking).category,
              }
            : null
        }
        categories={categories}
        onPick={pick}
        onClose={() => setPicking(null)}
      />
    </main>
  );
}

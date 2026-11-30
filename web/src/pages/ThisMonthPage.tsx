import { useMemo, useState } from 'react';
import { budgetTotal } from '../../../shared/budget';
import { computeOnTrack } from '../../../shared/ontrack';
import { categoryLabel, classify } from '../../../shared/rules';
import { currentMonthKey, formatMoney, monthLabel, summarizeMonth } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';
import { api, type AppData } from '../api';
import { CategoryIcon, makeCategoryColors } from '../categoryStyle';
import { allCategories, CategorySheet } from '../components/CategorySheet';
import { DailyBars } from '../components/DailyBars';
import { ensureCategory } from './CategoriesPage';
import { categoryDefs } from '../../../shared/categories';
import { daysBetween, payPeriods, periodBudget, periodLabel, scaleToPeriod } from '../../../shared/payperiod';
import { Donut, type Slice } from '../components/Donut';
import { MonthSwitcher } from '../components/MonthSwitcher';
import { TransactionList } from '../components/TransactionList';

/** $1,234.56 -> big "$1,234" + small ".56" */
function SplitMoney({ cents }: { cents: number }) {
  const [whole, frac] = formatMoney(cents).split('.');
  return (
    <>
      {whole}
      <span className="cents">.{frac}</span>
    </>
  );
}

export function ThisMonthPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const thisMonth = currentMonthKey();
  const [month, setMonth] = useState(thisMonth);
  const [picking, setPicking] = useState<Transaction | null>(null);
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allEnvelopes, setAllEnvelopes] = useState(false);

  const now = new Date();
  const todayKey = `${thisMonth}-${String(now.getDate()).padStart(2, '0')}`;

  // Pay period (paycheck to paycheck) or calendar month — remembered on this device
  const periods = useMemo(() => payPeriods(data.transactions, todayKey), [data.transactions, todayKey]);
  const [view, setViewState] = useState<'period' | 'month'>(() => {
    try {
      return localStorage.getItem('budget.view') === 'month' ? 'month' : 'period';
    } catch {
      return 'period';
    }
  });
  const setView = (v: 'period' | 'month') => {
    setViewState(v);
    try {
      localStorage.setItem('budget.view', v);
    } catch {
      // private browsing: just don't remember
    }
  };
  const [periodIdx, setPeriodIdx] = useState<number | null>(null); // null = current pay period
  const period = view === 'period' && periods.length > 0 ? periods[periodIdx ?? periods.length - 1] : null;
  const [my, mm] = month.split('-').map(Number);
  const range = period ?? { start: `${month}-01`, end: `${month}-${String(new Date(my, mm, 0).getDate()).padStart(2, '0')}` };
  const span = period ? 'this paycheck' : 'this month';

  const monthTxs = useMemo(
    () => data.transactions.filter((t) => t.date >= range.start && t.date <= range.end),
    [data.transactions, range.start, range.end]
  );
  const summary = useMemo(() => summarizeMonth(monthTxs), [monthTxs]);
  const categories = useMemo(() => allCategories(data.transactions), [data.transactions]);
  const colors = useMemo(() => makeCategoryColors(data.transactions), [data.transactions]);

  // Budgets for this view: monthly, or scaled to the pay period's length
  const budgets = useMemo(() => (period ? periodBudget(data.budgets, period) : data.budgets), [period, data.budgets]);
  const budget = budgetTotal(budgets);
  const isNow = todayKey >= range.start && todayKey <= range.end;
  const onTrack = useMemo(
    () =>
      isNow && budget > 0
        ? computeOnTrack({
            budgets,
            monthTransactions: monthTxs.filter((t) => t.date <= todayKey),
            allTransactions: data.transactions,
            savingsGoalCents: period ? scaleToPeriod(data.plan?.savingsCents ?? 0, period) : data.plan?.savingsCents ?? 0,
            debtGoalCents: period ? scaleToPeriod(data.plan?.debtPaymentCents ?? 0, period) : data.plan?.debtPaymentCents ?? 0,
            today: todayKey,
            endDate: period?.end,
          })
        : null,
    [isNow, budget, budgets, data, monthTxs, todayKey, period]
  );

  // Donut: top 5 categories + everything else as "Other"
  const slices: Slice[] = useMemo(() => {
    const top = summary.byCategory.slice(0, 5).map((c) => ({
      key: c.category,
      label: categoryLabel(c.category),
      cents: c.cents,
      color: colors(c.category).color,
    }));
    const rest = summary.byCategory.slice(5).reduce((s, c) => s + c.cents, 0);
    return rest > 0 ? [...top, { key: '_other', label: 'Everything else', cents: rest, color: 'var(--c-other)' }] : top;
  }, [summary, colors]);

  // Envelope cards: every budgeted category (plus any with spending but no budget)
  const spentBy = new Map(summary.byCategory.map((c) => [c.category, c.cents]));
  const envelopes = [...new Set([...Object.keys(budgets), ...summary.byCategory.map((c) => c.category)])]
    .map((cat) => ({ cat, budget: budgets[cat] ?? 0, spent: spentBy.get(cat) ?? 0 }))
    .filter((e) => e.budget > 0 || e.spent > 0)
    .sort((a, b) => b.budget - a.budget || b.spent - a.spent);

  const daysToPayday = period && isNow
    ? daysBetween(todayKey, period.end) + 1
    : onTrack?.nextPayday
      ? daysBetween(todayKey, onTrack.nextPayday)
      : null;

  async function pick(category: string, applyToAll: boolean) {
    const tx = picking;
    setPicking(null);
    if (!tx) return;
    try {
      await ensureCategory(category, categoryDefs(data.transactions.map((t) => t.category)));
      await api.setCategory(tx, category, applyToAll);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const categoryTxs = openCategory ? monthTxs.filter((t) => classify(t).kind === 'spending' && classify(t).category === openCategory) : [];

  return (
    <main className="page">
      <div className="muted">{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      <h1>{period ? (isNow ? 'This paycheck' : 'Pay period') : isNow ? 'This month' : monthLabel(month).split(' ')[0]}</h1>
      {periods.length > 0 && (
        <div className="segmented" role="group" aria-label="View" style={{ margin: '4px 0 12px' }}>
          <button className={view === 'period' ? 'on' : ''} onClick={() => setView('period')}>Pay period</button>
          <button className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>Month</button>
        </div>
      )}
      {period ? (
        <div className="month-switcher">
          <button
            onClick={() => setPeriodIdx(Math.max(0, (periodIdx ?? periods.length - 1) - 1))}
            disabled={(periodIdx ?? periods.length - 1) === 0}
            aria-label="Previous pay period"
          >
            ‹
          </button>
          <span>{periodLabel(period)}</span>
          <button
            onClick={() => setPeriodIdx(Math.min(periods.length - 1, (periodIdx ?? periods.length - 1) + 1))}
            disabled={(periodIdx ?? periods.length - 1) === periods.length - 1}
            aria-label="Next pay period"
          >
            ›
          </button>
        </div>
      ) : (
        <MonthSwitcher month={month} onChange={setMonth} />
      )}
      {error && <div className="banner error">{error}</div>}

      {data.transactions.length === 0 ? (
        <div className="card">
          <h2>No purchases yet</h2>
          <p className="muted" style={{ margin: 0 }}>
            Connect your bank or import a CSV in <a href="#/settings">Settings</a>.
          </p>
        </div>
      ) : (
        <>
          {/* Hero: the one number that matters */}
          <section className="card hero">
            {onTrack ? (
              <>
                <div className="label">Safe to spend</div>
                <div className="hero-amount">
                  <SplitMoney cents={onTrack.wantsCanSpendCents} />
                </div>
                <div className="status">
                  <span className={`dot ${onTrack.overspent.length ? 'bad' : 'good'}`} />
                  {onTrack.overspent.length ? `Over in ${onTrack.overspent.length} ${onTrack.overspent.length === 1 ? 'category' : 'categories'}` : 'On track'}
                  {onTrack.wantsCanSpendCents > 0 && ` · ${formatMoney(onTrack.perDayCents)}/day`}
                  {daysToPayday !== null && ` · payday in ${daysToPayday} day${daysToPayday === 1 ? '' : 's'}`}
                </div>
                {onTrack.overspent.length > 0 && (
                  <p className="muted" style={{ margin: '10px 0 0' }}>
                    {onTrack.shortfallCents === 0
                      ? 'Your other wants were lowered to cover it — needs and goals are safe.'
                      : onTrack.beyondGoalsCents > 0
                        ? `${formatMoney(onTrack.shortfallCents)} more than your wants can cover. Savings and debt goals are paused ${span}.`
                        : `Savings ${span} drops to ${formatMoney(onTrack.savingsAfterCents)} to cover it.`}
                  </p>
                )}
              </>
            ) : (
              <>
                <div className="label">Spent</div>
                <div className="hero-amount">
                  <SplitMoney cents={summary.spentCents} />
                </div>
                <div className="status">
                  Income {formatMoney(summary.incomeCents)}
                  {budget === 0 && (
                    <>
                      {' '}
                      · <a href="#/budget">Set up a budget</a>
                    </>
                  )}
                </div>
              </>
            )}
            {budget > 0 && (
              <>
                <div className="track" style={{ marginTop: 14, height: 8 }}>
                  <div
                    className={`fill ${summary.spentCents > budget ? 'over' : ''}`}
                    style={{ width: `${Math.min(100, (summary.spentCents / budget) * 100)}%` }}
                  />
                </div>
                <div className="hero-foot num">
                  <span>Spent {formatMoney(summary.spentCents)}</span>
                  <span>Budget {formatMoney(budget)}</span>
                </div>
              </>
            )}
          </section>

          <section className="card">
            <DailyBars start={range.start} end={range.end} transactions={monthTxs} today={isNow ? todayKey : null} />
          </section>

          {slices.length > 0 && (
            <section className="card">
              <div className="title-row">
                <h2>Where it went</h2>
                <a href="#/categories" className="small-link" style={{ marginBottom: 10 }}>
                  Fix categories ›
                </a>
              </div>
              <Donut slices={slices} centerLabel="Spent" centerCents={summary.spentCents} />
            </section>
          )}

          {envelopes.length > 0 && (
            <>
              <div className="section-title">
                <h2>{budget > 0 ? 'Budgets' : 'Categories'}</h2>
                <span className="muted">{envelopes.length}</span>
              </div>
              <div className="envelopes">
                {envelopes.slice(0, allEnvelopes ? undefined : 6).map((e) => {
                  const { color, tint } = colors(e.cat);
                  const left = e.budget - e.spent;
                  const pctLeft = e.budget > 0 ? Math.max(0, Math.min(100, (left / e.budget) * 100)) : 0;
                  const badge = e.budget === 0 ? null : left < 0 ? 'Over' : pctLeft <= 20 ? 'Low' : `${Math.round(100 - pctLeft)}%`;
                  return (
                    <button
                      key={e.cat}
                      className="env"
                      onClick={() => setOpenCategory(e.cat)}
                      style={{
                        background:
                          e.budget > 0
                            ? `linear-gradient(to top, color-mix(in srgb, ${color} 26%, ${tint}) ${pctLeft}%, ${tint} ${pctLeft}%)`
                            : tint,
                      }}
                    >
                      <div className="env-top">
                        <span className="env-icon" style={{ background: color }}>
                          <CategoryIcon category={e.cat} />
                        </span>
                        {badge && <span className="env-badge">{badge}</span>}
                      </div>
                      <div className="env-name">{categoryLabel(e.cat)}</div>
                      {e.budget > 0 ? (
                        <>
                          <div className="env-amount" style={left < 0 ? { color: 'var(--up)' } : undefined}>
                            {formatMoney(Math.abs(left)).replace(/\.\d\d$/, '')}
                          </div>
                          <div className="env-sub">
                            {left < 0 ? 'over' : 'left'} of {formatMoney(e.budget).replace(/\.\d\d$/, '')}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="env-amount">{formatMoney(e.spent).replace(/\.\d\d$/, '')}</div>
                          <div className="env-sub">spent · no budget</div>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
              {envelopes.length > 6 && (
                <button className="link-btn" onClick={() => setAllEnvelopes(!allEnvelopes)}>
                  {allEnvelopes ? 'Show fewer' : `Show all ${envelopes.length}`}
                </button>
              )}
            </>
          )}

          <div className="section-title">
            <h2>Recent</h2>
            <span className="muted">Tap to change category</span>
          </div>
          <TransactionList key={range.start} transactions={monthTxs} onPick={setPicking} colors={colors} limit={10} />
        </>
      )}

      {/* One category's purchases this month */}
      {openCategory && !picking && (
        <div className="sheet-backdrop" onClick={() => setOpenCategory(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={categoryLabel(openCategory)} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <span className="env-icon" style={{ background: colors(openCategory).color, width: 40, height: 40 }}>
                <CategoryIcon category={openCategory} />
              </span>
              <div className="grow">
                <h2>{categoryLabel(openCategory)}</h2>
                <div className="muted num">
                  {formatMoney(spentBy.get(openCategory) ?? 0)} spent
                  {budgets[openCategory] ? ` of ${formatMoney(budgets[openCategory])}` : ''}
                  {onTrack?.categories.find((c) => c.category === openCategory)?.canSpendCents
                    ? ` · can spend ${formatMoney(onTrack.categories.find((c) => c.category === openCategory)!.canSpendCents)} more`
                    : ''}
                </div>
              </div>
              <button className="link-btn" style={{ width: 'auto', padding: '4px 0' }} onClick={() => setOpenCategory(null)}>
                Done
              </button>
            </div>
            <TransactionList transactions={categoryTxs} onPick={setPicking} colors={colors} limit={50} />
          </div>
        </div>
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

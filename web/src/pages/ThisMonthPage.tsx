import { useMemo, useState } from 'react';
import { categoryDefs } from '../../../shared/categories';
import { computeInsight, lastPeriodRecap, type Nudge } from '../../../shared/insights';
import { daysBetween, payPeriods, periodLabel } from '../../../shared/payperiod';
import { categoryLabel, classify } from '../../../shared/rules';
import { currentMonthKey, formatMoney, monthLabel, summarizeMonth } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';
import { api, type AppData } from '../api';
import { CategoryIcon, makeCategoryColors } from '../categoryStyle';
import { allCategories, CategorySheet } from '../components/CategorySheet';
import { DailyBars } from '../components/DailyBars';
import { Donut, type Slice } from '../components/Donut';
import { MonthSwitcher } from '../components/MonthSwitcher';
import { TransactionList } from '../components/TransactionList';
import { ensureCategory } from './CategoriesPage';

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

const noCents = (c: number) => formatMoney(c).replace(/\.\d\d$/, '');

export function ThisMonthPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const thisMonth = currentMonthKey();
  const [month, setMonth] = useState(thisMonth);
  const [picking, setPicking] = useState<Transaction | null>(null);
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allCards, setAllCards] = useState(false);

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
  const idx = periodIdx ?? periods.length - 1;
  const period = view === 'period' && periods.length > 0 ? periods[idx] : null;
  const [my, mm] = month.split('-').map(Number);
  const range = period ?? { start: `${month}-01`, end: `${month}-${String(new Date(my, mm, 0).getDate()).padStart(2, '0')}` };
  const word = period ? 'paycheck' : 'month';
  const isNow = todayKey >= range.start && todayKey <= range.end;

  const rangeTxs = useMemo(
    () => data.transactions.filter((t) => t.date >= range.start && t.date <= range.end),
    [data.transactions, range.start, range.end]
  );
  const summary = useMemo(() => summarizeMonth(rangeTxs), [rangeTxs]);
  const categories = useMemo(() => allCategories(data.transactions), [data.transactions]);
  const colors = useMemo(() => makeCategoryColors(data.transactions), [data.transactions]);

  // What the app has noticed — no budgets needed
  const insight = useMemo(
    () =>
      computeInsight({
        transactions: data.transactions,
        start: range.start,
        end: range.end,
        today: todayKey,
        billOverrides: data.billOverrides,
        payPeriod: !!period,
      }),
    [data.transactions, data.billOverrides, range.start, range.end, todayKey, period]
  );
  const nudges: Nudge[] = [...insight.nudges];
  const recap = period && isNow ? lastPeriodRecap(data.transactions, periods) : null;
  if (recap && daysBetween(range.start, todayKey) <= 3) {
    nudges.unshift({
      tone: recap.cents >= 0 ? 'good' : 'info',
      text: recap.cents >= 0 ? `Last paycheck (${recap.label}) you ended ${noCents(recap.cents)} ahead.` : `Last paycheck (${recap.label}) went ${noCents(-recap.cents)} past what came in.`,
    });
  }

  const slices: Slice[] = useMemo(() => {
    const top = summary.byCategory.slice(0, 5).map((c) => ({ key: c.category, label: categoryLabel(c.category), cents: c.cents, color: colors(c.category).color }));
    const rest = summary.byCategory.slice(5).reduce((s, c) => s + c.cents, 0);
    return rest > 0 ? [...top, { key: '_other', label: 'Everything else', cents: rest, color: 'var(--c-other)' }] : top;
  }, [summary, colors]);

  const spentBy = new Map(summary.byCategory.map((c) => [c.category, c.cents]));
  const daysToPayday = period && isNow ? daysBetween(todayKey, period.end) + 1 : null;
  const left = insight.leftCents;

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

  const categoryTxs = openCategory ? rangeTxs.filter((t) => classify(t).kind === 'spending' && classify(t).category === openCategory) : [];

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
          <button onClick={() => setPeriodIdx(Math.max(0, idx - 1))} disabled={idx === 0} aria-label="Previous pay period">‹</button>
          <span>{periodLabel(period)}</span>
          <button onClick={() => setPeriodIdx(Math.min(periods.length - 1, idx + 1))} disabled={idx === periods.length - 1} aria-label="Next pay period">›</button>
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
          {/* Hero: what's left — worked out for you */}
          <section className="card hero">
            {isNow ? (
              <>
                <div className="label">{left >= 0 ? `Left from this ${word}` : `Past this ${word} by`}</div>
                <div className="hero-amount" style={left < 0 ? { color: 'var(--up)' } : undefined}>
                  <SplitMoney cents={Math.abs(left)} />
                </div>
                <div className="status">
                  {left > 0 && insight.daysLeft > 0 && `≈ ${noCents(insight.perDayCents)}/day`}
                  {daysToPayday !== null && `${left > 0 ? ' · ' : ''}payday in ${daysToPayday} day${daysToPayday === 1 ? '' : 's'}`}
                </div>
              </>
            ) : (
              <>
                <div className="label">Spent</div>
                <div className="hero-amount">
                  <SplitMoney cents={summary.spentCents} />
                </div>
                <div className="status">
                  {summary.incomeCents - summary.spentCents >= 0
                    ? `Ended ${noCents(summary.incomeCents - summary.spentCents)} ahead`
                    : `Went ${noCents(summary.spentCents - summary.incomeCents)} past what came in`}
                </div>
              </>
            )}
            <div className="hero-split num">
              <div><span className="label">In</span><strong>{noCents(isNow ? insight.inCents : summary.incomeCents)}</strong></div>
              <div><span className="label">Spent</span><strong>{noCents(isNow ? insight.spentCents : summary.spentCents)}</strong></div>
              {isNow && insight.billsDueCents > 0 && (
                <div><span className="label">Bills to come</span><strong>{noCents(insight.billsDueCents)}</strong></div>
              )}
            </div>
          </section>

          {isNow && nudges.length > 0 && (
            <section className="card">
              <h2>Heads up</h2>
              <ul className="nudges">
                {nudges.map((n, i) => (
                  <li key={i} className={`nudge ${n.tone}`} onClick={() => n.category && setOpenCategory(n.category)}>
                    <span className="nudge-dot" aria-hidden="true">{n.tone === 'alert' ? '!' : n.tone === 'good' ? '✓' : 'i'}</span>
                    <span>{n.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <DailyBars start={range.start} end={range.end} transactions={rangeTxs} today={isNow ? todayKey : null} />
          </section>

          {slices.length > 0 && (
            <section className="card">
              <div className="title-row">
                <h2>Where it went</h2>
                <a href="#/categories" className="small-link" style={{ marginBottom: 10 }}>Categories ›</a>
              </div>
              <Donut slices={slices} centerLabel="Spent" centerCents={summary.spentCents} />
            </section>
          )}

          {/* Each category compared with your usual — nothing to fill in */}
          {insight.categories.length > 0 && isNow && (
            <>
              <div className="section-title">
                <h2>Compared with your usual</h2>
                <span className="muted">bills not included</span>
              </div>
              <div className="envelopes">
                {insight.categories.slice(0, allCards ? undefined : 6).map((c) => {
                  const { color, tint } = colors(c.category);
                  const pct = c.usualFullCents > 0 ? Math.min(100, (c.spentCents / c.usualFullCents) * 100) : c.spentCents > 0 ? 100 : 0;
                  const diff = c.spentCents - c.usualByNowCents;
                  const badge = c.usualByNowCents === 0 ? (c.spentCents > 0 ? 'New' : null) : diff > Math.max(2500, c.usualByNowCents * 0.3) ? 'Above usual' : diff < -c.usualByNowCents * 0.3 ? 'Under' : 'Usual';
                  return (
                    <button
                      key={c.category}
                      className="env"
                      onClick={() => setOpenCategory(c.category)}
                      style={{ background: `linear-gradient(to top, color-mix(in srgb, ${color} 26%, ${tint}) ${pct}%, ${tint} ${pct}%)` }}
                    >
                      <div className="env-top">
                        <span className="env-icon" style={{ background: color }}>
                          <CategoryIcon category={c.category} />
                        </span>
                        {badge && <span className="env-badge">{badge}</span>}
                      </div>
                      <div className="env-name">{categoryLabel(c.category)}</div>
                      <div className="env-amount">{noCents(c.spentCents)}</div>
                      <div className="env-sub">usually {noCents(c.usualByNowCents)} by now</div>
                    </button>
                  );
                })}
              </div>
              {insight.categories.length > 6 && (
                <button className="link-btn" onClick={() => setAllCards(!allCards)}>
                  {allCards ? 'Show fewer' : `Show all ${insight.categories.length}`}
                </button>
              )}
            </>
          )}

          <div className="section-title">
            <h2>Recent</h2>
            <span className="muted">Tap to change category</span>
          </div>
          <TransactionList key={range.start} transactions={rangeTxs} onPick={setPicking} colors={colors} limit={10} />
        </>
      )}

      {/* One category's purchases in this period */}
      {openCategory && !picking && (
        <div className="sheet-backdrop" onClick={() => setOpenCategory(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={categoryLabel(openCategory)} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <span className="env-icon" style={{ background: colors(openCategory).color, width: 40, height: 40 }}>
                <CategoryIcon category={openCategory} />
              </span>
              <div className="grow">
                <h2>{categoryLabel(openCategory)}</h2>
                <div className="muted num">{formatMoney(spentBy.get(openCategory) ?? 0)} this {word}</div>
              </div>
              <button className="link-btn" style={{ width: 'auto', padding: '4px 0' }} onClick={() => setOpenCategory(null)}>Done</button>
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

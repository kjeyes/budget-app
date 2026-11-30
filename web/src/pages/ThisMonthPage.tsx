import { useMemo, useState } from 'react';
import { billsThisMonth } from '../../../shared/billcheck';
import { bucketLabel, bucketTotals, groupOf, groupTotals, makeBucketer, type Group } from '../../../shared/buckets';
import { isNeed, subcategories } from '../../../shared/categories';
import { computeInsight, lastPeriodRecap, type Nudge } from '../../../shared/insights';
import { addDays, daysBetween, payPeriods, periodLabel } from '../../../shared/payperiod';
import { classify } from '../../../shared/rules';
import { currentMonthKey, formatMoney, monthLabel } from '../../../shared/summary';
import { suggestCategories } from '../../../shared/suggestions';
import type { Transaction } from '../../../shared/types';
import { api, type AppData } from '../api';
import { CategoryIcon, makeCategoryColors } from '../categoryStyle';
import { allCategories, CategorySheet } from '../components/CategorySheet';
import { DailyBars } from '../components/DailyBars';
import { Donut, type Slice } from '../components/Donut';
import { MonthSwitcher } from '../components/MonthSwitcher';
import { SuggestionReview } from '../components/SuggestionReview';
import { TransactionList } from '../components/TransactionList';
import { merchantKey } from '../../../shared/categorize';
import type { Suggestion } from '../../../shared/suggestions';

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
const short = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const GROUP_LABEL: Record<Group, string> = { bills: 'Bills', needs: 'Needs', wants: 'Wants' };

/** Money in over a whole (past) period. */
function groupInMade(txs: Transaction[]): number {
  return txs.reduce((s, t) => (classify(t).kind === 'income' ? s + classify(t).cents : s), 0);
}

export function ThisMonthPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const thisMonth = currentMonthKey();
  const [month, setMonth] = useState(thisMonth);
  const [picking, setPicking] = useState<Transaction | null>(null);
  const [openBucket, setOpenBucket] = useState<string | null>(null);
  const [openGroup, setOpenGroup] = useState<Group | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allCards, setAllCards] = useState(false);
  const [allBills, setAllBills] = useState(false);
  const [reviewing, setReviewing] = useState<Suggestion | null>(null);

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
  const [periodIdx, setPeriodIdx] = useState<number | null>(null);
  const idx = periodIdx ?? periods.length - 1;
  const period = view === 'period' && periods.length > 0 ? periods[idx] : null;
  const [my, mm] = month.split('-').map(Number);
  const range = period ?? { start: `${month}-01`, end: `${month}-${String(new Date(my, mm, 0).getDate()).padStart(2, '0')}` };
  const word = period ? 'paycheck' : 'month';
  const isNow = todayKey >= range.start && todayKey <= range.end;

  const rangeTxs = useMemo(() => data.transactions.filter((t) => t.date >= range.start && t.date <= range.end), [data.transactions, range.start, range.end]);
  const categories = allCategories();
  const colors = useMemo(() => makeCategoryColors(data.transactions), [data.transactions]);
  const bucketer = useMemo(() => makeBucketer(data.transactions, data.billOverrides), [data.transactions, data.billOverrides, data.categories]);

  // What's left and what the app noticed — no budgets needed
  const insight = useMemo(
    () =>
      computeInsight({
        transactions: data.transactions,
        start: range.start,
        end: range.end,
        today: todayKey,
        billOverrides: data.billOverrides,
        payPeriod: !!period,
        keyOf: bucketer.bucketOf,
      }),
    [data.transactions, data.billOverrides, range.start, range.end, todayKey, period, bucketer]
  );
  const nudges: Nudge[] = [...insight.nudges];
  const recap = period && isNow ? lastPeriodRecap(data.transactions, periods) : null;
  if (recap && daysBetween(range.start, todayKey) <= 3) {
    nudges.push({
      tone: recap.cents >= 0 ? 'good' : 'info',
      text: recap.cents >= 0 ? `Last paycheck (${recap.label}) you ended ${noCents(recap.cents)} ahead.` : `Last paycheck (${recap.label}) went ${noCents(-recap.cents)} past what came in.`,
    });
  }

  // This month's bills, with the ones due before payday highlighted
  const nextPayday = periods.length ? addDays(periods[periods.length - 1].end, 1) : null;
  const bills = useMemo(() => billsThisMonth(data.transactions, data.billOverrides, todayKey, nextPayday), [data.transactions, data.billOverrides, todayKey, nextPayday]);
  const billsPaid = bills.filter((b) => b.status === 'paid').length;
  const billsLeft = bills.filter((b) => b.status !== 'paid').reduce((s, b) => s + Math.max(0, b.cents - b.paidCents), 0);
  for (const b of bills.filter((x) => x.status === 'late')) {
    nudges.unshift({ tone: 'alert', text: `${b.merchant} usually comes out around ${short(b.dueOn)} and hasn’t yet. Worth checking it’s paid.` });
  }

  // A suggested category (you can say No thanks)
  const suggestions = useMemo(
    () => suggestCategories(data.transactions, bucketer, subcategories(), data.dismissedSuggestions ?? []),
    [data.transactions, bucketer, data.dismissedSuggestions]
  );
  const suggestion = suggestions[0];

  const groups = groupTotals(rangeTxs, bucketer);
  const slices: Slice[] = (['bills', 'needs', 'wants'] as Group[])
    .map((g) => ({ key: g, label: GROUP_LABEL[g], cents: groups[g], color: colors(g).color }))
    .filter((s) => s.cents > 0);
  const spent = groups.bills + groups.needs + groups.wants;
  const daysToPayday = period && isNow ? daysBetween(todayKey, period.end) + 1 : null;
  const left = insight.leftCents;
  // Made = money in (paychecks, money from people…), Spent = bills + needs + wants (so far, if this is the current period)
  const made = isNow ? insight.inCents : groupInMade(rangeTxs);
  const spentSoFar = isNow ? insight.spentCents : spent;
  const msMax = Math.max(1, made, spentSoFar);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      await reload();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function pick(category: string, applyToAll: boolean) {
    const tx = picking;
    setPicking(null);
    if (tx) await act(() => api.setCategory(tx, category, applyToAll));
  }

  const listFor = (pred: (b: string) => boolean) => rangeTxs.filter((t) => {
    const b = bucketer.bucketOf(t);
    return b !== null && pred(b);
  });
  const sheetTxs = openBucket ? listFor((b) => b === openBucket) : openGroup ? listFor((b) => groupOf(b) === openGroup) : [];
  const groupBreakdown = openGroup
    ? [...bucketTotals(listFor((b) => groupOf(b) === openGroup), bucketer)].sort((a, b) => b[1] - a[1])
    : [];

  return (
    <main className="page">
      <div className="muted">{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      <h1>Home</h1>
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
          {/* Made vs. spent — per pay period or per month */}
          <section className="card hero">
            {periods.length > 0 && (
              <div className="segmented" role="group" aria-label="View" style={{ marginTop: 0 }}>
                <button className={view === 'period' ? 'on' : ''} onClick={() => setView('period')}>Pay period</button>
                <button className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>Month</button>
              </div>
            )}
            {period ? (
              <div className="month-switcher" style={{ margin: '10px 0 4px' }}>
                <button onClick={() => setPeriodIdx(Math.max(0, idx - 1))} disabled={idx === 0} aria-label="Previous pay period">‹</button>
                <span>{periodLabel(period)}</span>
                <button onClick={() => setPeriodIdx(Math.min(periods.length - 1, idx + 1))} disabled={idx === periods.length - 1} aria-label="Next pay period">›</button>
              </div>
            ) : (
              <div style={{ margin: '10px 0 4px' }}>
                <MonthSwitcher month={month} onChange={setMonth} />
              </div>
            )}

            <div className="ms">
              <div>
                <div className="label">Made</div>
                <div className="ms-amt">{noCents(made)}</div>
              </div>
              <div>
                <div className="label">Spent</div>
                <div className="ms-amt">{noCents(spentSoFar)}</div>
              </div>
            </div>
            <div className="ms-bars" aria-hidden="true">
              <span style={{ width: `${(made / msMax) * 100}%`, background: 'var(--money-in)' }} />
              <span style={{ width: `${(spentSoFar / msMax) * 100}%`, background: 'var(--money-out)' }} />
            </div>
            <div className={`ms-result ${made - spentSoFar >= 0 ? 'down' : 'up'}`}>
              {made - spentSoFar >= 0
                ? `${noCents(made - spentSoFar)} ${isNow ? 'left' : 'left over'}`
                : `${noCents(spentSoFar - made)} more than you made`}
            </div>
            {isNow && (
              <div className="muted" style={{ marginTop: 4 }}>
                {insight.billsDueCents > 0 && (
                  <>
                    {left >= 0 ? `${noCents(left)} after` : `Short ${noCents(-left)} with`} {noCents(insight.billsDueCents)} in bills still to come
                    {' · '}
                  </>
                )}
                {left > 0 && insight.daysLeft > 0 && `≈ ${noCents(insight.perDayCents)}/day · `}
                {daysToPayday !== null ? `payday in ${daysToPayday} day${daysToPayday === 1 ? '' : 's'}` : insight.daysLeft === 0 ? 'last day of the month' : `${insight.daysLeft} day${insight.daysLeft === 1 ? '' : 's'} left this month`}
              </div>
            )}
          </section>

          {isNow && nudges.length > 0 && (
            <section className="card">
              <h2>Heads up</h2>
              <ul className="nudges">
                {nudges.map((n, i) => (
                  <li key={i} className={`nudge ${n.tone}`} onClick={() => n.category && setOpenBucket(n.category)}>
                    <span className="nudge-dot" aria-hidden="true">{n.tone === 'alert' ? '!' : n.tone === 'good' ? '✓' : 'i'}</span>
                    <span>{n.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Bills this month — so you know they're handled */}
          {bills.length > 0 && (
            <section className="card">
              <div className="title-row">
                <h2>Bills this month</h2>
                <span className="muted num">{billsPaid} of {bills.length} paid</span>
              </div>
              <div className="track" style={{ marginBottom: 6 }}>
                <div className="fill" style={{ width: `${(billsPaid / bills.length) * 100}%`, background: 'var(--c1)' }} />
              </div>
              <div className="muted" style={{ marginBottom: 6 }}>
                {billsLeft > 0 ? `${noCents(billsLeft)} still to come — already set aside.` : 'All paid for this month.'}
              </div>
              {bills.slice(0, allBills ? undefined : 5).map((b) => (
                <div key={b.merchant} className={`row bill-row ${b.status}`}>
                  <span className="bill-check" aria-hidden="true">{b.status === 'paid' ? '✓' : b.status === 'late' ? '!' : ''}</span>
                  <div className="grow">
                    <div>{b.merchant}{b.count > 1 ? ` (${b.count})` : ''}</div>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {b.status === 'paid'
                        ? `Paid ${short(b.paidOn!)}`
                        : b.status === 'late'
                          ? `Usually ~${short(b.dueOn)} · not seen yet`
                          : `Due ~${short(b.dueOn)}${b.paidCount ? ` · ${b.paidCount} of ${b.count} paid` : ''}`}
                      {b.beforePayday && <span className="pill">before payday</span>}
                    </div>
                  </div>
                  <span className="num">{noCents(b.cents)}</span>
                </div>
              ))}
              {bills.length > 5 && (
                <button className="link-btn" onClick={() => setAllBills(!allBills)}>{allBills ? 'Show fewer' : `Show all ${bills.length}`}</button>
              )}
            </section>
          )}

          {suggestion && (
            <section className="card suggestion">
              <div className="label">Suggestion</div>
              <p style={{ margin: '4px 0 10px' }}>
                <strong>{suggestion.merchants.slice(0, 3).join(', ')}{suggestion.merchants.length > 3 ? ` +${suggestion.merchants.length - 3} more` : ''}</strong>
                {' '}— {suggestion.count} purchases, {noCents(suggestion.cents)}. Make a “<strong>{suggestion.name}</strong>” category for them under {suggestion.kind === 'need' ? 'Needs' : 'Wants'}?
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn" style={{ flex: 1 }} onClick={() => setReviewing(suggestion)}>
                  Review
                </button>
                <button className="btn secondary" style={{ flex: 1 }} onClick={() => act(() => api.dismissSuggestion(suggestion.id))}>
                  No thanks
                </button>
              </div>
              <p className="muted" style={{ margin: '8px 0 0', fontSize: 13 }}>
                No thanks keeps them in {suggestion.kind === 'need' ? 'Needs' : 'Wants'} without a category.
                {suggestions.length > 1 && <> · <a href="#/budget">{suggestions.length - 1} more suggestions</a></>}
              </p>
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
              <Donut slices={slices} centerLabel="Spent" centerCents={spent} onOpen={(k) => setOpenGroup(k as Group)} />
            </section>
          )}

          {/* Needs, Wants and your categories compared with your usual (bills left out) */}
          {isNow && insight.categories.length > 0 && (
            <>
              <div className="section-title">
                <h2>Compared with your usual</h2>
              </div>
              <div className="envelopes">
                {insight.categories.slice(0, allCards ? undefined : 6).map((c) => {
                  const { color, tint } = colors(c.category);
                  const pct = c.usualFullCents > 0 ? Math.min(100, (c.spentCents / c.usualFullCents) * 100) : c.spentCents > 0 ? 100 : 0;
                  const diff = c.spentCents - c.usualByNowCents;
                  const badge = c.usualByNowCents === 0 ? (c.spentCents > 0 ? 'New' : null) : diff > Math.max(2500, c.usualByNowCents * 0.3) ? 'Above usual' : diff < -c.usualByNowCents * 0.3 ? 'Under' : 'Usual';
                  return (
                    <button key={c.category} className="env" onClick={() => setOpenBucket(c.category)} style={{ background: `linear-gradient(to top, color-mix(in srgb, ${color} 26%, ${tint}) ${pct}%, ${tint} ${pct}%)` }}>
                      <div className="env-top">
                        <span className="env-icon" style={{ background: color }}><CategoryIcon category={c.category} /></span>
                        {badge && <span className="env-badge">{badge}</span>}
                      </div>
                      <div className="env-name">{bucketLabel(c.category)}</div>
                      <div className="env-amount">{noCents(c.spentCents)}</div>
                      <div className="env-sub">usually {noCents(c.usualByNowCents)} by now</div>
                    </button>
                  );
                })}
              </div>
              {insight.categories.length > 6 && (
                <button className="link-btn" onClick={() => setAllCards(!allCards)}>{allCards ? 'Show fewer' : `Show all ${insight.categories.length}`}</button>
              )}
            </>
          )}

          <div className="section-title">
            <h2>Recent</h2>
            <span className="muted">Tap to change</span>
          </div>
          <TransactionList key={range.start} transactions={rangeTxs} onPick={setPicking} colors={colors} bucketOf={bucketer.bucketOf} limit={10} />
        </>
      )}

      {/* What's inside a group or category */}
      {(openBucket || openGroup) && !picking && (
        <div className="sheet-backdrop" onClick={() => { setOpenBucket(null); setOpenGroup(null); }}>
          <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <span className="env-icon" style={{ background: colors(openBucket ?? openGroup!).color, width: 40, height: 40 }}>
                <CategoryIcon category={openBucket ?? openGroup!} />
              </span>
              <div className="grow">
                <h2>{openBucket ? bucketLabel(openBucket) : GROUP_LABEL[openGroup!]}</h2>
                <div className="muted num">{formatMoney(sheetTxs.reduce((s, t) => s + classify(t).cents, 0))} this {word}</div>
              </div>
              <button className="link-btn" style={{ width: 'auto', padding: '4px 0' }} onClick={() => { setOpenBucket(null); setOpenGroup(null); }}>Done</button>
            </div>
            {openGroup && groupBreakdown.length > 1 && (
              <div className="card" style={{ padding: '6px 14px' }}>
                {groupBreakdown.map(([k, cents]) => (
                  <button key={k} className="legend-row" onClick={() => { setOpenGroup(null); setOpenBucket(k); }}>
                    <span className="swatch" style={{ background: colors(k).color }} />
                    <span className="grow">{k === openGroup ? `${GROUP_LABEL[openGroup]} — no category` : bucketLabel(k)}</span>
                    <span className="num">{formatMoney(cents)}</span>
                    <span className="muted">›</span>
                  </button>
                ))}
              </div>
            )}
            <TransactionList transactions={sheetTxs} onPick={setPicking} colors={colors} bucketOf={bucketer.bucketOf} limit={50} />
          </div>
        </div>
      )}

      {reviewing && <SuggestionReview suggestion={reviewing} onClose={() => setReviewing(null)} onSaved={reload} />}

      <CategorySheet
        target={
          picking
            ? (() => {
                const b = bucketer.bucketOf(picking);
                const c = classify(picking);
                const current = c.kind === 'transfer' ? 'transfers' : b === 'bills' || b === null ? (isNeed(c.category) ? 'needs' : 'wants') : b;
                const sameMerchantCount = data.transactions.filter((t) => merchantKey(t.merchant) === merchantKey(picking.merchant)).length;
                return { merchant: picking.merchant, id: picking.id, subtitle: `${formatMoney(picking.amountCents)} · ${picking.date}`, current, sameMerchantCount };
              })()
            : null
        }
        categories={categories}
        onPick={pick}
        onClose={() => setPicking(null)}
      />
    </main>
  );
}

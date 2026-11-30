import { useMemo, useState } from 'react';
import { bucketLabel, bucketTotals, groupOf, groupTotals, type Group } from '../../../shared/buckets';
import { isNeed, subcategories } from '../../../shared/categories';
import { merchantKey } from '../../../shared/categorize';
import { usualPerDay } from '../../../shared/insights';
import { periodDays } from '../../../shared/payperiod';
import { classify } from '../../../shared/rules';
import { currentMonthKey, formatMoney, monthLabel, shiftMonth } from '../../../shared/summary';
import { suggestCategories, type Suggestion } from '../../../shared/suggestions';
import { averageSpending, compareCategories, monthlyTotals, type MonthTotals } from '../../../shared/trends';
import type { Transaction } from '../../../shared/types';
import { api, type AppData } from '../api';
import { CategoryIcon, makeCategoryColors } from '../categoryStyle';
import { allCategories, CategorySheet } from '../components/CategorySheet';
import { DailyBars } from '../components/DailyBars';
import { Donut, type Slice } from '../components/Donut';
import { MonthlyBars } from '../components/MonthlyBars';
import { RangePicker } from '../components/RangePicker';
import { SuggestionReview } from '../components/SuggestionReview';
import { TransactionList } from '../components/TransactionList';
import { useMoney } from '../useMoney';
import { useRange } from '../useRange';

const noCents = (c: number) => formatMoney(c).replace(/\.\d\d$/, '');
const GROUP_LABEL: Record<Group, string> = { bills: 'Bills', needs: 'Needs', wants: 'Wants' };
const nameOf = (k: string) => (k === 'needs' ? 'Needs — no category' : k === 'wants' ? 'Wants — no category' : bucketLabel(k));

/** Where your money goes: Bills / Needs / Wants, your categories, how it compares, and trends. */
export function SpendingPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const r = useRange(data.transactions);
  const m = useMoney(data, r);
  const { bucketer, insight, rangeTxs } = m;
  const colors = useMemo(() => makeCategoryColors(data.transactions), [data.transactions]);
  const [openBucket, setOpenBucket] = useState<string | null>(null);
  const [openGroup, setOpenGroup] = useState<Group | null>(null);
  const [picking, setPicking] = useState<Transaction | null>(null);
  const [reviewing, setReviewing] = useState<Suggestion | null>(null);
  const [allCards, setAllCards] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await reload();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const groups = groupTotals(rangeTxs, bucketer);
  const spent = groups.bills + groups.needs + groups.wants;
  // The donut is what you made: Bills, Needs and Wants are slices of it, green is what's left
  const made = m.made;
  const leftover = made - spent;
  const slices: Slice[] = [
    ...(['bills', 'needs', 'wants'] as Group[]).map((g) => ({ key: g, label: GROUP_LABEL[g], cents: groups[g], color: colors(g).color })),
    ...(leftover > 0 ? [{ key: '_left', label: r.isNow ? 'Left' : 'Left over', cents: leftover, color: 'var(--c1)' }] : []),
  ].filter((s) => s.cents > 0);

  const suggestions = useMemo(
    () => suggestCategories(data.transactions, bucketer, subcategories(), data.dismissedSuggestions ?? []),
    [data.transactions, bucketer, data.dismissedSuggestions]
  );

  // Month by month (by group), and your usual per paycheck
  const thisMonth = currentMonthKey();
  const totals = useMemo(() => monthlyTotals(data.transactions, thisMonth), [data.transactions, thisMonth]);
  const average = averageSpending(totals, thisMonth);
  const [trendMonth, setTrendMonth] = useState(thisMonth);
  const withBuckets = (mt?: MonthTotals) => mt && { ...mt, byCategory: bucketTotals(data.transactions.filter((t) => t.date.startsWith(mt.month)), bucketer) };
  const sel = totals.find((t) => t.month === trendMonth);
  const prev = totals.find((t) => t.month === shiftMonth(trendMonth, -1));
  const changes = compareCategories(withBuckets(sel), withBuckets(prev)).slice(0, 6);
  const usual = useMemo(() => {
    const past = r.periods.slice(0, -1).slice(-6);
    if (!past.length) return null;
    const u = usualPerDay(data.transactions, past, bucketer.billKeys, bucketer.bucketOf);
    const days = [...past.map(periodDays)].sort((a, b) => a - b)[Math.floor(past.length / 2)];
    return [...u.byCategory.entries()].map(([k, perDay]) => ({ key: k, cents: Math.round(perDay * days) })).filter((x) => x.cents >= 500).sort((a, b) => b.cents - a.cents);
  }, [r.periods, data.transactions, bucketer]);

  const listFor = (pred: (b: string) => boolean) => rangeTxs.filter((t) => {
    const b = bucketer.bucketOf(t);
    return b !== null && pred(b);
  });
  const sheetTxs = openBucket ? listFor((b) => b === openBucket) : openGroup ? listFor((b) => groupOf(b) === openGroup) : [];
  const breakdown = openGroup ? [...bucketTotals(listFor((b) => groupOf(b) === openGroup), bucketer)].sort((a, b) => b[1] - a[1]) : [];

  return (
    <main className="page">
      <div className="title-row">
        <h1>Spending</h1>
        <a href="#/categories" className="small-link">Categories ›</a>
      </div>
      {error && <div className="banner error">{error}</div>}

      <section className="card">
        <RangePicker r={r} />
        {slices.length > 0 ? (
          <div style={{ marginTop: 10 }}>
            <Donut
              slices={slices}
              centerLabel={made > 0 ? 'Made' : 'Spent'}
              centerCents={made > 0 ? made : spent}
              percentOf={made > 0 ? Math.max(made, spent) : undefined}
              onOpen={(k) => k !== '_left' && setOpenGroup(k as Group)}
            />
            {leftover < 0 && made > 0 && (
              <p className="up" style={{ margin: '8px 0 0', textAlign: 'center', fontWeight: 600 }}>{noCents(-leftover)} more than you made</p>
            )}
          </div>
        ) : (
          <p className="muted">No spending yet.</p>
        )}
      </section>

      {r.isNow && insight.categories.length > 0 && (
        <>
          <div className="section-title"><h2>Compared with your usual</h2></div>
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

      <section className="card">
        <DailyBars start={r.range.start} end={r.range.end} transactions={rangeTxs} today={r.isNow ? r.today : null} />
      </section>

      {suggestions.length > 0 && (
        <section className="card">
          <h2>Suggested categories</h2>
          <p className="muted" style={{ marginTop: -4 }}>Optional. Tap Review to pick which purchases go in. “No thanks” keeps them in Needs or Wants.</p>
          {suggestions.map((s) => (
            <div key={s.id} className="row" style={{ alignItems: 'flex-start' }}>
              <div className="grow">
                <div><strong>{s.name}</strong> <span className="pill">{s.kind === 'need' ? 'Need' : 'Want'}</span></div>
                <div className="muted" style={{ fontSize: 13 }}>
                  {s.merchants.slice(0, 3).join(', ')}{s.merchants.length > 3 ? ` +${s.merchants.length - 3}` : ''} · {s.count} purchases · {noCents(s.cents)}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button className="mini-btn" onClick={() => setReviewing(s)}>Review</button>
                <button className="mini-btn quiet" onClick={() => act(() => api.dismissSuggestion(s.id))}>No thanks</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {totals.length > 1 && (
        <section className="card">
          <MonthlyBars months={totals.slice(-6)} selected={trendMonth} onSelect={setTrendMonth} averageCents={average?.cents ?? null} />
          {prev && (
            <>
              <h2 style={{ marginTop: 16 }}>
                {monthLabel(trendMonth).split(' ')[0]} vs. {monthLabel(prev.month).split(' ')[0]}
              </h2>
              {changes.map((c) => (
                <div key={c.category} className="row">
                  <span className="grow">{nameOf(c.category)}</span>
                  <span className="num">{noCents(c.thisCents)}</span>
                  <span className={`num ${c.diffCents > 0 ? 'up' : 'down'}`} style={{ width: 80, textAlign: 'right', fontSize: 13 }}>
                    {c.diffCents === 0 ? '—' : `${c.diffCents > 0 ? '▲' : '▼'} ${noCents(Math.abs(c.diffCents))}`}
                  </span>
                </div>
              ))}
            </>
          )}
        </section>
      )}

      {usual && usual.length > 0 && (
        <section className="card">
          <h2>Your usual, per paycheck</h2>
          <p className="muted" style={{ marginTop: -4 }}>Learned from your last few paychecks. Bills not included.</p>
          {usual.map((u) => {
            const { color, tint } = colors(u.key);
            return (
              <button key={u.key} className="row row-btn" onClick={() => setOpenBucket(u.key)}>
                <span className="tx-icon" style={{ background: tint, color }}><CategoryIcon category={u.key} /></span>
                <span className="grow">{nameOf(u.key)}</span>
                <span className="num">{noCents(u.cents)}</span>
              </button>
            );
          })}
        </section>
      )}

      <div className="section-title">
        <h2>Recent</h2>
        <span className="muted">Tap to change</span>
      </div>
      <TransactionList key={r.range.start} transactions={rangeTxs} onPick={setPicking} colors={colors} bucketOf={bucketer.bucketOf} limit={10} />

      {/* What's inside a group or category */}
      {(openBucket || openGroup) && !picking && (
        <div className="sheet-backdrop" onClick={() => { setOpenBucket(null); setOpenGroup(null); }}>
          <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <span className="env-icon" style={{ background: colors(openBucket ?? openGroup!).color, width: 40, height: 40 }}>
                <CategoryIcon category={openBucket ?? openGroup!} />
              </span>
              <div className="grow">
                <h2>{openBucket ? nameOf(openBucket) : GROUP_LABEL[openGroup!]}</h2>
                <div className="muted num">{formatMoney(sheetTxs.reduce((s, t) => s + classify(t).cents, 0))} this {r.word}</div>
              </div>
              <button className="link-btn" style={{ width: 'auto', padding: '4px 0' }} onClick={() => { setOpenBucket(null); setOpenGroup(null); }}>Done</button>
            </div>
            {openGroup && breakdown.length > 1 && (
              <div className="card" style={{ padding: '6px 14px' }}>
                {breakdown.map(([k, cents]) => (
                  <button key={k} className="legend-row" onClick={() => { setOpenGroup(null); setOpenBucket(k); }}>
                    <span className="swatch" style={{ background: colors(k).color }} />
                    <span className="grow">{nameOf(k)}</span>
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
        categories={allCategories()}
        onPick={async (category, all) => {
          const tx = picking;
          setPicking(null);
          if (tx) await act(() => api.setCategory(tx, category, all));
        }}
        onClose={() => setPicking(null)}
      />
    </main>
  );
}

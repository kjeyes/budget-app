import { useMemo, useState } from 'react';
import { categoryLabel } from '../../../shared/rules';
import { currentMonthKey, formatMoney, monthLabel, shiftMonth } from '../../../shared/summary';
import { averageSpending, compareCategories, monthlyTotals } from '../../../shared/trends';
import type { AppData } from '../api';
import { MoneyInOut } from '../components/MoneyInOut';
import { MonthSwitcher } from '../components/MonthSwitcher';

export function TrendsPage({ data }: { data: AppData }) {
  const thisMonth = currentMonthKey();
  const [month, setMonth] = useState(thisMonth);

  const totals = useMemo(
    () => monthlyTotals(data.transactions, month > thisMonth ? month : thisMonth),
    [data.transactions, month, thisMonth]
  );
  const average = useMemo(() => averageSpending(totals, thisMonth), [totals, thisMonth]);
  const selected = totals.find((t) => t.month === month);
  const previous = totals.find((t) => t.month === shiftMonth(month, -1));
  const inProgress = month === thisMonth;
  const name = monthLabel(month).split(' ')[0];
  const prevName = monthLabel(shiftMonth(month, -1)).split(' ')[0];

  return (
    <main className="page">
      <h1>Trends</h1>
      <MonthSwitcher month={month} onChange={setMonth} />

      {data.transactions.length === 0 ? (
        <div className="card muted">Connect your bank or import a CSV to see trends.</div>
      ) : !selected ? (
        <div className="card muted">No data for {monthLabel(month)}.</div>
      ) : (
        <>
          <section className="card">
            <div className="label">Average monthly spending</div>
            <div className="big">{average ? formatMoney(average.cents) : '—'}</div>
            {average && (
              <div className="muted">
                Based on {describeMonths(average.months)}
                {inProgress ? '. This month isn’t over, so it’s left out.' : '.'}
              </div>
            )}
            {average && (
              <div className="mt">
                {name}
                {inProgress ? ' so far' : ''}: <span className="num">{formatMoney(selected.spentCents)}</span> ·{' '}
                <Delta cents={selected.spentCents - average.cents} above="above average" below="below average" />
              </div>
            )}
          </section>

          <section className="card">
            <h2>Money in vs. money out</h2>
            <p className="muted" style={{ marginTop: -4 }}>
              When more goes out than comes in, the difference comes from savings, credit or loans.
            </p>
            <MoneyInOut
              months={totals.filter((t) => t.month <= month).slice(-6)}
              selected={month}
              inProgress={thisMonth}
              onSelect={setMonth}
            />
            {previous && (
              <div className="mt">
                {(() => {
                  const diff = selected.savedCents - previous.savedCents;
                  if (diff === 0) return <>Same as {prevName}.</>;
                  return (
                    <>
                      <span className={diff > 0 ? 'down' : 'up'}>{diff > 0 ? '▲ Better' : '▼ Worse'}</span> than {prevName}: {name} had{' '}
                      {formatMoney(Math.abs(diff))} {diff > 0 ? 'more' : 'less'} left over.
                    </>
                  );
                })()}
              </div>
            )}
          </section>

          <section className="card">
            <h2>
              {name} vs. {prevName}
            </h2>
            {!previous && <div className="muted">No data for {prevName} to compare with.</div>}
            {compareCategories(selected, previous).map((c) => (
              <div key={c.category} className="row">
                <div className="grow">
                  <div>{categoryLabel(c.category)}</div>
                  {previous && <div className="muted num">was {formatMoney(c.lastCents)}</div>}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="num">{formatMoney(c.thisCents)}</div>
                  {previous && (
                    <div style={{ fontSize: 13 }}>
                      <Delta cents={c.diffCents} />
                    </div>
                  )}
                </div>
              </div>
            ))}
            {inProgress && previous && <p className="muted">{name} isn’t over yet, so these numbers can still go up.</p>}
          </section>
        </>
      )}
    </main>
  );
}

/** ▲ $12.00 (red = spent more) / ▼ $5.00 (green = spent less) */
function Delta({ cents, above = '', below = '' }: { cents: number; above?: string; below?: string }) {
  if (cents === 0) return <span className="muted">no change</span>;
  const up = cents > 0;
  return (
    <span className={`num ${up ? 'up' : 'down'}`}>
      {up ? '▲' : '▼'} {formatMoney(Math.abs(cents))}
      {up && above ? ` ${above}` : ''}
      {!up && below ? ` ${below}` : ''}
    </span>
  );
}

function describeMonths(months: string[]): string {
  const first = monthLabel(months[0]);
  const last = monthLabel(months[months.length - 1]);
  if (months.length === 1) return first;
  const sameYear = months[0].slice(0, 4) === months[months.length - 1].slice(0, 4);
  return `${sameYear ? first.split(' ')[0] : first}–${last} (${months.length} months)`;
}

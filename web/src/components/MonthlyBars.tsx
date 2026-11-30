import { formatMoney, monthLabel } from '../../../shared/summary';
import type { MonthTotals } from '../../../shared/trends';

/** Spending per month as simple bars, with a dashed line for your average. Tap a month to pick it. */
export function MonthlyBars({
  months,
  selected,
  onSelect,
  averageCents,
}: {
  months: MonthTotals[];
  selected: string;
  onSelect: (m: string) => void;
  averageCents: number | null;
}) {
  const max = Math.max(1, ...months.map((m) => m.spentCents), averageCents ?? 0);
  const pick = months.find((m) => m.month === selected);
  return (
    <div>
      <div className="title-row">
        <h2 style={{ margin: 0 }}>Spending by month</h2>
        <span className="muted num">{pick ? `${monthLabel(pick.month).split(' ')[0]} · ${formatMoney(pick.spentCents)}` : ''}</span>
      </div>
      <div style={{ position: 'relative' }}>
        {averageCents !== null && (
          <div
            title="Your average"
            style={{
              position: 'absolute', left: 0, right: 0, bottom: `${(averageCents / max) * 120}px`,
              borderTop: '1.5px dashed var(--muted)', opacity: 0.5, pointerEvents: 'none',
            }}
          />
        )}
        <div className="mbars" role="img" aria-label={months.map((m) => `${monthLabel(m.month)} ${formatMoney(m.spentCents)}`).join(', ')}>
          {months.map((m) => (
            <button key={m.month} className={m.month === selected ? 'picked' : ''} onClick={() => onSelect(m.month)}>
              <span className="bar" style={{ height: `${Math.max(3, (m.spentCents / max) * 100)}%` }} />
            </button>
          ))}
        </div>
      </div>
      <div className="mbars-labels">
        {months.map((m) => (
          <span key={m.month} className={m.month === selected ? 'picked' : ''}>
            {monthLabel(m.month).slice(0, 3)}
          </span>
        ))}
      </div>
      {averageCents !== null && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>- - - your average ({formatMoney(averageCents).replace(/\.\d\d$/, '')})</div>}
    </div>
  );
}

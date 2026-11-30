import { formatMoney, monthLabel } from '../../../shared/summary';
import type { MonthTotals } from '../../../shared/trends';

type Props = { months: MonthTotals[]; selected: string; inProgress: string; onSelect: (m: string) => void };

/** Per month: a blue "In" bar and an orange "Out" bar on the same scale, plus what was left over or short. */
export function MoneyInOut({ months, selected, inProgress, onSelect }: Props) {
  const max = Math.max(1, ...months.flatMap((m) => [m.incomeCents, m.spentCents]));
  return (
    <div>
      {[...months].reverse().map((m) => {
        const left = m.incomeCents - m.spentCents;
        const name = monthLabel(m.month).split(' ')[0];
        return (
          <button
            key={m.month}
            className={`mio-month ${m.month === selected ? 'selected' : ''}`}
            onClick={() => onSelect(m.month)}
            aria-pressed={m.month === selected}
          >
            <div className="mio-head">
              <span style={{ fontWeight: m.month === selected ? 600 : 400 }}>
                {name}
                {m.month === inProgress ? ' (so far)' : ''}
              </span>
              <span className={`num ${left >= 0 ? 'down' : 'up'}`} style={{ fontWeight: 600, fontSize: 14 }}>
                {left >= 0 ? `${formatMoney(left)} left over` : `${formatMoney(-left)} short`}
              </span>
            </div>
            <Bar label="In" cents={m.incomeCents} max={max} color="var(--money-in)" />
            <Bar label="Out" cents={m.spentCents} max={max} color="var(--money-out)" />
          </button>
        );
      })}
    </div>
  );
}

function Bar({ label, cents, max, color }: { label: string; cents: number; max: number; color: string }) {
  const pct = Math.max(0, Math.min(100, (cents / max) * 100));
  return (
    <div className="mio-bar-row">
      <span className="lbl">{label}</span>
      <span className="area">
        <span className="bar" style={{ display: 'block', width: `${pct}%`, background: color }} />
      </span>
      <span className="val">{formatMoney(cents)}</span>
    </div>
  );
}

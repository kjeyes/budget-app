import { useState } from 'react';
import { addDays, daysBetween } from '../../../shared/payperiod';
import { classify } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';

const short = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** One small bar per day from `start` to `end`: how much you spent that day. Tap a bar to see the amount. */
export function DailyBars({ start, end, transactions, today }: { start: string; end: string; transactions: Transaction[]; today: string | null }) {
  const n = daysBetween(start, end) + 1;
  const dates = Array.from({ length: n }, (_, i) => addDays(start, i));
  const perDay = new Map<string, number>();
  for (const t of transactions) {
    const c = classify(t);
    if (c.kind === 'spending' && c.cents > 0) perDay.set(t.date, (perDay.get(t.date) ?? 0) + c.cents);
  }
  const max = Math.max(1, ...perDay.values());
  const [picked, setPicked] = useState<string | null>(null);
  const shown = picked ?? (today && today >= start && today <= end ? today : null);

  return (
    <div>
      <div className="title-row">
        <h2 style={{ margin: 0 }}>Daily spending</h2>
        <span className="muted num">{shown ? `${short(shown)} · ${formatMoney(perDay.get(shown) ?? 0)}` : ''}</span>
      </div>
      <div className="bars" role="img" aria-label={`Daily spending, highest ${formatMoney(max)}`} style={n <= 20 ? { gap: 5 } : undefined}>
        {dates.map((d) => {
          const c = perDay.get(d) ?? 0;
          const future = today !== null && d > today;
          return (
            <button key={d} onClick={() => setPicked(picked === d ? null : d)} aria-label={`${short(d)}: ${formatMoney(c)}`}>
              <span
                className={`bar ${future ? 'future' : ''} ${d === today ? 'today' : ''} ${picked === d ? 'picked' : ''}`}
                style={{ height: future ? '6%' : `${Math.max(3, (c / max) * 100)}%` }}
              />
            </button>
          );
        })}
      </div>
      <div className="bars-axis">
        <span>{short(start)}</span>
        <span>{short(end)}</span>
      </div>
    </div>
  );
}

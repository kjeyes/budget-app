import { useState } from 'react';
import { classify } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';

/** One small bar per day of the month: how much you spent that day. Tap a bar to see the amount. */
export function DailyBars({ month, transactions, today }: { month: string; transactions: Transaction[]; today: string | null }) {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const perDay = new Array(days).fill(0);
  for (const t of transactions) {
    const c = classify(t);
    if (c.kind === 'spending' && c.cents > 0) perDay[Number(t.date.slice(8, 10)) - 1] += c.cents;
  }
  const max = Math.max(1, ...perDay);
  const todayNum = today ? Number(today.slice(8, 10)) : days + 1;
  const [picked, setPicked] = useState<number | null>(null);
  const short = (d: number) => new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const shown = picked ?? (today ? todayNum : null);

  return (
    <div>
      <div className="title-row">
        <h2 style={{ margin: 0 }}>Daily spending</h2>
        <span className="muted num">{shown ? `${short(shown)} · ${formatMoney(perDay[shown - 1] ?? 0)}` : ''}</span>
      </div>
      <div className="bars" role="img" aria-label={`Daily spending, highest ${formatMoney(max)}`}>
        {perDay.map((c, i) => {
          const d = i + 1;
          const future = d > todayNum;
          return (
            <button key={d} onClick={() => setPicked(picked === d ? null : d)} aria-label={`${short(d)}: ${formatMoney(c)}`}>
              <span
                className={`bar ${future ? 'future' : ''} ${d === todayNum ? 'today' : ''} ${picked === d ? 'picked' : ''}`}
                style={{ height: future ? '6%' : `${Math.max(3, (c / max) * 100)}%` }}
              />
            </button>
          );
        })}
      </div>
      <div className="bars-axis">
        <span>{short(1)}</span>
        <span>{short(days)}</span>
      </div>
    </div>
  );
}

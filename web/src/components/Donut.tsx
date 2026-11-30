import { useState } from 'react';
import { formatMoney } from '../../../shared/summary';

export type Slice = { key: string; label: string; cents: number; color: string };

type Props = {
  slices: Slice[];
  /** Shown in the middle when nothing is picked. */
  centerLabel: string;
  centerCents: number;
  /** Optional: what a percentage is "of" in the legend (defaults to the total of the slices). */
  percentOf?: number;
  /** Called when a legend row is tapped (e.g. to open what's inside). */
  onOpen?: (key: string) => void;
};

const SIZE = 200;
const STROKE = 26;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

/** A simple donut chart with a legend. Tap a slice or legend row to see it in the middle. */
export function Donut({ slices, centerLabel, centerCents, percentOf, onOpen }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const total = slices.reduce((s, x) => s + x.cents, 0) || 1;
  const of = percentOf ?? total;
  const gap = slices.length > 1 ? 3 : 0; // small gap between slices
  let offset = 0;
  const current = slices.find((s) => s.key === picked);

  return (
    <div className="donut-wrap">
      <div style={{ position: 'relative', width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={slices.map((s) => `${s.label} ${formatMoney(s.cents)}`).join(', ')}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="var(--track)" strokeWidth={STROKE} />
          {slices.map((s) => {
            const len = (s.cents / total) * C;
            const dash = Math.max(0, len - gap);
            const el = (
              <circle
                key={s.key}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                fill="none"
                stroke={s.color}
                strokeWidth={picked === s.key ? STROKE + 6 : STROKE}
                strokeDasharray={`${dash} ${C - dash}`}
                strokeDashoffset={-offset}
                transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
                style={{ cursor: 'pointer', opacity: picked && picked !== s.key ? 0.45 : 1, transition: 'opacity .15s' }}
                onClick={() => setPicked(picked === s.key ? null : s.key)}
              />
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="donut-center">
          <div className="label">{current ? current.label : centerLabel}</div>
          <div className="big">{formatMoney(current ? current.cents : centerCents).replace(/\.\d\d$/, '')}</div>
          {current && <div className="muted num">{Math.round((current.cents / of) * 100)}%</div>}
        </div>
      </div>
      <div className="legend">
        {slices.map((s) => (
          <button key={s.key} className={`legend-row ${picked === s.key ? 'picked' : ''}`} onClick={() => (onOpen ? onOpen(s.key) : setPicked(picked === s.key ? null : s.key))}>
            <span className="swatch" style={{ background: s.color }} />
            <span className="grow">{s.label}</span>
            <span className="num">{formatMoney(s.cents)}</span>
            <span className="num muted" style={{ width: 40, textAlign: 'right' }}>
              {Math.round((s.cents / of) * 100)}%
            </span>
            {onOpen && !s.key.startsWith('_') && <span className="muted">›</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

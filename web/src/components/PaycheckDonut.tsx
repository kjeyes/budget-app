import { formatMoney } from '../../../shared/summary';

const noCents = (c: number) => formatMoney(c).replace(/\.\d\d$/, '');

type Props = {
  made: number;
  bills: number;
  needs: number;
  wants: number;
  /** Bills and plan payments still to come (current period only). */
  toCome: number;
  /** "paycheck" or "month" */
  word: string;
  /** Whether this is the current (unfinished) period. */
  isNow: boolean;
};

const SIZE = 240;
const STROKE = 32;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

/**
 * The whole ring is what you made. Bills, Needs and Wants fill it in as you spend;
 * striped is what's still to come; green is what's left. If you spent more than you made,
 * the ring is what you spent and the middle says how much more.
 */
export function PaycheckDonut({ made, bills, needs, wants, toCome, word, isNow }: Props) {
  const spent = bills + needs + wants;
  const left = made - spent - toCome;
  const over = left < 0;
  const parts = [
    { key: 'Bills', cents: bills, color: 'var(--c2)' },
    { key: 'Needs', cents: needs, color: 'var(--c4)' },
    { key: 'Wants', cents: wants, color: 'var(--c5)' },
    { key: 'Still to come', cents: toCome, color: 'var(--c6)', faded: true },
    { key: 'Left', cents: Math.max(0, left), color: 'var(--c1)' },
  ].filter((p) => p.cents > 0);
  const total = Math.max(1, parts.reduce((s, p) => s + p.cents, 0));
  const gap = parts.length > 1 ? 3 : 0;
  let offset = 0;

  return (
    <div>
      <div className="paydonut">
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img"
          aria-label={`${noCents(made)} made: ${parts.map((p) => `${p.key} ${noCents(p.cents)}`).join(', ')}`}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="var(--track)" strokeWidth={STROKE} />
          {parts.map((p) => {
            const len = (p.cents / total) * C;
            const dash = Math.max(0, len - gap);
            const el = (
              <circle key={p.key} cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={p.color} strokeWidth={STROKE}
                strokeDasharray={`${dash} ${C - dash}`} strokeDashoffset={-offset} opacity={p.faded ? 0.55 : 1}
                transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} />
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="paydonut-center">
          {over ? (
            <>
              <div className="label">{isNow ? 'short' : 'over'}</div>
              <div className="paydonut-amt up">{noCents(-left)}</div>
              <div className="muted" style={{ fontSize: 13 }}>more than you made</div>
            </>
          ) : (
            <>
              <div className="label">{isNow ? 'left' : 'left over'}</div>
              <div className="paydonut-amt down">{noCents(left)}</div>
              <div className="muted" style={{ fontSize: 13 }}>of {noCents(made)} made</div>
            </>
          )}
        </div>
      </div>
      <div className="paydonut-legend">
        {parts.map((p) => (
          <span key={p.key}>
            <i style={{ background: p.color, opacity: p.faded ? 0.55 : 1 }} />
            {p.key} <b className="num">{noCents(p.cents)}</b>
          </span>
        ))}
      </div>
      <div className="ms" style={{ marginTop: 12 }}>
        <div><div className="label">Made</div><div className="ms-amt" style={{ fontSize: 26 }}>{noCents(made)}</div></div>
        <div><div className="label">Spent</div><div className="ms-amt" style={{ fontSize: 26 }}>{noCents(spent)}</div></div>
      </div>
      {isNow && toCome > 0 && <div className="muted" style={{ marginTop: 2, fontSize: 13 }}>Still to come this {word}: bills & plan payments, already set aside.</div>}
    </div>
  );
}

import { useState } from 'react';
import { bucketLabel, type Bucketer } from '../../../shared/buckets';
import { subcategories } from '../../../shared/categories';
import { payoffProgress, saveProgress, spendProgress, type Goal, type GoalType } from '../../../shared/goals';
import { daysBetween, payPeriods, periodLabel } from '../../../shared/payperiod';
import { classify, isCardAccount, isCountedAccount } from '../../../shared/rules';
import { formatMoney, monthLabel, shiftMonth } from '../../../shared/summary';
import { api, type AppData } from '../api';

const noCents = (c: number) => formatMoney(c).replace(/\.\d\d$/, '');
const monthYear = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
const shortDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** 'Savings - 9255 (9255)' -> 'Savings', 'Dental (9255)' -> 'Dental' */
const accountName = (n: string) => n.replace(/\s*\(\d+\)$/, '').replace(/\s*[-–]\s*\d{3,}$/, '');

/* ------------------------------------------------------------------ */
/* Goal cards on Home                                                  */
/* ------------------------------------------------------------------ */

export function GoalCards({ data, bucketer, today, onEdit, act }: {
  data: AppData;
  bucketer: Bucketer;
  today: string;
  onEdit: (g: Goal) => void;
  act: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const active = data.goals.filter((g) => !g.doneOn);
  if (!active.length) return null;

  const spentIn = (bucket: string) => (start: string, end: string) =>
    data.transactions.reduce((s, t) => (t.date >= start && t.date <= end && bucketer.bucketOf(t) === bucket ? s + classify(t).cents : s), 0);

  return (
    <>
      {active.map((g) => {
        if (g.type === 'payoff') {
          const p = payoffProgress(g, data.accounts, data.balanceHistory, today);
          if (!p) return <MissingAccount key={g.id} g={g} onEdit={onEdit} />;
          if (p.reached) return <Celebrate key={g.id} g={g} text={`You paid off ${g.name.replace(/^Pay off /i, '')}!`} act={act} today={today} />;
          return (
            <button key={g.id} className="card goal" onClick={() => onEdit(g)}>
              <div className="title-row"><h2 style={{ margin: 0 }}>{g.name}</h2><span className="muted">›</span></div>
              <div className="goal-nums">
                <div><div className="label">Owed</div><div className="goal-big">{noCents(p.owedNow)}</div></div>
                <div style={{ textAlign: 'right' }}>
                  <div className="label">Paid off around</div>
                  {p.payoffDate ? (
                    <div className="goal-big" style={{ fontSize: 22, marginTop: 4 }}>{monthYear(p.payoffDate)}</div>
                  ) : (
                    <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>shows after a week<br />of syncing</div>
                  )}
                </div>
              </div>
              <PayoffChart points={p.points} payoffDate={p.payoffDate} today={today} />
              <div className="goal-bar"><span style={{ width: `${p.fraction * 100}%`, background: 'var(--c1)' }} /></div>
              <div className="muted" style={{ fontSize: 13 }}>
                {p.paidCents > 0 ? `${noCents(p.paidCents)} paid down since you started (${Math.round(p.fraction * 100)}%)` : 'Started — your progress shows as the app syncs.'}
                {g.targetDate ? ` · goal: ${shortDate(g.targetDate)}` : ''}
              </div>
            </button>
          );
        }
        if (g.type === 'save') {
          const p = saveProgress(g, data.accounts, today);
          if (!p) return <MissingAccount key={g.id} g={g} onEdit={onEdit} />;
          if (p.reached) return <Celebrate key={g.id} g={g} text={`You saved ${noCents(p.target)} for ${g.name.replace(/^Save (up )?for /i, '')}!`} act={act} today={today} />;
          return (
            <button key={g.id} className="card goal goal-row" onClick={() => onEdit(g)}>
              <Ring fraction={p.fraction} color="var(--c1)" label={`${Math.round(p.fraction * 100)}%`} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2 style={{ margin: '0 0 4px' }}>{g.name}</h2>
                <div className="goal-big" style={{ fontSize: 24 }}>{noCents(p.savedNow)} <span className="muted" style={{ fontSize: 15, fontWeight: 500 }}>of {noCents(p.target)}</span></div>
                <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                  {noCents(p.target - p.savedNow)} to go
                  {p.perPaycheckNeeded !== null && ` · ≈ ${noCents(p.perPaycheckNeeded)} a paycheck to make it by ${shortDate(g.targetDate!)}`}
                </div>
              </div>
            </button>
          );
        }
        // spend less
        const perPeriod = g.per !== 'month';
        const periods = payPeriods(data.transactions, today);
        const ranges = perPeriod && periods.length
          ? periods
          : Array.from({ length: 7 }, (_, i) => {
              const mo = shiftMonth(today.slice(0, 7), i - 6);
              const [y, m] = mo.split('-').map(Number);
              return { start: `${mo}-01`, end: `${mo}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` };
            });
        const p = spendProgress(g, ranges, spentIn(g.bucket ?? 'wants'), (r) => (perPeriod && periods.length ? periodLabel(r as never) : monthLabel(r.start.slice(0, 7)).split(' ')[0]));
        if (!p) return null;
        const over = p.spentCents > p.limit;
        return (
          <button key={g.id} className="card goal" onClick={() => onEdit(g)}>
            <div className="title-row"><h2 style={{ margin: 0 }}>{g.name}</h2><span className="muted">{perPeriod ? 'this paycheck' : 'this month'} ›</span></div>
            <div className="goal-nums">
              <div className="goal-big" style={{ color: over ? 'var(--up)' : undefined }}>{noCents(p.spentCents)} <span className="muted" style={{ fontSize: 15, fontWeight: 500 }}>of {noCents(p.limit)}</span></div>
            </div>
            <div className="goal-bar thick"><span style={{ width: `${Math.min(100, p.fraction * 100)}%`, background: over ? 'var(--c5)' : 'var(--c1)' }} /></div>
            <div className="muted" style={{ fontSize: 13 }}>
              {over ? `${noCents(p.spentCents - p.limit)} over` : `${noCents(p.limit - p.spentCents)} to go`}
              {p.history.length > 0 && ` · under the limit ${p.history.filter((h) => h.under).length} of the last ${p.history.length}`}
            </div>
            {p.history.length > 0 && (
              <div className="goal-history" aria-hidden="true">
                {p.history.map((h, i) => <span key={i} className={h.under ? 'ok' : 'no'} title={`${h.label}: ${noCents(h.cents)}`}>{h.under ? '✓' : '✕'}</span>)}
              </div>
            )}
          </button>
        );
      })}
    </>
  );
}

function MissingAccount({ g, onEdit }: { g: Goal; onEdit: (g: Goal) => void }) {
  return (
    <button className="card goal" onClick={() => onEdit(g)}>
      <h2 style={{ margin: 0 }}>{g.name}</h2>
      <div className="muted">Its account isn’t showing from your bank right now. Tap to pick another.</div>
    </button>
  );
}

function Celebrate({ g, text, act, today }: { g: Goal; text: string; act: (fn: () => Promise<unknown>) => Promise<void>; today: string }) {
  return (
    <section className="card celebrate">
      <div className="celebrate-emoji" aria-hidden="true">🎉</div>
      <h2 style={{ margin: '4px 0' }}>{text}</h2>
      <p className="muted" style={{ marginTop: 0 }}>Goal reached. That’s a big deal.</p>
      <button className="btn block" onClick={() => act(() => api.saveGoal({ ...g, doneOn: today }))}>Yay! 🎉</button>
      <div className="muted center" style={{ fontSize: 12, marginTop: 6 }}>You can find it later in Bills → Finished goals.</div>
    </section>
  );
}

function Ring({ fraction, color, label }: { fraction: number; color: string; label: string }) {
  const R = 34, C = 2 * Math.PI * R;
  return (
    <div style={{ position: 'relative', width: 88, height: 88, flex: 'none' }}>
      <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true">
        <circle cx="44" cy="44" r={R} fill="none" stroke="var(--track)" strokeWidth="12" />
        <circle cx="44" cy="44" r={R} fill="none" stroke={color} strokeWidth="12" strokeLinecap="round"
          strokeDasharray={`${Math.max(0.001, fraction) * C} ${C}`} transform="rotate(-90 44 44)" />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{label}</div>
    </div>
  );
}

/** Owed over time, with a dashed line to $0 at your current pace. */
function PayoffChart({ points, payoffDate, today }: { points: { date: string; cents: number }[]; payoffDate: string | null; today: string }) {
  const W = 320, H = 110, pad = 6;
  const start = points[0].date;
  const end = payoffDate && payoffDate > today ? payoffDate : today;
  const span = Math.max(1, daysBetween(start, end));
  const max = Math.max(1, ...points.map((p) => p.cents));
  const x = (d: string) => pad + (daysBetween(start, d) / span) * (W - pad * 2);
  const y = (c: number) => H - pad - (c / max) * (H - pad * 2 - 10);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.cents).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return (
    <svg className="payoff-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Owed: ${points.map((p) => `${shortDate(p.date)} ${noCents(p.cents)}`).join(', ')}`}>
      <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} stroke="var(--track)" strokeWidth="1.5" />
      {points.length > 1 && <path d={`${line} L${x(last.date)},${y(0)} L${x(start)},${y(0)} Z`} fill="var(--c5)" opacity="0.18" />}
      <path d={line} fill="none" stroke="var(--c5)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {payoffDate && payoffDate > today && (
        <path d={`M${x(last.date)},${y(last.cents)} L${x(payoffDate)},${y(0)}`} stroke="var(--c5)" strokeWidth="2" strokeDasharray="5 5" opacity="0.7" />
      )}
      <circle cx={x(last.date)} cy={y(last.cents)} r="5" fill="var(--c5)" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Add / edit a goal                                                   */
/* ------------------------------------------------------------------ */

const TYPES: { type: GoalType; title: string; text: string }[] = [
  { type: 'payoff', title: 'Pay off a card', text: 'Watch your balance head to $0.' },
  { type: 'save', title: 'Save up', text: 'Fill up a savings account or vault.' },
  { type: 'spend', title: 'Spend less on something', text: 'Keep Wants, Needs or a category under a limit.' },
];

export function GoalSheet({ data, goal, today, onClose, onSaved }: {
  data: AppData;
  /** The goal being edited, or null for a new one. */
  goal: Goal | null;
  today: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [type, setType] = useState<GoalType | null>(goal?.type ?? null);
  const [accountId, setAccountId] = useState(goal?.accountId ?? '');
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal?.targetCents ? String(goal.targetCents / 100) : '');
  const [date, setDate] = useState(goal?.targetDate ?? '');
  const [bucket, setBucket] = useState(goal?.bucket ?? 'wants');
  const [per, setPer] = useState<'period' | 'month'>(goal?.per ?? 'period');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cards = data.accounts.filter((a) => isCardAccount(a.name));
  const savings = data.accounts.filter((a) => !isCountedAccount(a.name));
  const buckets = ['wants', 'needs', ...subcategories().map((d) => d.key)];
  const targetCents = Math.round(Number(target.replace(/[$,\s]/g, '')) * 100) || 0;

  const defaultName = () => {
    if (type === 'payoff') return `Pay off ${accountName(cards.find((a) => a.id === accountId)?.name ?? 'my card')}`;
    if (type === 'save') {
      const acc = accountName(savings.find((a) => a.id === accountId)?.name ?? 'something');
      return /saving/i.test(acc) ? 'Build my savings' : `Save for ${acc}`;
    }
    return `${bucket === 'wants' ? 'Wants' : bucket === 'needs' ? 'Needs' : bucketLabel(bucket)} under ${target ? noCents(targetCents) : '$…'}`;
  };
  const valid = type === 'payoff' ? !!accountId : type === 'save' ? !!accountId && targetCents > 0 : type === 'spend' ? targetCents > 0 : false;

  async function save() {
    if (!type) return;
    setBusy(true);
    try {
      const acc = data.accounts.find((a) => a.id === accountId);
      await api.saveGoal({
        id: goal?.id ?? `g-${Date.now().toString(36)}`,
        type,
        name: name.trim() || defaultName(),
        accountId: type === 'spend' ? undefined : accountId,
        // For a payoff, remember what you owed when you started (keep the original when editing)
        startCents: type === 'payoff' ? goal?.startCents ?? Math.max(0, -(acc?.balanceCents ?? 0)) : undefined,
        targetCents: type === 'payoff' ? undefined : targetCents,
        targetDate: date || undefined,
        bucket: type === 'spend' ? bucket : undefined,
        per: type === 'spend' ? per : undefined,
        createdOn: goal?.createdOn ?? today,
      });
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={goal ? 'Edit goal' : 'Add a goal'} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="grow"><h2>{goal ? 'Edit goal' : 'Add a goal'}</h2></div>
          <button className="link-btn" style={{ width: 'auto', padding: '4px 0' }} onClick={onClose}>Cancel</button>
        </div>
        {error && <div className="banner error">{error}</div>}

        {!type ? (
          <div className="plan-list">
            {TYPES.map((t) => (
              <button key={t.type} className="plan" onClick={() => setType(t.type)}>
                <div className="plan-head"><strong>{t.title}</strong><span className="muted">›</span></div>
                <div className="muted">{t.text}</div>
              </button>
            ))}
          </div>
        ) : (
          <section className="card stack">
            {type === 'payoff' && (
              <>
                <div className="label">Which card?</div>
                {cards.length === 0 && <div className="muted">No cards showing from your bank yet. Connect your bank in Settings.</div>}
                {cards.map((a) => (
                  <button key={a.id} className={`plan ${accountId === a.id ? 'selected' : ''}`} onClick={() => setAccountId(a.id)}>
                    <div className="plan-head"><strong>{accountName(a.name)}</strong><span className="num">{noCents(Math.max(0, -a.balanceCents))} owed</span></div>
                  </button>
                ))}
              </>
            )}
            {type === 'save' && (
              <>
                <div className="label">Saving in which account?</div>
                {savings.length === 0 && <div className="muted">No savings accounts showing from your bank yet.</div>}
                {savings.map((a) => (
                  <button key={a.id} className={`plan ${accountId === a.id ? 'selected' : ''}`} onClick={() => setAccountId(a.id)}>
                    <div className="plan-head"><strong>{accountName(a.name)}</strong><span className="num">{noCents(Math.max(0, a.balanceCents))}</span></div>
                  </button>
                ))}
                <label className="label" htmlFor="goal-target">Target amount</label>
                <span className="money-input" style={{ width: '100%' }}>$<input id="goal-target" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="1,000" /></span>
              </>
            )}
            {type === 'spend' && (
              <>
                <div className="label">Spend less on</div>
                <select className="input" value={bucket} onChange={(e) => setBucket(e.target.value)}>
                  {buckets.map((b) => <option key={b} value={b}>{b === 'wants' ? 'Wants (all)' : b === 'needs' ? 'Needs (all)' : bucketLabel(b)}</option>)}
                </select>
                <label className="label" htmlFor="goal-limit">Limit</label>
                <span className="money-input" style={{ width: '100%' }}>$<input id="goal-limit" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="300" /></span>
                <div className="segmented" role="group" aria-label="Per">
                  <button className={per === 'period' ? 'on' : ''} onClick={() => setPer('period')}>Per pay period</button>
                  <button className={per === 'month' ? 'on' : ''} onClick={() => setPer('month')}>Per month</button>
                </div>
              </>
            )}
            {type !== 'spend' && (
              <>
                <label className="label" htmlFor="goal-date">Finish by (optional)</label>
                <input id="goal-date" className="input" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
              </>
            )}
            <label className="label" htmlFor="goal-name">Name (optional)</label>
            <input id="goal-name" className="input" value={name} placeholder={defaultName()} onChange={(e) => setName(e.target.value)} />
            <button className="btn block" disabled={!valid || busy} onClick={save}>{busy ? 'Saving…' : goal ? 'Save changes' : 'Add goal'}</button>
            {goal && (
              <button className="danger-btn" onClick={async () => {
                if (!confirm(`Delete “${goal.name}”?`)) return;
                await api.deleteGoal(goal.id);
                await onSaved();
                onClose();
              }}>Delete goal</button>
            )}
            {!goal && <button className="link-btn" onClick={() => setType(null)}>‹ Pick a different kind</button>}
          </section>
        )}
      </div>
    </div>
  );
}

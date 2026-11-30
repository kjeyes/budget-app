import { useState } from 'react';
import type { PaymentPlan } from '../../../shared/paymentplans';
import { findBills } from '../../../shared/bills';
import { isCardAccount, isCountedAccount } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import { api, type AppData } from '../api';
import { BillsEditor } from '../components/BillsEditor';
import { useMoney } from '../useMoney';
import { useRange } from '../useRange';

const noCents = (c: number) => formatMoney(c).replace(/\.\d\d$/, '');
const short = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** Everything that has to be paid: this month's bills, payment plans, and your card & savings progress. */
export function BillsPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const r = useRange(data.transactions);
  const { bills, plans } = useMoney(data, r);
  const [error, setError] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await reload();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const paid = bills.filter((b) => b.status === 'paid').length;
  const toCome = bills.filter((b) => b.status !== 'paid').reduce((s, b) => s + Math.max(0, b.cents - b.paidCents), 0);
  const active = plans.filter((p) => !p.done);
  const done = plans.filter((p) => p.done);
  const owedOnPlans = active.reduce((s, p) => s + p.leftCents, 0);

  // Progress: what you owe on cards, and what's in savings
  const cards = data.accounts.filter((a) => isCardAccount(a.name));
  const savings = data.accounts.filter((a) => !isCountedAccount(a.name));
  const owedNow = cards.reduce((s, a) => s - Math.min(0, a.balanceCents), 0);
  const savedNow = savings.reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
  const history = (ids: Set<string>, sign: number) => {
    const byDate = new Map<string, number>();
    for (const h of data.balanceHistory) if (ids.has(h.accountId)) byDate.set(h.date, (byDate.get(h.date) ?? 0) + sign * h.cents);
    return [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  };
  const owedHistory = history(new Set(cards.map((a) => a.id)), -1);
  const savedHistory = history(new Set(savings.map((a) => a.id)), 1);

  return (
    <main className="page">
      <h1>Bills</h1>
      {error && <div className="banner error">{error}</div>}

      {/* This month's checklist */}
      <section className="card">
        <div className="title-row">
          <h2>This month</h2>
          <span className="muted num">{paid} of {bills.length} paid</span>
        </div>
        <div className="track" style={{ marginBottom: 8 }}>
          <div className="fill" style={{ width: `${bills.length ? (paid / bills.length) * 100 : 0}%`, background: 'var(--c1)' }} />
        </div>
        <div className="muted" style={{ marginBottom: 4 }}>{toCome > 0 ? `${noCents(toCome)} still to come — already set aside.` : 'All paid for this month.'}</div>
        {bills.map((b) => (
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
      </section>

      {/* Payment plans: Afterpay, Pay in 4, Klarna… and paycheck advances */}
      <section className="card">
        <div className="title-row">
          <h2>Payment plans</h2>
          {active.length > 0 && <span className="muted num">{noCents(owedOnPlans)} left</span>}
        </div>
        {active.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No open payment plans or advances. 🎉</p>
        ) : (
          active.map((p) => <PlanRow key={p.id} p={p} act={act} />)
        )}
        {done.length > 0 && (
          <>
            <button className="link-btn" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide finished' : `Finished (${done.length})`}</button>
            {showDone &&
              done.map((p) => (
                <div key={p.id} className="row">
                  <div className="grow muted">
                    {p.provider} · {p.kind === 'advance' ? `${noCents(p.paymentCents)} advance` : `${noCents(p.paymentCents)} × ${p.paidCount}`} · started {short(p.startedOn)}
                  </div>
                  {p.edited && <button className="mini-btn quiet" onClick={() => act(() => api.setPlan(p.id, { done: null, left: null }))}>Undo</button>}
                </div>
              ))}
          </>
        )}
        <p className="muted" style={{ margin: '8px 0 0', fontSize: 13 }}>
          Found automatically from repeating payments. Upcoming payments are set aside in what’s left on Home.
        </p>
      </section>

      {/* Progress over time */}
      {(cards.length > 0 || savings.length > 0) && (
        <section className="card">
          <h2>Your progress</h2>
          <div className="hero-split num" style={{ marginTop: 0 }}>
            {cards.length > 0 && <div><span className="label">Owed on cards</span><strong>{noCents(owedNow)}</strong></div>}
            {savings.length > 0 && <div><span className="label">In savings</span><strong>{noCents(savedNow)}</strong></div>}
            {owedOnPlans > 0 && <div><span className="label">Left on plans</span><strong>{noCents(owedOnPlans)}</strong></div>}
          </div>
          {owedHistory.length >= 2 || savedHistory.length >= 2 ? (
            <>
              {owedHistory.length >= 2 && <Spark label="Owed on cards" points={owedHistory} goodWhenDown color="var(--c5)" />}
              {savedHistory.length >= 2 && <Spark label="In savings" points={savedHistory} color="var(--c1)" />}
            </>
          ) : (
            <p className="muted" style={{ marginBottom: 0 }}>The app saves your balances each time it syncs. In a few days you’ll see whether they’re going the right way.</p>
          )}
        </section>
      )}

      {/* Finished goals (tucked away) */}
      {data.goals.some((g) => g.doneOn) && (
        <details className="card">
          <summary><strong>Finished goals</strong> <span className="muted">· {data.goals.filter((g) => g.doneOn).length}</span></summary>
          {data.goals.filter((g) => g.doneOn).map((g) => (
            <div key={g.id} className="row">
              <span className="grow">🎉 {g.name}</span>
              <span className="muted" style={{ fontSize: 13 }}>{short(g.doneOn!)}</span>
            </div>
          ))}
        </details>
      )}

      {/* Which things count as bills */}
      <details className="card">
        <summary>
          <strong>Manage bills</strong> <span className="muted">· add or remove</span>
        </summary>
        <BillsEditor bills={findBills(data.transactions, data.billOverrides)} overrides={data.billOverrides} transactions={data.transactions} reload={reload} />
      </details>
    </main>
  );
}

function PlanRow({ p, act }: { p: PaymentPlan; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  if (p.kind === 'advance') {
    return (
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="grow">
          <div><strong>{p.provider}</strong> advance · {noCents(p.paymentCents - (p.provider === 'Earnin' ? 599 : 0))}</div>
          <div className="muted" style={{ fontSize: 13 }}>
            Taken {short(p.startedOn)} · ~{formatMoney(p.paymentCents)} comes out {p.nextDue ? `~${short(p.nextDue)}` : 'on payday'}
          </div>
        </div>
        <button className="mini-btn" onClick={() => act(() => api.setPlan(p.id, { done: true }))}>Paid back</button>
      </div>
    );
  }
  return (
    <div className="row" style={{ alignItems: 'flex-start' }}>
      <div className="grow">
        <div><strong>{p.provider}</strong> · {formatMoney(p.paymentCents)} each</div>
        <div className="muted" style={{ fontSize: 13 }}>
          {p.paidCount} of {p.totalCount} paid · next ~{short(p.nextDue!)} · {noCents(p.leftCents)} left
        </div>
        <div className="plan-steps" aria-label={`${p.paidCount} of ${p.totalCount} paid`}>
          {Array.from({ length: p.totalCount }, (_, i) => <span key={i} className={i < p.paidCount ? 'on' : ''} />)}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
        <button className="mini-btn" onClick={() => act(() => api.setPlan(p.id, { done: true }))}>Finished</button>
        <div className="stepper" aria-label="Payments left">
          <button onClick={() => act(() => api.setPlan(p.id, { left: Math.max(0, p.leftCount - 1) }))} aria-label="One fewer payment left">−</button>
          <span className="num">{p.leftCount} left</span>
          <button onClick={() => act(() => api.setPlan(p.id, { left: p.leftCount + 1 }))} aria-label="One more payment left">+</button>
        </div>
      </div>
    </div>
  );
}

/** A tiny line of bars showing a balance over time. */
function Spark({ label, points, color, goodWhenDown }: { label: string; points: [string, number][]; color: string; goodWhenDown?: boolean }) {
  const max = Math.max(1, ...points.map((p) => p[1]));
  const first = points[0][1];
  const last = points[points.length - 1][1];
  const change = last - first;
  const good = goodWhenDown ? change < 0 : change > 0;
  return (
    <div style={{ marginTop: 14 }}>
      <div className="title-row">
        <span className="label">{label}</span>
        <span className={`num ${change === 0 ? 'muted' : good ? 'down' : 'up'}`} style={{ fontSize: 13 }}>
          {change === 0 ? 'no change' : `${change > 0 ? '▲' : '▼'} ${noCents(Math.abs(change))} since ${short(points[0][0])}`}
        </span>
      </div>
      <div className="spark" role="img" aria-label={`${label}: ${points.map(([d, c]) => `${short(d)} ${noCents(c)}`).join(', ')}`}>
        {points.slice(-30).map(([d, c]) => <span key={d} style={{ height: `${Math.max(4, (c / max) * 100)}%`, background: color }} title={`${short(d)}: ${noCents(c)}`} />)}
      </div>
    </div>
  );
}

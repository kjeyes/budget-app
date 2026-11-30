import { useState } from 'react';
import { merchantKey } from '../../../shared/categorize';
import { isNeed } from '../../../shared/categories';
import type { Nudge } from '../../../shared/insights';
import { addDays, daysBetween } from '../../../shared/payperiod';
import { classify } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';
import { api, type AppData } from '../api';
import { makeCategoryColors } from '../categoryStyle';
import { allCategories, CategorySheet } from '../components/CategorySheet';
import { RangePicker } from '../components/RangePicker';
import { TransactionList } from '../components/TransactionList';
import { useMoney } from '../useMoney';
import { useRange } from '../useRange';

const noCents = (c: number) => formatMoney(c).replace(/\.\d\d$/, '');
const short = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function ago(iso: string | null): string {
  if (!iso) return 'not synced yet';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** Home: made vs spent, a few heads-ups, this month's bills, and recent purchases. */
export function HomePage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const r = useRange(data.transactions);
  const m = useMoney(data, r);
  const [picking, setPicking] = useState<Transaction | null>(null);
  const [allNudges, setAllNudges] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const colors = makeCategoryColors(data.transactions);
  const { insight, made, spent, bills } = m;
  const left = insight.leftCents;
  const daysToPayday = r.period && r.isNow ? daysBetween(r.today, r.period.end) + 1 : null;
  const msMax = Math.max(1, made, spent);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      await reload();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** "Got it": hide until the end of this pay period / month (late-bill notes: until next month). */
  const hide = (n: Nudge) => act(() => api.hideNudge(n.id, n.id.startsWith('late:') ? addDays(`${r.today.slice(0, 7)}-28`, 4) : r.range.end));
  const runAction = (a: NonNullable<Nudge['actions']>[number]) =>
    act(() => (a.action === 'not-bill' ? api.setBill(a.target, false) : api.setPlan(a.target, { done: true })));

  const billsPaid = bills.filter((b) => b.status === 'paid').length;
  const billsLeft = bills.filter((b) => b.status !== 'paid').reduce((s, b) => s + Math.max(0, b.cents - b.paidCents), 0);
  const nextBills = bills.filter((b) => b.status !== 'paid').slice(0, 3);
  const staleSync = data.bankConnected && (!data.lastSyncAt || Date.now() - new Date(data.lastSyncAt).getTime() > 36 * 3600 * 1000);

  return (
    <main className="page">
      <div className="muted">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      <h1>Home</h1>
      {error && <div className="banner error">{error}</div>}
      {data.syncWarnings.length > 0 && (
        <a href="#/settings" className="banner error" style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
          ⚠️ {data.syncWarnings[0]} — log in to that bank again on the SimpleFIN website.
        </a>
      )}

      {data.transactions.length === 0 ? (
        <div className="card">
          <h2>No purchases yet</h2>
          <p className="muted" style={{ margin: 0 }}>
            Connect your bank or import a CSV in <a href="#/settings">Settings</a>.
          </p>
        </div>
      ) : (
        <>
          {/* Made vs. spent */}
          <section className="card hero">
            <RangePicker r={r} />
            <div className="ms">
              <div>
                <div className="label">Made</div>
                <div className="ms-amt">{noCents(made)}</div>
              </div>
              <div>
                <div className="label">Spent</div>
                <div className="ms-amt">{noCents(spent)}</div>
              </div>
            </div>
            <div className="ms-bars" aria-hidden="true">
              <span style={{ width: `${(made / msMax) * 100}%`, background: 'var(--money-in)' }} />
              <span style={{ width: `${(spent / msMax) * 100}%`, background: 'var(--money-out)' }} />
            </div>
            <div className={`ms-result ${made - spent >= 0 ? 'down' : 'up'}`}>
              {made - spent >= 0 ? `${noCents(made - spent)} ${r.isNow ? 'left' : 'left over'}` : `${noCents(spent - made)} more than you made`}
            </div>
            {r.isNow && (
              <div className="muted" style={{ marginTop: 4 }}>
                {insight.billsDueCents > 0 && (
                  <>
                    {left >= 0 ? `${noCents(left)} after` : `Short ${noCents(-left)} with`} {noCents(insight.billsDueCents)} in bills & plan payments still to come ·{' '}
                  </>
                )}
                {left > 0 && insight.daysLeft > 0 && `≈ ${noCents(insight.perDayCents)}/day · `}
                {daysToPayday !== null
                  ? `payday in ${daysToPayday} day${daysToPayday === 1 ? '' : 's'}`
                  : insight.daysLeft === 0
                    ? 'last day of the month'
                    : `${insight.daysLeft} day${insight.daysLeft === 1 ? '' : 's'} left this month`}
              </div>
            )}
            {data.bankConnected && (
              <div className={`updated ${staleSync ? 'up' : ''}`}>
                {staleSync ? '⚠︎ ' : ''}Updated {ago(data.lastSyncAt)}
              </div>
            )}
          </section>

          {/* A few heads-ups, each with "Got it" */}
          {data.showHeadsUp && m.nudges.length > 0 && (
            <section className="card">
              <h2>Heads up</h2>
              <ul className="nudges">
                {m.nudges.slice(0, allNudges ? undefined : 3).map((n) => (
                  <li key={n.id} className={`nudge ${n.tone}`}>
                    <span className="nudge-dot" aria-hidden="true">{n.tone === 'alert' ? '!' : n.tone === 'good' ? '✓' : 'i'}</span>
                    <div style={{ flex: 1 }}>
                      <div>{n.text}</div>
                      <div className="nudge-actions">
                        {n.actions?.map((a) => (
                          <button key={a.label} className="mini-btn" onClick={() => runAction(a)}>{a.label}</button>
                        ))}
                        <button className="mini-btn quiet" onClick={() => hide(n)}>Got it</button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {m.nudges.length > 3 && (
                <button className="link-btn" onClick={() => setAllNudges(!allNudges)}>{allNudges ? 'Show fewer' : `${m.nudges.length - 3} more`}</button>
              )}
            </section>
          )}

          {/* Bills this month (short version — the Bills tab has everything) */}
          {bills.length > 0 && (
            <a href="#/bills" className="card card-link">
              <div className="title-row">
                <h2>Bills this month</h2>
                <span className="muted num">{billsPaid} of {bills.length} paid ›</span>
              </div>
              <div className="track" style={{ marginBottom: 8 }}>
                <div className="fill" style={{ width: `${(billsPaid / bills.length) * 100}%`, background: 'var(--c1)' }} />
              </div>
              {nextBills.length === 0 ? (
                <div className="muted">All paid for this month.</div>
              ) : (
                <>
                  <div className="muted" style={{ marginBottom: 4 }}>{noCents(billsLeft)} still to come — already set aside.</div>
                  {nextBills.map((b) => (
                    <div key={b.merchant} className={`row bill-row ${b.status}`}>
                      <span className="bill-check" aria-hidden="true">{b.status === 'late' ? '!' : ''}</span>
                      <div className="grow">
                        <div>{b.merchant}</div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {b.status === 'late' ? `Usually ~${short(b.dueOn)} · not seen yet` : `Due ~${short(b.dueOn)}`}
                          {b.beforePayday && <span className="pill">before payday</span>}
                        </div>
                      </div>
                      <span className="num">{noCents(b.cents)}</span>
                    </div>
                  ))}
                </>
              )}
            </a>
          )}

          <div className="section-title">
            <h2>Recent</h2>
            <span className="muted">Tap to change</span>
          </div>
          <TransactionList key={r.range.start} transactions={m.rangeTxs} onPick={setPicking} colors={colors} bucketOf={m.bucketer.bucketOf} limit={10} />
        </>
      )}

      <CategorySheet
        target={
          picking
            ? (() => {
                const b = m.bucketer.bucketOf(picking);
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

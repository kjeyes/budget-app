import { useEffect, useMemo, useState } from 'react';
import { budgetTotal, suggestBudget, type Budget } from '../../../shared/budget';
import {
  buildPlan,
  findBills,
  findDebtSignals,
  NEEDS_CATEGORIES,
  recommendPlan,
  typicalAverages,
  type GoalFocus,
  type Plan,
  type PlanId,
} from '../../../shared/plans';
import { categoryLabel, isCountedAccount } from '../../../shared/rules';
import { currentMonthKey, formatMoney, monthLabel } from '../../../shared/summary';
import { monthlyTotals } from '../../../shared/trends';
import { api, type AppData, type BankAccount } from '../api';

const PLANS: { id: PlanId; name: string; tagline: string }[] = [
  {
    id: 'balanced',
    name: 'Balanced',
    tagline: 'For when you’re already living within what comes in. Keeps your spending about the same, sets a little aside, and shows where you stand.',
  },
  { id: 'fifty', name: '50 / 30 / 20', tagline: 'A steady, classic split: up to 50% needs, 30% wants, at least 20% to savings and debt.' },
  {
    id: 'ahead',
    name: 'Get ahead',
    tagline: 'For getting back in control when you’re spending more than comes in or carrying debt. At least 30% goes to paying off debt or building savings; wants are capped at 20%.',
  },
];

/** Dollars as typed -> cents. */
function toCents(text: string): number {
  const n = Number(text.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}
const toDollars = (cents: number) => (cents / 100).toFixed(0);
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export function BudgetPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const thisMonth = currentMonthKey();
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  useEffect(() => {
    api.bank().then((b) => setAccounts(b.accounts)).catch(() => {});
  }, []);

  // Everything the plans are built from
  const basis = useMemo(() => {
    const s = suggestBudget(monthlyTotals(data.transactions, thisMonth), thisMonth);
    if (!s) return null;
    const bills = findBills(data.transactions, data.billOverrides);
    const typical = typicalAverages(data.transactions, s.months, bills);
    const signals = findDebtSignals(data.transactions, s.months);
    const nowWants = Object.entries(typical.averages)
      .filter(([c]) => !NEEDS_CATEGORIES.has(c))
      .reduce((sum, [, v]) => sum + v, 0);
    return { s, bills, typical, signals, nowWants };
  }, [data.transactions, data.billOverrides, thisMonth]);

  const cards = accounts.filter((a) => isCountedAccount(a.name) && a.balanceCents < 0);
  const debtCents = cards.reduce((s, a) => s - a.balanceCents, 0);

  const saved = data.plan;
  const [planId, setPlanId] = useState<PlanId>(saved && saved.id !== 'custom' ? saved.id : 'balanced');
  const [focus, setFocus] = useState<GoalFocus>(saved?.focus ?? 'debt');
  const [draft, setDraft] = useState<Record<string, string> | null>(
    Object.keys(data.budgets).length ? Object.fromEntries(Object.entries(data.budgets).map(([c, v]) => [c, toDollars(v)])) : null
  );
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const plans = useMemo(() => {
    if (!basis) return null;
    const input = {
      incomeCents: basis.s.averageIncomeCents,
      averages: basis.typical.averages,
      bills: basis.bills,
      debtCents,
    };
    const built = Object.fromEntries(PLANS.map((p) => [p.id, buildPlan(p.id, input, focus)])) as Record<PlanId, Plan>;
    return { built, recommended: recommendPlan(input, built, basis.s.averageSpentCents, basis.signals.apps) };
  }, [basis, debtCents, focus]);

  if (!basis || !plans) {
    return (
      <main className="page">
        <h1>Budget</h1>
        <div className="card muted">
          Connect your bank or import a CSV first (on <a href="#/settings">Bank &amp; Settings</a>). Plans are built from what you
          actually spend.
        </div>
      </main>
    );
  }

  const income = basis.s.averageIncomeCents;
  const plan = plans.built[planId];
  const rec = plans.recommended;
  // The amounts shown in the category list: your edits, or the chosen plan's
  const shown: Record<string, string> = draft ?? Object.fromEntries(Object.entries(plan.budget).map(([c, v]) => [c, toDollars(v)]));
  const budget: Budget = Object.fromEntries(Object.entries(shown).map(([c, v]) => [c, toCents(v)]));
  const total = budgetTotal(budget);
  const edited = draft !== null && JSON.stringify(budget) !== JSON.stringify(plan.budget);
  const setAside = Math.max(0, income - total);
  const debtPay = edited ? Math.min(plan.debtPaymentCents, setAside) : plan.debtPaymentCents;
  const savings = setAside - debtPay;
  const billsTotal = basis.bills.reduce((s, b) => s + b.monthlyCents, 0);
  const months = basis.s.months;
  const monthsText =
    months.length === 1 ? monthLabel(months[0]) : `${monthLabel(months[0]).split(' ')[0]}–${monthLabel(months[months.length - 1])}`;

  function choose(id: PlanId) {
    setPlanId(id);
    if (id === 'ahead' && id === rec.id) setFocus(rec.focus);
    setDraft(null); // show the plan's own amounts
    setStatus(null);
  }

  async function save() {
    setSaving(true);
    try {
      await api.saveBudgets(budget, {
        id: edited ? 'custom' : planId,
        focus,
        savingsCents: savings,
        debtPaymentCents: debtPay,
      });
      await reload();
      setDraft(Object.fromEntries(Object.entries(budget).map(([c, v]) => [c, toDollars(v)])));
      setStatus({ kind: 'ok', text: 'Budget saved. This Month and your widget now compare against it.' });
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  }

  const categories = Object.keys(shown).sort((a, b) => (budget[b] ?? 0) - (budget[a] ?? 0));
  const segments = [
    { label: 'Needs', cents: Object.entries(budget).filter(([c]) => NEEDS_CATEGORIES.has(c)).reduce((s, [, v]) => s + v, 0), color: 'var(--seg-needs)' },
    { label: 'Wants', cents: Object.entries(budget).filter(([c]) => !NEEDS_CATEGORIES.has(c)).reduce((s, [, v]) => s + v, 0), color: 'var(--seg-wants)' },
    { label: 'Savings', cents: savings, color: 'var(--seg-savings)' },
    { label: 'Debt', cents: debtPay, color: 'var(--seg-debt)' },
  ].filter((s) => s.cents > 0);
  const wantsNow = segments.find((s) => s.label === 'Wants')?.cents ?? 0;

  return (
    <main className="page">
      <h1>Budget</h1>
      {saved && (
        <div className="banner">
          Your plan: <strong>{saved.id === 'custom' ? 'Custom' : PLANS.find((p) => p.id === saved.id)?.name}</strong> ·{' '}
          {formatMoney(budgetTotal(data.budgets))}/month
        </div>
      )}

      <section className="card">
        <h2>Pick a plan</h2>
        <p className="muted" style={{ marginTop: -4 }}>
          Based on {monthsText}: about <strong className="num">{formatMoney(income)}</strong> comes in each month. Your bills are{' '}
          <strong className="num">{formatMoney(billsTotal)}</strong> a month and are always fully covered.
        </p>
        <div className="banner" style={{ marginBottom: 12 }}>
          <strong>Recommended for you: {PLANS.find((p) => p.id === rec.id)?.name}.</strong> {rec.reason}
        </div>
        <div className="plan-list">
          {PLANS.map((p) => {
            const pl = plans.built[p.id];
            return (
              <button key={p.id} className={`plan ${p.id === planId ? 'selected' : ''}`} onClick={() => choose(p.id)} aria-pressed={p.id === planId}>
                <div className="plan-head">
                  <strong>
                    {p.name}
                    {p.id === rec.id && <span className="pill rec">Recommended</span>}
                  </strong>
                  <span className="radio" aria-hidden="true" />
                </div>
                <div className="muted">{p.tagline}</div>
                <div className="muted num" style={{ marginTop: 6, fontSize: 13 }}>
                  Your real split: {pl.split.needs}% needs · {pl.split.wants}% wants · {pl.split.setAside}% savings &amp; debt
                </div>
                <div className="plan-nums num">
                  <span>Spending money {formatMoney(pl.wantsCents)}</span>
                  <span>Save {formatMoney(pl.savingsCents)}</span>
                  {debtCents > 0 && <span>Debt {formatMoney(pl.debtPaymentCents)}</span>}
                </div>
              </button>
            );
          })}
        </div>
        {planId === 'ahead' && (
          <div className="segmented" role="group" aria-label="Goal">
            <button className={focus === 'debt' ? 'on' : ''} onClick={() => { setFocus('debt'); setDraft(null); }} disabled={debtCents === 0}>
              Pay off debt
            </button>
            <button className={focus === 'savings' ? 'on' : ''} onClick={() => { setFocus('savings'); setDraft(null); }}>
              Build savings
            </button>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Where your {formatMoney(income)} goes</h2>
        <div className="stack-bar" role="img" aria-label={segments.map((s) => `${s.label} ${formatMoney(s.cents)}`).join(', ')}>
          {segments.map((s) => (
            <span key={s.label} style={{ flexGrow: s.cents, background: s.color }} />
          ))}
        </div>
        <div className="legend">
          {segments.map((s) => (
            <div key={s.label} className="legend-row">
              <span className="swatch" style={{ background: s.color }} />
              <span className="grow">{s.label}</span>
              <span className="num">{formatMoney(s.cents)}</span>
              <span className="num muted" style={{ width: 44, textAlign: 'right' }}>
                {pct(s.cents, income)}%
              </span>
            </div>
          ))}
        </div>
        {total > income && <div className="banner error mt">This budget is {formatMoney(total - income)} more than usually comes in.</div>}

        <ul className="facts">
          {!edited &&
            plan.notes.map((n) => (
              <li key={n}>
                <strong>How it fits you:</strong> {n}
              </li>
            ))}
          <li>
            <strong>Spending money:</strong> {formatMoney(wantsNow)} a month for wants, compared with about{' '}
            {formatMoney(basis.nowWants)} you spend now.
          </li>
          {savings > 0 && (
            <li>
              <strong>Savings:</strong> {formatMoney(savings)} a month → about {formatMoney(savings * 12)} in a year.
            </li>
          )}
          {debtCents > 0 && (
            <li>
              <strong>Debt:</strong> you owe {formatMoney(debtCents)} on {cards.map((c) => c.name.replace(/\s*\(\d+\)$/, '')).join(' and ')}.{' '}
              {debtPay > 0
                ? `Paying ${formatMoney(debtPay)} a month clears it in about ${Math.ceil(debtCents / debtPay)} month${Math.ceil(debtCents / debtPay) === 1 ? '' : 's'}`
                : 'This plan doesn’t put extra toward it'}
              {basis.signals.interestPerMonthCents > 0 ? ` and stops about ${formatMoney(basis.signals.interestPerMonthCents)}/month in interest.` : '.'}
            </li>
          )}
          {basis.signals.apps.length > 0 && (
            <li>
              <strong>Heads up:</strong> you’ve used {basis.signals.apps.join(', ')} recently. Sticking to a plan with money set aside is
              what lets you stop needing advances and pay-later.
            </li>
          )}
        </ul>
      </section>

      <details className="card">
        <summary>
          <strong>Your bills</strong> <span className="muted">· {basis.bills.length} found · {formatMoney(billsTotal)}/month</span>
        </summary>
        <p className="muted">
          Charges that repeat every month for about the same amount. Every plan covers these in full. Something wrong or missing?{' '}
          <a href="#/categories">Fix categories &amp; bills ›</a>
        </p>
        {basis.bills.map((b, i) => (
          <a key={i} className="row row-link" href="#/categories">
            <div className="grow">
              <div>{b.merchant}</div>
              <div className="muted">{categoryLabel(b.category)}</div>
            </div>
            <span className="num">{formatMoney(b.monthlyCents)}</span>
          </a>
        ))}
        {basis.typical.oneOffs.length > 0 && (
          <>
            <p className="muted">
              <strong>One-time costs left out</strong> of your usual spending (so they don’t inflate the plan):
            </p>
            {basis.typical.oneOffs.map((o, i) => (
              <div key={i} className="row">
                <div className="grow">
                  <div>{o.merchant}</div>
                  <div className="muted">
                    {categoryLabel(o.category)} · {o.date}
                  </div>
                </div>
                <span className="num">{formatMoney(o.cents)}</span>
              </div>
            ))}
          </>
        )}
      </details>

      {status && <div className={`banner ${status.kind === 'error' ? 'error' : ''}`}>{status.text}</div>}

      <section className="card">
        <h2>By category</h2>
        <p className="muted" style={{ marginTop: -4 }}>
          Change any amount you like. Bills are already included in their category.
        </p>
        {categories.map((c) => (
          <div key={c} className="row">
            <label htmlFor={`b-${c}`} className="grow">
              {categoryLabel(c)}
              {!NEEDS_CATEGORIES.has(c) && <span className="pill">want</span>}
              <div className="muted num">usually {formatMoney(basis.typical.averages[c] ?? 0)}/mo</div>
            </label>
            <span className="money-input">
              $
              <input
                id={`b-${c}`}
                inputMode="decimal"
                value={shown[c]}
                onChange={(e) => {
                  setDraft({ ...shown, [c]: e.target.value });
                  setStatus(null);
                }}
              />
            </span>
          </div>
        ))}
        <div className="row" style={{ fontWeight: 600 }}>
          <span className="grow">Total budget</span>
          <span className="num">{formatMoney(total)}</span>
        </div>
      </section>

      <button className="btn block" onClick={save} disabled={saving}>
        {saving ? 'Saving…' : `Use this ${edited ? 'custom ' : ''}budget`}
      </button>
      {edited && (
        <button className="link-btn" onClick={() => setDraft(null)}>
          Undo my changes (back to the {PLANS.find((p) => p.id === planId)?.name} plan)
        </button>
      )}
    </main>
  );
}

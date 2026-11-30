import { useMemo, useState } from 'react';
import { budgetTotal, FLEXIBLE_CATEGORIES, fitToTarget, suggestBudget, type Budget } from '../../../shared/budget';
import { categoryLabel } from '../../../shared/rules';
import { currentMonthKey, formatMoney, monthLabel } from '../../../shared/summary';
import { monthlyTotals } from '../../../shared/trends';
import { api, type AppData } from '../api';

/** Dollars as typed ("1,234.5") -> cents. Empty or invalid -> 0. */
function toCents(text: string): number {
  const n = Number(text.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}
const toDollars = (cents: number) => (cents / 100).toFixed(0);

export function BudgetPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const thisMonth = currentMonthKey();
  const suggestion = useMemo(
    () => suggestBudget(monthlyTotals(data.transactions, thisMonth), thisMonth),
    [data.transactions, thisMonth]
  );
  const hasSaved = Object.keys(data.budgets).length > 0;

  const initial = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const c of suggestion?.categories ?? []) out[c.category] = hasSaved ? '0' : toDollars(c.suggestedCents);
    for (const [cat, cents] of Object.entries(data.budgets)) out[cat] = toDollars(cents);
    return out;
  };
  const [draft, setDraft] = useState<Record<string, string>>(initial);
  const [goal, setGoal] = useState('0');
  const [status, setStatus] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const budget: Budget = Object.fromEntries(Object.entries(draft).map(([c, v]) => [c, toCents(v)]));
  const total = budgetTotal(budget);
  const income = suggestion?.averageIncomeCents ?? 0;
  const goalCents = toCents(goal);
  const target = income - goalCents;
  const afterBudget = income - total;
  const changed = JSON.stringify(budget) !== JSON.stringify({ ...Object.fromEntries(Object.keys(budget).map((c) => [c, 0])), ...data.budgets });
  const averages = new Map(suggestion?.categories.map((c) => [c.category, c.averageCents]) ?? []);
  const categories = Object.keys(draft).sort((a, b) => (averages.get(b) ?? 0) - (averages.get(a) ?? 0));

  function trim() {
    const r = fitToTarget(budget, target);
    setDraft(Object.fromEntries(Object.entries(r.budget).map(([c, cents]) => [c, toDollars(cents)])));
    setStatus(
      r.fits
        ? { kind: 'info', text: `Trimmed ${formatMoney(r.trimmedCents)} from flexible spending. Not saved yet — check the amounts, then tap Save.` }
        : {
            kind: 'error',
            text: `Even with flexible spending at $0, your other categories are more than ${formatMoney(target)}. Lower some of them by hand, or set a smaller savings goal.`,
          }
    );
  }

  async function save() {
    setSaving(true);
    try {
      await api.saveBudgets(budget);
      await reload();
      setStatus({ kind: 'ok', text: 'Budget saved. This Month and your widget now compare against it.' });
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  }

  if (!suggestion) {
    return (
      <main className="page">
        <h1>Budget</h1>
        <div className="card muted">
          Connect your bank or import a CSV first (on <a href="#/settings">Bank &amp; Settings</a>). The budget is built from what you
          actually spend.
        </div>
      </main>
    );
  }

  const monthsText =
    suggestion.months.length === 1
      ? monthLabel(suggestion.months[0])
      : `${monthLabel(suggestion.months[0]).split(' ')[0]}–${monthLabel(suggestion.months[suggestion.months.length - 1])}`;

  return (
    <main className="page">
      <h1>Budget</h1>

      {!hasSaved && (
        <section className="card">
          <h2>Let’s set up your budget</h2>
          <p className="muted" style={{ margin: 0 }}>
            In {monthsText}, about <strong className="num">{formatMoney(income)}</strong> came in each month and you spent about{' '}
            <strong className="num">{formatMoney(suggestion.averageSpentCents)}</strong>. Each category below starts at what you
            usually spend. Lower the ones you want to cut back on, then tap Save.
          </p>
        </section>
      )}

      <section className="card">
        <div className="label">Monthly budget</div>
        <div className="big">{formatMoney(total)}</div>
        <div className={afterBudget >= 0 ? 'down' : 'up'} style={{ fontWeight: 600 }}>
          {afterBudget >= 0
            ? `Leaves ${formatMoney(afterBudget)} a month to save`
            : `${formatMoney(-afterBudget)} more than usually comes in`}
        </div>
        <div className="muted">Usually comes in: {formatMoney(income)} a month</div>

        <div className="row" style={{ marginTop: 10 }}>
          <label htmlFor="goal" className="grow">
            I want to save each month
          </label>
          <span className="money-input">
            $<input id="goal" inputMode="decimal" value={goal} onChange={(e) => setGoal(e.target.value)} />
          </span>
        </div>
        {total > target && (
          <button className="btn secondary block mt" onClick={trim}>
            Trim flexible spending to fit
          </button>
        )}
        <p className="muted" style={{ marginBottom: 0 }}>
          Flexible categories are the easiest to cut back: dining, shopping, entertainment, sending money to people, gifts, travel and
          other. Trimming lowers only those, all by the same percentage.
        </p>
      </section>

      {status && <div className={`banner ${status.kind === 'error' ? 'error' : ''}`}>{status.text}</div>}

      <section className="card">
        <h2>By category</h2>
        {categories.map((c) => (
          <div key={c} className="row">
            <label htmlFor={`b-${c}`} className="grow">
              {categoryLabel(c)}
              {FLEXIBLE_CATEGORIES.has(c) && <span className="pill">flexible</span>}
              <div className="muted num">usually {formatMoney(averages.get(c) ?? 0)}/mo</div>
            </label>
            <span className="money-input">
              $
              <input
                id={`b-${c}`}
                inputMode="decimal"
                value={draft[c]}
                onChange={(e) => {
                  setDraft({ ...draft, [c]: e.target.value });
                  setStatus(null);
                }}
              />
            </span>
          </div>
        ))}
      </section>

      <button className="btn block" onClick={save} disabled={saving || !changed}>
        {saving ? 'Saving…' : changed ? 'Save budget' : 'Saved'}
      </button>
      <button
        className="link-btn"
        onClick={() => {
          setDraft(
            Object.fromEntries(suggestion.categories.map((c) => [c.category, toDollars(c.suggestedCents)]))
          );
          setStatus({ kind: 'info', text: 'Reset to your usual spending. Not saved yet.' });
        }}
      >
        Start over from my usual spending
      </button>
    </main>
  );
}

import { useMemo, useState } from 'react';
import { merchantKey } from '../../../shared/categorize';
import type { Bill } from '../../../shared/bills';
import { categoryLabel, classify } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';
import { api } from '../api';

type Props = {
  bills: Bill[];
  overrides: Record<string, boolean>;
  transactions: Transaction[];
  reload: () => Promise<void>;
};

/** The bills list on the Budget page: remove a bill, add one the app missed, or put a removed one back. */
export function BillsEditor({ bills, overrides, transactions, reload }: Props) {
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Merchants you've spent at: name, category and typical monthly amount, biggest first
  const merchants = useMemo(() => {
    const map = new Map<string, { name: string; category: string; total: number; months: Set<string> }>();
    for (const tx of transactions) {
      const c = classify(tx);
      if (c.kind !== 'spending' || c.cents <= 0) continue;
      const key = merchantKey(tx.merchant);
      const m = map.get(key) ?? { name: tx.merchant, category: c.category, total: 0, months: new Set<string>() };
      m.total += c.cents;
      m.months.add(tx.date.slice(0, 7));
      map.set(key, m);
    }
    return map;
  }, [transactions]);

  const billKeys = new Set(bills.map((b) => merchantKey(b.merchant)));
  const removed = Object.entries(overrides)
    .filter(([, isBill]) => !isBill)
    .map(([key]) => ({ key, name: merchants.get(key)?.name ?? key }));
  const q = search.trim().toLowerCase();
  const candidates = [...merchants.entries()]
    .filter(([key, m]) => !billKeys.has(key) && overrides[key] !== false && (!q || m.name.toLowerCase().includes(q)))
    .sort((a, b) => b[1].total / b[1].months.size - a[1].total / a[1].months.size)
    .slice(0, q ? 30 : 12);

  async function set(name: string, isBill: boolean | null) {
    setBusy(name);
    try {
      await api.setBill(name, isBill);
      await reload();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  // The same merchant can have several bills (e.g. different Apple subscriptions) — show them as one row.
  const grouped = [...bills
    .reduce((map, b) => {
      const key = merchantKey(b.merchant);
      const g = map.get(key) ?? { key, name: b.merchant, category: b.category, cents: 0, count: 0 };
      g.cents += b.monthlyCents;
      g.count++;
      return map.set(key, g);
    }, new Map<string, { key: string; name: string; category: string; cents: number; count: number }>())
    .values()].sort((a, b) => b.cents - a.cents);

  return (
    <div>
      {error && <div className="banner error">{error}</div>}
      {bills.length === 0 && <p className="muted">No bills yet.</p>}
      {grouped.map((g) => (
        <div key={g.key} className="row">
          <div className="grow">
            <div>
              {g.name}
              {overrides[g.key] === true && <span className="pill">you added</span>}
            </div>
            <div className="muted">
              {categoryLabel(g.category)}
              {g.count > 1 ? ` · ${g.count} charges` : ''} · <span className="num">{formatMoney(g.cents)}</span>/mo
            </div>
          </div>
          <button className="mini-btn" disabled={busy !== null} onClick={() => set(g.name, false)}>
            {busy === g.name ? '…' : 'Not a bill'}
          </button>
        </div>
      ))}

      {removed.length > 0 && (
        <>
          <p className="muted" style={{ marginBottom: 0 }}>
            <strong>Not bills</strong> (you removed these):
          </p>
          {removed.map((r) => (
            <div key={r.key} className="row">
              <div className="grow muted">{r.name}</div>
              <button className="mini-btn" disabled={busy !== null} onClick={() => set(r.name, null)}>
                {busy === r.name ? '…' : 'Put back'}
              </button>
            </div>
          ))}
        </>
      )}

      {!adding ? (
        <button className="btn secondary block mt" onClick={() => setAdding(true)}>
          + Add a bill
        </button>
      ) : (
        <div className="mt">
          <div className="title-row">
            <strong>Add a bill</strong>
            <button className="link-btn" style={{ width: 'auto', padding: 4 }} onClick={() => setAdding(false)}>
              Done
            </button>
          </div>
          <input className="input" placeholder="Search merchants (e.g. rent, phone)" value={search} onChange={(e) => setSearch(e.target.value)} />
          {candidates.map(([key, m]) => (
            <div key={key} className="row">
              <div className="grow">
                <div>{m.name}</div>
                <div className="muted">
                  {categoryLabel(m.category)} · about <span className="num">{formatMoney(Math.round(m.total / m.months.size))}</span>/mo
                </div>
              </div>
              <button className="mini-btn" disabled={busy !== null} onClick={() => set(m.name, true)}>
                {busy === m.name ? '…' : 'Add'}
              </button>
            </div>
          ))}
          {candidates.length === 0 && <p className="muted">No matching merchants.</p>}
        </div>
      )}
    </div>
  );
}

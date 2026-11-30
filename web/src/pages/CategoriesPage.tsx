import { useMemo, useState } from 'react';
import { merchantKey } from '../../../shared/categorize';
import { findBills } from '../../../shared/plans';
import { categoryLabel, classify } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';
import { api, type AppData } from '../api';
import { allCategories, CategorySheet } from '../components/CategorySheet';

type Filter = 'all' | 'review' | 'bills';

type MerchantRow = {
  key: string;
  merchant: string;
  latest: Transaction;
  count: number;
  spentCents: number;
  isTransfer: boolean;
  category: string;
  autoBill: boolean;
  override: boolean | undefined;
  isBill: boolean;
};

/** Every merchant once, with its category. Tap to change it for all purchases from that merchant. */
export function CategoriesPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo(() => {
    const autoBills = new Set(findBills(data.transactions).map((b) => merchantKey(b.merchant)));
    const finalBills = new Set(findBills(data.transactions, data.billOverrides).map((b) => merchantKey(b.merchant)));
    const byKey = new Map<string, MerchantRow>();
    // Newest first, so the first one seen is the latest purchase
    for (const tx of data.transactions) {
      const c = classify(tx);
      if (c.kind === 'income') continue;
      const key = merchantKey(tx.merchant);
      if (!key) continue;
      let row = byKey.get(key);
      if (!row) {
        row = {
          key,
          merchant: tx.merchant,
          latest: tx,
          count: 0,
          spentCents: 0,
          isTransfer: c.kind === 'transfer',
          category: c.category,
          autoBill: autoBills.has(key),
          override: data.billOverrides[key],
          isBill: finalBills.has(key),
        };
        byKey.set(key, row);
      }
      row.count++;
      if (c.kind === 'spending') row.spentCents += c.cents;
    }
    return [...byKey.values()].sort((a, b) => b.spentCents - a.spentCents || b.count - a.count);
  }, [data.transactions, data.billOverrides]);

  const categories = useMemo(() => allCategories(data.transactions), [data.transactions]);
  const q = search.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (filter === 'all' || (filter === 'review' && r.category === 'uncategorized') || (filter === 'bills' && r.isBill)) &&
      (!q || r.merchant.toLowerCase().includes(q))
  );
  const reviewCount = rows.filter((r) => r.category === 'uncategorized').length;
  const open = rows.find((r) => r.key === openKey) ?? null;

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      await reload();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <main className="page">
      <a href="#/budget" className="back-link">
        ‹ Budget
      </a>
      <h1>Categories &amp; bills</h1>
      <p className="muted" style={{ marginTop: -4 }}>
        Tap a merchant to change its category for every purchase — past and future — or to mark it as a bill.
      </p>
      {error && <div className="banner error">{error}</div>}

      <input className="input" placeholder="Search merchants" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="segmented" role="group" aria-label="Show">
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
          All ({rows.length})
        </button>
        <button className={filter === 'review' ? 'on' : ''} onClick={() => setFilter('review')}>
          Uncategorized ({reviewCount})
        </button>
        <button className={filter === 'bills' ? 'on' : ''} onClick={() => setFilter('bills')}>
          Bills ({rows.filter((r) => r.isBill).length})
        </button>
      </div>

      <div className="tx-list" style={{ marginTop: 12 }}>
        {shown.length === 0 && <div className="tx muted">Nothing here.</div>}
        {shown.map((r) => (
          <button key={r.key} className={`tx ${r.isTransfer ? 'transfer' : ''}`} onClick={() => setOpenKey(r.key)}>
            <span className="left">
              <div className="merchant">
                {r.merchant}
                {r.isBill && <span className="pill">bill</span>}
              </div>
              <div className="details">
                {r.count} purchase{r.count === 1 ? '' : 's'}
                {r.spentCents > 0 ? ` · ${formatMoney(r.spentCents)}` : ''}
              </div>
            </span>
            <span className={`chip ${r.category === 'uncategorized' ? 'chip-warn' : ''}`}>
              {r.isTransfer ? 'Transfer' : categoryLabel(r.category)}
            </span>
          </button>
        ))}
      </div>

      <CategorySheet
        target={
          open
            ? {
                merchant: open.merchant,
                subtitle: `${open.count} purchase${open.count === 1 ? '' : 's'}${open.spentCents ? ` · ${formatMoney(open.spentCents)}` : ''}`,
                current: open.isTransfer ? 'transfers' : open.category,
                bill: open.isTransfer ? undefined : { auto: open.autoBill, override: open.override },
              }
            : null
        }
        categories={categories}
        onPick={(category) => {
          const r = open;
          setOpenKey(null);
          if (r) act(() => api.setCategory({ id: r.latest.id, merchant: r.latest.merchant }, category, true));
        }}
        onBill={(isBill) => open && act(() => api.setBill(open.latest.merchant, isBill))}
        onClose={() => setOpenKey(null)}
      />
    </main>
  );
}

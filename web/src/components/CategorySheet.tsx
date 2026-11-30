import { useEffect, useState } from 'react';
import { categoryDefs } from '../../../shared/categories';
import { categoryKey, categoryLabel } from '../../../shared/rules';
import type { Transaction } from '../../../shared/types';

/** What's being changed: one purchase (has an id) or a whole merchant. */
export type SheetTarget = {
  merchant: string;
  /** Present when changing one purchase: offers "use for every purchase from this merchant". */
  id?: string;
  subtitle?: string;
  current: string;
  /** Present to show the "Is this a bill?" choice. */
  bill?: { auto: boolean; override: boolean | undefined };
};

type Props = {
  target: SheetTarget | null;
  categories: string[];
  onPick: (category: string, applyToAll: boolean) => void;
  onBill?: (isBill: boolean | null) => void;
  onClose: () => void;
};

/** Every category to offer: the standard ones plus any you've used or made, A–Z. */
export function allCategories(transactions: Transaction[]): string[] {
  return [...categoryDefs(transactions.map((t) => t.category)).map((d) => d.key), 'transfers'].sort((a, b) =>
    categoryLabel(a).localeCompare(categoryLabel(b))
  );
}

/** Slides up to change a category (for one purchase or every purchase from a merchant). */
export function CategorySheet({ target, categories, onPick, onBill, onClose }: Props) {
  const [applyToAll, setApplyToAll] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    setSearch('');
    if (!target) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  if (!target) return null;
  const q = search.trim().toLowerCase();
  const shown = q ? categories.filter((c) => categoryLabel(c).toLowerCase().includes(q)) : categories;
  const newKey = categoryKey(search);
  const canCreate = newKey.length >= 2 && !categories.includes(newKey);
  const forAll = !target.id || applyToAll;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Change category" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="grow">
            <h2>{target.merchant}</h2>
            {target.subtitle && <div className="muted num">{target.subtitle}</div>}
          </div>
          <button className="link-btn" style={{ width: 'auto', padding: '4px 0' }} onClick={onClose}>
            Done
          </button>
        </div>

        {target.bill && onBill && (
          <div className="card" style={{ padding: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Is this a bill?</div>
            <div className="segmented" role="group" aria-label="Is this a bill?" style={{ marginTop: 0 }}>
              <button className={target.bill.override === undefined ? 'on' : ''} onClick={() => onBill(null)}>
                Auto ({target.bill.auto ? 'yes' : 'no'})
              </button>
              <button className={target.bill.override === true ? 'on' : ''} onClick={() => onBill(true)}>
                Bill
              </button>
              <button className={target.bill.override === false ? 'on' : ''} onClick={() => onBill(false)}>
                Not a bill
              </button>
            </div>
            <div className="muted" style={{ marginTop: 6, fontSize: 13 }}>
              Bills are always fully covered in your budget plans.
            </div>
          </div>
        )}

        {target.id && (
          <label className="toggle-row">
            <span>Use for every “{target.merchant}” purchase, now and in future</span>
            <input type="checkbox" checked={applyToAll} onChange={(e) => setApplyToAll(e.target.checked)} />
          </label>
        )}
        {!target.id && <p className="muted" style={{ marginTop: 0 }}>Changes every purchase from this merchant, now and in future.</p>}

        <input
          className="input"
          placeholder="Search or type a new category"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ marginBottom: 10 }}
          aria-label="Search categories"
        />
        <div className="option-list">
          {canCreate && (
            <button className="option" onClick={() => onPick(newKey, forAll)}>
              <span>
                <strong>+ New category:</strong> {categoryLabel(newKey)}
              </span>
            </button>
          )}
          {shown.map((c) => (
            <button key={c} className="option" onClick={() => onPick(c, forAll)} aria-pressed={c === target.current}>
              <span>{categoryLabel(c)}</span>
              {c === target.current && <span className="check">✓</span>}
            </button>
          ))}
          {shown.length === 0 && !canCreate && <div className="option muted">No matching category.</div>}
        </div>
      </div>
    </div>
  );
}

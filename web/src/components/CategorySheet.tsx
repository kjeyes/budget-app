import { useEffect, useState } from 'react';
import { subcategories } from '../../../shared/categories';
import { categoryKey, categoryLabel } from '../../../shared/rules';
import type { Transaction } from '../../../shared/types';
import { api } from '../api';

/** What's being changed: one purchase (has an id) or a whole merchant. */
export type SheetTarget = {
  merchant: string;
  /** Present when changing one purchase: offers "use for every purchase from this merchant". */
  id?: string;
  subtitle?: string;
  current: string;
  /** Present to show the "Is this a bill?" choice. */
  bill?: { auto: boolean; override: boolean | undefined };
  /** How many purchases this merchant has — if more than 1, you're asked "all of them?" */
  sameMerchantCount?: number;
};

type Props = {
  target: SheetTarget | null;
  categories: string[];
  onPick: (category: string, applyToAll: boolean) => void;
  onBill?: (isBill: boolean | null) => void;
  onClose: () => void;
};

/** What you can pick: Need or Want (no category), your own categories, or "not counted". */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function allCategories(_transactions?: Transaction[]): string[] {
  return ['needs', 'wants', ...subcategories().map((d) => d.key), 'transfers'];
}

const OPTION_LABEL: Record<string, string> = { needs: 'Need — no category', wants: 'Want — no category', transfers: 'Not counted (transfer)' };
const optionLabel = (c: string) => OPTION_LABEL[c] ?? categoryLabel(c);

/** Slides up to change a category (for one purchase or every purchase from a merchant). */
export function CategorySheet({ target, categories, onPick, onBill, onClose }: Props) {
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<string | null>(null); // category waiting for "all or just this one?"

  useEffect(() => {
    setSearch('');
    setPending(null);
    if (!target) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  if (!target) return null;
  const q = search.trim().toLowerCase();
  const shown = q ? categories.filter((c) => optionLabel(c).toLowerCase().includes(q)) : categories;
  const newKey = categoryKey(search);
  const canCreate = newKey.length >= 2 && !categories.includes(newKey);
  const many = !!target.id && (target.sameMerchantCount ?? 0) > 1;
  /** One purchase: ask about the rest from this place. A whole merchant: apply to all. */
  const choose = (c: string) => (many ? setPending(c) : onPick(c, !target.id));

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

        {!target.id && <p className="muted" style={{ marginTop: 0 }}>Changes every purchase from this merchant, now and in future.</p>}

        <input
          className="input"
          placeholder="Search, or type a name for a new category"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ marginBottom: 10 }}
          aria-label="Search categories"
        />
        <div className="option-list">
          {canCreate &&
            (['want', 'need'] as const).map((kind) => (
              <button
                key={kind}
                className="option"
                onClick={async () => {
                  // Make the new category (inside Needs or Wants), then use it
                  await api.acceptSuggestion({ key: newKey, name: search.trim(), kind, merchants: [] });
                  choose(newKey);
                }}
              >
                <span>
                  <strong>+ New {kind === 'need' ? 'Need' : 'Want'} category:</strong> {search.trim()}
                </span>
              </button>
            ))}
          {shown.map((c) => (
            <button key={c} className="option" onClick={() => choose(c)} aria-pressed={c === target.current}>
              <span>{optionLabel(c)}</span>
              {c === target.current && <span className="check">✓</span>}
            </button>
          ))}
          {shown.length === 0 && !canCreate && <div className="option muted">No matching category.</div>}
        </div>

        {pending && (
          <div className="ask-backdrop" onClick={() => setPending(null)}>
            <div className="ask" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <h2 style={{ marginBottom: 6 }}>All {target.merchant} purchases?</h2>
              <p className="muted" style={{ marginTop: 0 }}>
                Put all {target.sameMerchantCount} {target.merchant} purchases in {optionLabel(pending).replace(' — no category', 's')}? Future ones will go there too.
              </p>
              <button className="btn block" onClick={() => onPick(pending, true)}>Yes, all {target.merchant}</button>
              <button className="btn secondary block mt" onClick={() => onPick(pending, false)}>Just this one</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

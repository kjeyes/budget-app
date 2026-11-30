import { useEffect, useState } from 'react';
import { categoryLabel, classify } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';

type Props = {
  tx: Transaction | null;
  categories: string[];
  onPick: (category: string, applyToAll: boolean) => void;
  onClose: () => void;
};

/** Slides up to pick a category for a transaction (or for every transaction from that merchant). */
export function CategorySheet({ tx, categories, onPick, onClose }: Props) {
  const [applyToAll, setApplyToAll] = useState(true);

  useEffect(() => {
    if (!tx) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tx, onClose]);

  if (!tx) return null;
  const current = classify(tx).category;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Change category" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="grow">
            <h2>{tx.merchant}</h2>
            <div className="muted num">
              {formatMoney(tx.amountCents)} · {tx.date}
            </div>
          </div>
          <button className="link-btn" style={{ width: 'auto', padding: '4px 0' }} onClick={onClose}>
            Cancel
          </button>
        </div>
        <label className="toggle-row">
          <span>Use for every “{tx.merchant}” transaction, now and in future</span>
          <input type="checkbox" checked={applyToAll} onChange={(e) => setApplyToAll(e.target.checked)} />
        </label>
        <div className="option-list">
          {categories.map((c) => (
            <button key={c} className="option" onClick={() => onPick(c, applyToAll)} aria-pressed={c === current}>
              <span>{categoryLabel(c)}</span>
              {c === current && <span className="check">✓</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

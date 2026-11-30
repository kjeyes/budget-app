import { useState } from 'react';
import { categoryLabel, classify } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';
import { CategoryIcon, type CategoryColors } from '../categoryStyle';

const BUCKET_WORD: Record<string, string> = { bills: 'Bill', needs: 'Need', wants: 'Want' };

const shortDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** A list of purchases with category icons. Shows `limit` at first, with a button for the rest. Tap one to change its category. */
export function TransactionList({
  transactions,
  onPick,
  colors,
  bucketOf,
  limit = 10,
}: {
  transactions: Transaction[];
  onPick: (tx: Transaction) => void;
  colors: CategoryColors;
  /** Bills / Needs / Wants / your category, for the label and icon. */
  bucketOf?: (tx: Transaction) => string | null;
  limit?: number;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? transactions : transactions.slice(0, limit);
  const more = transactions.length - limit;

  if (transactions.length === 0) return <div className="card muted">No purchases yet.</div>;
  return (
    <div className="tx-list">
      {visible.map((tx) => {
        const c = classify(tx);
        const bucket = bucketOf?.(tx) ?? null;
        const cat = c.kind === 'transfer' ? 'transfers' : c.kind === 'income' ? 'income' : bucket ?? c.category;
        const { color, tint } = colors(cat);
        const label =
          c.kind === 'transfer' ? 'Transfer' : c.kind === 'income' ? 'Income' : bucket ? BUCKET_WORD[bucket] ?? categoryLabel(bucket) : categoryLabel(c.category);
        return (
          <button key={tx.id} className={`tx ${c.kind === 'transfer' ? 'transfer' : ''}`} onClick={() => onPick(tx)}>
            <span className="tx-icon" style={{ background: tint, color }}>
              <CategoryIcon category={cat} />
            </span>
            <span className="left">
              <div className="merchant">{tx.merchant}</div>
              <div className="details">
                {shortDate(tx.date)} · {c.note ?? label}
              </div>
            </span>
            <span className={`num ${tx.amountCents > 0 ? 'pos' : ''}`}>
              {tx.amountCents > 0 ? '+' : ''}
              {formatMoney(tx.amountCents)}
            </span>
          </button>
        );
      })}
      {more > 0 && (
        <button className="link-btn" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `See all ${transactions.length}`}
        </button>
      )}
    </div>
  );
}

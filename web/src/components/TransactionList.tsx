import { useState } from 'react';
import { categoryLabel, classify } from '../../../shared/rules';
import { formatMoney, monthLabel } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';

const RECENT_COUNT = 10;

/** Shows the 10 most recent, with a button to show the rest. Tap a row to change its category. */
export function TransactionList({ transactions, onPick }: { transactions: Transaction[]; onPick: (tx: Transaction) => void }) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? transactions : transactions.slice(0, RECENT_COUNT);
  const more = transactions.length - RECENT_COUNT;

  return (
    <>
      <h2 style={{ marginTop: 18, marginBottom: 2 }}>{more > 0 && !showAll ? 'Recent transactions' : `Transactions (${transactions.length})`}</h2>
      <p className="muted" style={{ margin: '0 0 10px' }}>Tap a purchase to change its category.</p>
      {transactions.length === 0 ? (
        <div className="card muted">No transactions this month.</div>
      ) : (
        <div className="tx-list">
          {visible.map((tx) => {
            const c = classify(tx);
            const details = [
              `${monthLabel(tx.date.slice(0, 7)).slice(0, 3)} ${Number(tx.date.slice(8, 10))}`,
              c.note ?? '',
              tx.account,
            ].filter(Boolean);
            const label = c.kind === 'transfer' ? 'Transfer' : c.kind === 'income' ? 'Income' : categoryLabel(c.category);
            return (
              <button key={tx.id} className={`tx ${c.kind === 'transfer' ? 'transfer' : ''}`} onClick={() => onPick(tx)}>
                <span className="left">
                  <div className="merchant">{tx.merchant}</div>
                  <div className="details">
                    <span className={`chip ${c.category === 'uncategorized' ? 'chip-warn' : ''}`}>{label}</span> {details.join(' · ')}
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
              {showAll ? 'Show fewer' : `Show all ${transactions.length} transactions (${more} more)`}
            </button>
          )}
        </div>
      )}
    </>
  );
}

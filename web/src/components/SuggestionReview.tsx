import { useMemo, useState } from 'react';
import { subcategories } from '../../../shared/categories';
import { merchantKey } from '../../../shared/categorize';
import { categoryKey, classify } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import type { Suggestion } from '../../../shared/suggestions';
import { api } from '../api';

const short = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

type Ask = { key: string; merchant: string; count: number; txId: string };

/**
 * Review a suggested category purchase by purchase. Saying yes to one purchase asks
 * whether every purchase from that place should go there too (including future ones).
 */
export function SuggestionReview({ suggestion, onClose, onSaved }: { suggestion: Suggestion; onClose: () => void; onSaved: () => Promise<void> }) {
  const existing = subcategories().some((d) => d.key === suggestion.id);
  const [name, setName] = useState(suggestion.name);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [allFrom, setAllFrom] = useState<Set<string>>(new Set()); // merchant keys: "all purchases from here"
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Purchases grouped by place, biggest first
  const places = useMemo(() => {
    const map = new Map<string, { key: string; merchant: string; txs: typeof suggestion.transactions; cents: number }>();
    for (const t of suggestion.transactions) {
      const k = merchantKey(t.merchant);
      const e = map.get(k) ?? { key: k, merchant: t.merchant, txs: [], cents: 0 };
      e.txs.push(t);
      e.cents += classify(t).cents;
      map.set(k, e);
    }
    return [...map.values()].sort((a, b) => b.cents - a.cents);
  }, [suggestion]);

  const toggle = (setter: typeof setChosen, ids: string[], on: boolean) =>
    setter((prev) => {
      const next = new Set(prev);
      for (const id of ids) on ? next.add(id) : next.delete(id);
      return next;
    });

  function tapPurchase(placeKey: string, merchant: string, txId: string, count: number) {
    if (chosen.has(txId)) {
      toggle(setChosen, [txId], false);
      toggle(setAllFrom, [placeKey], false);
      return;
    }
    if (count > 1 && !asked.has(placeKey)) {
      setAsk({ key: placeKey, merchant, count, txId });
      return;
    }
    toggle(setChosen, [txId], true);
  }

  function answer(all: boolean) {
    if (!ask) return;
    const place = places.find((p) => p.key === ask.key)!;
    setAsked((prev) => new Set(prev).add(ask.key));
    if (all) {
      toggle(setChosen, place.txs.map((t) => t.id), true);
      toggle(setAllFrom, [ask.key], true);
    } else {
      toggle(setChosen, [ask.txId], true);
    }
    setAsk(null);
  }

  async function save() {
    setSaving(true);
    try {
      const key = existing ? suggestion.id : categoryKey(name) || suggestion.id;
      const allNames = places.filter((p) => allFrom.has(p.key)).map((p) => p.merchant);
      const ids = places.filter((p) => !allFrom.has(p.key)).flatMap((p) => p.txs.filter((t) => chosen.has(t.id)).map((t) => t.id));
      await api.applySuggestion({
        key,
        name: name.trim() || suggestion.name,
        kind: suggestion.kind,
        allFrom: allNames,
        transactionIds: ids,
        skipMerchants: places.filter((p) => !allFrom.has(p.key)).map((p) => p.merchant),
      });
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const count = chosen.size;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`Review ${suggestion.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="grow">
            <h2>Review: {suggestion.name}</h2>
            <div className="muted">{suggestion.kind === 'need' ? 'Needs' : 'Wants'} · tap the purchases that belong here</div>
          </div>
          <button className="link-btn" style={{ width: 'auto', padding: '4px 0' }} onClick={onClose}>Cancel</button>
        </div>

        {!existing && (
          <label className="toggle-row">
            <span>Category name</span>
            <input className="input" style={{ maxWidth: 190, minHeight: 38 }} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        )}
        {error && <div className="banner error">{error}</div>}

        {places.map((p) => {
          const allOn = allFrom.has(p.key);
          return (
            <div key={p.key} className="card" style={{ padding: '10px 14px' }}>
              <div className="title-row">
                <div style={{ minWidth: 0 }}>
                  <strong>{p.merchant}</strong>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {p.txs.length} purchase{p.txs.length === 1 ? '' : 's'} · {formatMoney(p.cents)}
                  </div>
                </div>
                <button
                  className="mini-btn"
                  onClick={() => {
                    setAsked((prev) => new Set(prev).add(p.key));
                    toggle(setChosen, p.txs.map((t) => t.id), !allOn);
                    toggle(setAllFrom, [p.key], !allOn);
                  }}
                >
                  {allOn ? 'All ✓' : 'Add all'}
                </button>
              </div>
              {p.txs.map((t) => {
                const on = chosen.has(t.id);
                return (
                  <button key={t.id} className={`pick-row ${on ? 'on' : ''}`} onClick={() => tapPurchase(p.key, p.merchant, t.id, p.txs.length)} aria-pressed={on}>
                    <span className="pick-box" aria-hidden="true">{on ? '✓' : ''}</span>
                    <span className="grow">{short(t.date)}</span>
                    <span className="num">{formatMoney(-t.amountCents)}</span>
                  </button>
                );
              })}
            </div>
          );
        })}

        <div className="sheet-footer">
          <button className="btn block" disabled={saving || count === 0} onClick={save}>
            {saving ? 'Saving…' : count === 0 ? 'Tap purchases to add them' : `Add ${count} purchase${count === 1 ? '' : 's'} to ${name.trim() || suggestion.name}`}
          </button>
          <div className="muted center" style={{ fontSize: 13, marginTop: 6 }}>Anything you leave out stays in {suggestion.kind === 'need' ? 'Needs' : 'Wants'}.</div>
        </div>

        {ask && (
          <div className="ask-backdrop" onClick={() => setAsk(null)}>
            <div className="ask" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <h2 style={{ marginBottom: 6 }}>All {ask.merchant} purchases?</h2>
              <p className="muted" style={{ marginTop: 0 }}>
                Put all {ask.count} {ask.merchant} purchases in {name.trim() || suggestion.name}? Future ones will go there too.
              </p>
              <button className="btn block" onClick={() => answer(true)}>Yes, all {ask.merchant}</button>
              <button className="btn secondary block mt" onClick={() => answer(false)}>Just this one</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

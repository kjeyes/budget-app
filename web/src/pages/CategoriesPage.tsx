import { useMemo, useState } from 'react';
import { subcategories, type CategoryDef, type CategoryKind } from '../../../shared/categories';
import { bucketLabel, makeBucketer } from '../../../shared/buckets';
import { merchantKey } from '../../../shared/categorize';
import { findBills } from '../../../shared/bills';
import { categoryKey, categoryLabel, classify } from '../../../shared/rules';
import { currentMonthKey, formatMoney } from '../../../shared/summary';
import type { Transaction } from '../../../shared/types';
import { api, type AppData } from '../api';
import { CategoryIcon, makeCategoryColors } from '../categoryStyle';
import { allCategories, CategorySheet, type SheetTarget } from '../components/CategorySheet';
import { TransactionList } from '../components/TransactionList';

type Tab = 'categories' | 'merchants';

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

/** Manage your categories (add, rename, Need/Want, delete) and which category each merchant goes into. */
export function CategoriesPage({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const [tab, setTab] = useState<Tab>('categories');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [openMerchant, setOpenMerchant] = useState<string | null>(null);
  const [pickingTx, setPickingTx] = useState<Transaction | null>(null);
  const [adding, setAdding] = useState(false);

  const thisMonth = currentMonthKey();
  const defs = useMemo(() => subcategories(), [data.categories]);
  const registry = data.categories ?? [];
  const bucketer = useMemo(() => makeBucketer(data.transactions, data.billOverrides), [data.transactions, data.billOverrides, data.categories]);
  const colors = useMemo(() => makeCategoryColors(data.transactions), [data.transactions]);
  const pickerCats = useMemo(() => allCategories(), [data.categories]);

  // Per category: purchases (all time) and this month's total
  const byCat = useMemo(() => {
    const map = new Map<string, { txs: Transaction[]; monthCents: number }>();
    for (const t of data.transactions) {
      const key = bucketer.bucketOf(t);
      if (!key) continue;
      const e = map.get(key) ?? { txs: [], monthCents: 0 };
      e.txs.push(t);
      if (t.date.startsWith(thisMonth)) e.monthCents += classify(t).cents;
      map.set(key, e);
    }
    return map;
  }, [data.transactions, thisMonth, bucketer]);

  const merchants = useMemo(() => {
    const autoBills = new Set(findBills(data.transactions).map((b) => merchantKey(b.merchant)));
    const finalBills = new Set(findBills(data.transactions, data.billOverrides).map((b) => merchantKey(b.merchant)));
    const map = new Map<string, MerchantRow>();
    for (const tx of data.transactions) {
      const c = classify(tx);
      if (c.kind === 'income') continue;
      const key = merchantKey(tx.merchant);
      if (!key) continue;
      let row = map.get(key);
      if (!row) {
        row = {
          key, merchant: tx.merchant, latest: tx, count: 0, spentCents: 0, isTransfer: c.kind === 'transfer', category: bucketer.bucketOf(tx) ?? c.category,
          autoBill: autoBills.has(key), override: data.billOverrides[key], isBill: finalBills.has(key),
        };
        map.set(key, row);
      }
      row.count++;
      if (c.kind === 'spending') row.spentCents += c.cents;
    }
    return [...map.values()].sort((a, b) => b.spentCents - a.spentCents || b.count - a.count);
  }, [data.transactions, data.billOverrides, bucketer]);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      await reload();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const q = search.trim().toLowerCase();
  const om = merchants.find((m) => m.key === openMerchant) ?? null;

  let sheetTarget: SheetTarget | null = null;
  if (pickingTx) {
    sheetTarget = {
      merchant: pickingTx.merchant,
      id: pickingTx.id,
      subtitle: `${formatMoney(pickingTx.amountCents)} · ${pickingTx.date}`,
      current: classify(pickingTx).category,
      sameMerchantCount: data.transactions.filter((t) => merchantKey(t.merchant) === merchantKey(pickingTx.merchant)).length,
    };
  } else if (om) {
    sheetTarget = {
      merchant: om.merchant,
      subtitle: `${om.count} purchase${om.count === 1 ? '' : 's'}${om.spentCents ? ` · ${formatMoney(om.spentCents)}` : ''}`,
      current: om.isTransfer ? 'transfers' : om.category,
      bill: om.isTransfer ? undefined : { auto: om.autoBill, override: om.override },
    };
  }

  return (
    <main className="page">
      <a href="#/spending" className="back-link">‹ Spending</a>
      <h1>Categories</h1>
      {error && <div className="banner error">{error}</div>}

      <div className="segmented" role="group" aria-label="Show" style={{ marginBottom: 12 }}>
        <button className={tab === 'categories' ? 'on' : ''} onClick={() => setTab('categories')}>Categories ({defs.length})</button>
        <button className={tab === 'merchants' ? 'on' : ''} onClick={() => setTab('merchants')}>Merchants ({merchants.length})</button>
      </div>

      {tab === 'categories' ? (
        <>
          {adding ? (
            <AddCategory
              existing={defs}
              onCancel={() => setAdding(false)}
              onAdd={(def) => {
                setAdding(false);
                act(() => api.acceptSuggestion({ key: def.key, name: def.name, kind: def.kind, merchants: [] }));
              }}
            />
          ) : (
            <button className="btn secondary block" style={{ marginBottom: 12 }} onClick={() => setAdding(true)}>
              + Add category
            </button>
          )}
          {(['need', 'want'] as const).map((kind) => {
            const general = kind === 'need' ? 'needs' : 'wants';
            const rows = [{ key: general, name: `${kind === 'need' ? 'Needs' : 'Wants'} — no category`, kind } as CategoryDef, ...defs.filter((d) => d.kind === kind)];
            return (
              <div key={kind} style={{ marginBottom: 14 }}>
                <div className="section-title" style={{ marginTop: 6 }}>
                  <h2>{kind === 'need' ? 'Needs' : 'Wants'}</h2>
                  <span className="muted">{rows.length - 1} categor{rows.length - 1 === 1 ? 'y' : 'ies'}</span>
                </div>
                <div className="tx-list">
                  {rows.map((d) => {
                    const e = byCat.get(d.key);
                    const { color, tint } = colors(d.key);
                    return (
                      <button key={d.key} className="tx" onClick={() => setOpenCat(d.key)}>
                        <span className="tx-icon" style={{ background: tint, color }}>
                          <CategoryIcon category={d.key} />
                        </span>
                        <span className="left">
                          <div className="merchant">{d.name}</div>
                          <div className="details">
                            {e ? `${e.txs.length} purchase${e.txs.length === 1 ? '' : 's'}` : 'No purchases'}
                            {e?.monthCents ? ` · ${formatMoney(e.monthCents)} this month` : ''}
                          </div>
                        </span>
                        <span className="muted">›</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {(byCat.get('uncategorized')?.txs.length ?? 0) > 0 && (
            <button className="btn block mt" onClick={() => setOpenCat('uncategorized')}>
              {byCat.get('uncategorized')!.txs.length} purchases need a category
            </button>
          )}
        </>
      ) : (
        <>
          <p className="muted" style={{ marginTop: 0 }}>Pick a category for a company and every purchase from it goes there — now and in future.</p>
          <input className="input" placeholder="Search merchants" value={search} onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: 10 }} />
          <div className="tx-list">
            {merchants
              .filter((m) => !q || m.merchant.toLowerCase().includes(q))
              .map((m) => (
                <button key={m.key} className={`tx ${m.isTransfer ? 'transfer' : ''}`} onClick={() => setOpenMerchant(m.key)}>
                  <span className="left">
                    <div className="merchant">
                      {m.merchant}
                      {m.isBill && <span className="pill">bill</span>}
                    </div>
                    <div className="details">
                      {m.count} purchase{m.count === 1 ? '' : 's'}
                      {m.spentCents > 0 ? ` · ${formatMoney(m.spentCents)}` : ''}
                    </div>
                  </span>
                  <span className="chip">{m.isTransfer ? 'Transfer' : m.category === 'bills' ? 'Bill' : m.category === 'needs' ? 'Need' : m.category === 'wants' ? 'Want' : bucketLabel(m.category)}</span>
                </button>
              ))}
          </div>
        </>
      )}

      {openCat && !pickingTx && !openMerchant && (
        <CategoryDetail
          def={defs.find((d) => d.key === openCat) ?? { key: openCat, name: openCat === 'needs' ? 'Needs — no category' : openCat === 'wants' ? 'Wants — no category' : bucketLabel(openCat), kind: openCat === 'needs' ? 'need' : 'want' }}
          defs={defs}
          txs={byCat.get(openCat)?.txs ?? []}
          colors={colors}
          onClose={() => setOpenCat(null)}
          onPickTx={setPickingTx}
          onOpenMerchant={(m) => setOpenMerchant(merchantKey(m))}
          onSave={(def) => act(() => api.saveCategories(registry.map((d) => (d.key === def.key ? { ...def, sub: true } : d))))}
          onDelete={(moveTo) => {
            setOpenCat(null);
            act(() => api.deleteCategory(openCat, moveTo, registry));
          }}
        />
      )}

      <CategorySheet
        target={sheetTarget}
        categories={pickerCats}
        onPick={(category, applyToAll) => {
          const tx = pickingTx ?? om?.latest;
          setPickingTx(null);
          setOpenMerchant(null);
          if (tx) act(() => api.setCategory(tx, category, pickingTx ? applyToAll : true));
        }}
        onBill={(isBill) => om && act(() => api.setBill(om.latest.merchant, isBill))}
        onClose={() => {
          setPickingTx(null);
          setOpenMerchant(null);
        }}
      />
    </main>
  );
}

/** If you typed a brand-new category in the picker, add it to your list. */
export async function ensureCategory(key: string, defs: CategoryDef[]): Promise<void> {
  if (key === 'transfers' || defs.some((d) => d.key === key)) return;
  await api.saveCategories([...defs, { key, name: categoryLabel(key), kind: 'want' }]);
}

function KindSwitch({ kind, onChange }: { kind: CategoryKind; onChange: (k: CategoryKind) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Need or want" style={{ marginTop: 0 }}>
      <button className={kind === 'need' ? 'on' : ''} onClick={() => onChange('need')}>Need</button>
      <button className={kind === 'want' ? 'on' : ''} onClick={() => onChange('want')}>Want</button>
    </div>
  );
}

function AddCategory({ existing, onAdd, onCancel }: { existing: CategoryDef[]; onAdd: (d: CategoryDef) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CategoryKind>('want');
  const key = categoryKey(name);
  const taken = existing.some((d) => d.key === key || d.name.toLowerCase() === name.trim().toLowerCase());
  return (
    <section className="card stack">
      <h2 style={{ margin: 0 }}>New category</h2>
      <input className="input" placeholder="Name (e.g. Coffee)" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      <KindSwitch kind={kind} onChange={setKind} />
      {taken && <div className="muted">You already have a category with that name.</div>}
      <button className="btn block" disabled={key.length < 2 || taken} onClick={() => onAdd({ key, name: name.trim(), kind })}>
        Add
      </button>
      <button className="link-btn" onClick={onCancel}>Cancel</button>
    </section>
  );
}

function CategoryDetail({
  def, defs, txs, colors, onClose, onPickTx, onOpenMerchant, onSave, onDelete,
}: {
  def: CategoryDef;
  defs: CategoryDef[];
  txs: Transaction[];
  colors: ReturnType<typeof makeCategoryColors>;
  onClose: () => void;
  onPickTx: (t: Transaction) => void;
  onOpenMerchant: (merchant: string) => void;
  onSave: (d: CategoryDef) => void;
  onDelete: (moveTo: string) => void;
}) {
  const [name, setName] = useState(def.name);
  const [kind, setKind] = useState<CategoryKind>(def.kind);
  const [deleting, setDeleting] = useState(false);
  const others = [
    { key: def.kind === 'need' ? 'needs' : 'wants', name: `${def.kind === 'need' ? 'Needs' : 'Wants'} — no category` },
    ...defs.filter((d) => d.key !== def.key),
  ];
  const [moveTo, setMoveTo] = useState(others[0].key);
  const special = def.key === 'uncategorized' || def.key === 'needs' || def.key === 'wants';
  const changed = name.trim() !== def.name || kind !== def.kind;

  // Merchants in this category, biggest first
  const merchants = [...txs.reduce((m, t) => {
    const e = m.get(merchantKey(t.merchant)) ?? { name: t.merchant, count: 0, cents: 0 };
    e.count++;
    e.cents += classify(t).cents;
    return m.set(merchantKey(t.merchant), e);
  }, new Map<string, { name: string; count: number; cents: number }>()).values()].sort((a, b) => b.cents - a.cents);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={def.name} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <span className="env-icon" style={{ background: colors(def.key).color, width: 40, height: 40 }}>
            <CategoryIcon category={def.key} />
          </span>
          <div className="grow">
            <h2>{def.name}</h2>
            <div className="muted">{txs.length} purchase{txs.length === 1 ? '' : 's'}</div>
          </div>
          <button className="link-btn" style={{ width: 'auto', padding: '4px 0' }} onClick={onClose}>Done</button>
        </div>

        {!special && (
          <section className="card stack">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Category name" />
            <KindSwitch kind={kind} onChange={setKind} />
            <div className="muted" style={{ fontSize: 13 }}>Is this category a Need or a Want?</div>
            {changed && (
              <button className="btn block" disabled={!name.trim()} onClick={() => onSave({ ...def, name: name.trim(), kind })}>
                Save changes
              </button>
            )}
          </section>
        )}

        {merchants.length > 0 && (
          <>
            <div className="section-title"><h2>Merchants</h2><span className="muted">Tap to move all</span></div>
            <div className="tx-list" style={{ marginBottom: 12 }}>
              {merchants.slice(0, 20).map((m) => (
                <button key={m.name} className="tx" onClick={() => onOpenMerchant(m.name)}>
                  <span className="left">
                    <div className="merchant">{m.name}</div>
                    <div className="details">{m.count} purchase{m.count === 1 ? '' : 's'} · {formatMoney(m.cents)}</div>
                  </span>
                  <span className="muted">›</span>
                </button>
              ))}
            </div>
          </>
        )}

        <div className="section-title"><h2>Purchases</h2><span className="muted">Tap to move one</span></div>
        <TransactionList transactions={txs} onPick={onPickTx} colors={colors} limit={25} />

        {!special && (
          <section className="card mt">
            {!deleting ? (
              <button className="danger-btn" onClick={() => setDeleting(true)}>Delete this category</button>
            ) : (
              <div className="stack">
                <div>Move its {txs.length} purchases (and future ones from the same merchants) to:</div>
                <select className="input" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                  {others.map((o) => (
                    <option key={o.key} value={o.key}>{o.name}</option>
                  ))}
                </select>
                <button className="btn block" style={{ background: 'var(--up)' }} disabled={!moveTo} onClick={() => onDelete(moveTo)}>
                  Delete “{def.name}” and move purchases
                </button>
                <button className="link-btn" onClick={() => setDeleting(false)}>Cancel</button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState, type ChangeEvent } from 'react';
import { isCountedAccount } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import { api, type AppData, type BankInfo } from '../api';
import { widgetScript } from '../widgetScript';

type Status = { kind: 'ok' | 'error'; text: string } | null;

export function SettingsPage({
  data,
  reload,
  onLoggedOut,
}: {
  data: AppData;
  reload: () => Promise<void>;
  onLoggedOut: () => void;
}) {
  const [bank, setBank] = useState<BankInfo | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [script, setScript] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [headsUp, setHeadsUp] = useState(data.showHeadsUp);

  async function loadBank() {
    try {
      setBank(await api.bank());
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  }
  useEffect(() => {
    loadBank();
  }, []);

  async function run(name: string, action: () => Promise<string>) {
    setBusy(name);
    setStatus(null);
    try {
      const text = await action();
      setStatus({ kind: 'ok', text });
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
      await loadBank();
      await reload();
    }
  }

  const added = (n: number) => `Added ${n} new transaction${n === 1 ? '' : 's'}.`;

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await run('import', async () => {
      const r = await api.importCsv(await file.text());
      const lines = [added(r.added)];
      if (r.alreadyImported) lines.push(`Skipped ${r.alreadyImported} already imported.`);
      if (r.coveredBySync) lines.push(`Skipped ${r.coveredBySync} from ${r.syncStart} on — bank sync covers those.`);
      if (r.badRows.length) lines.push(`Couldn't read row(s): ${r.badRows.slice(0, 10).join(', ')}`);
      return lines.join(' ');
    });
  }

  async function makeWidgetKey() {
    if (bank?.widgetSetUp && !confirm('Make a new widget key? Your current widget will stop updating until you paste the new script.')) return;
    setBusy('widget');
    try {
      const { token } = await api.newWidgetToken();
      setScript(widgetScript(window.location.origin, token));
      setCopied(false);
      await loadBank();
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="page">
      <h1>Bank &amp; Settings</h1>
      {status && <div className={`banner ${status.kind === 'error' ? 'error' : ''}`}>{status.text}</div>}

      {/* ---------- Bank sync ---------- */}
      {!bank ? (
        <div className="card muted">Loading…</div>
      ) : !bank.connected ? (
        <section className="card stack">
          <h2>Connect your bank (SimpleFIN)</h2>
          <p className="muted" style={{ margin: 0 }}>
            1. On the SimpleFIN Bridge website, create a new setup token and copy it.
            <br />
            2. Paste it here and tap Connect.
          </p>
          <p className="muted" style={{ margin: 0 }}>
            A setup token works only once. The server swaps it for a private access key and stores that encrypted. Your
            transactions then sync automatically 4 times a day.
          </p>
          <textarea
            className="input"
            placeholder="Paste setup token here"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <button
            className="btn block"
            disabled={!token.trim() || busy !== null}
            onClick={() => {
              const t = token.trim();
              setToken('');
              run('connect', async () => `Connected. ${added((await api.connectBank(t)).added)}`);
            }}
          >
            {busy === 'connect' ? 'Connecting…' : 'Connect'}
          </button>
        </section>
      ) : (
        <>
          <section className="card">
            <h2>Bank sync is on</h2>
            <div className="muted">
              Last synced: {bank.lastSyncAt ? new Date(bank.lastSyncAt).toLocaleString() : 'never'}. Syncs automatically 4 times a day.
            </div>
            {bank.syncStart && (
              <div className="muted mt">Bank sync adds transactions from {bank.syncStart} on. Older ones come from your CSV.</div>
            )}
            <button
              className="btn block mt"
              disabled={busy !== null}
              onClick={() => run('sync', async () => `Synced. ${added((await api.syncBank()).added)}`)}
            >
              {busy === 'sync' ? 'Syncing…' : 'Sync now'}
            </button>
          </section>

          {bank.warnings.length > 0 && (
            <section className="card notice">
              <h2>⚠️ SimpleFIN says</h2>
              {bank.warnings.map((w) => (
                <div key={w}>{w}</div>
              ))}
              <p className="muted">This usually means you need to log in to that bank again on the SimpleFIN website.</p>
            </section>
          )}

          <section className="card">
            <h2>Accounts</h2>
            <p className="muted" style={{ marginTop: -4 }}>
              Only checking and credit card accounts count toward spending. Moving money to or from savings isn’t spending.
            </p>
            {bank.accounts.map((a) => (
              <div key={a.id} className="row">
                <div className="grow">
                  <div>{a.name}</div>
                  <div className="muted">
                    {a.org ? `${a.org} · ` : ''}
                    {isCountedAccount(a.name) ? 'Counted in spending' : 'Not counted (savings or investment)'}
                  </div>
                </div>
                <span className="num">{formatMoney(a.balanceCents)}</span>
              </div>
            ))}
          </section>
        </>
      )}

      {/* ---------- Home ---------- */}
      <section className="card">
        <h2>Home</h2>
        <label className="toggle-row" style={{ marginBottom: 0, padding: 0, background: 'none' }}>
          <span>
            <strong>Heads up</strong>
            <div className="muted" style={{ fontSize: 13 }}>
              Short notes on Home, like “Dining is above your usual” or “Progressive comes out around the 13th.”
            </div>
          </span>
          <input
            type="checkbox"
            checked={headsUp}
            onChange={(e) => {
              const on = e.target.checked;
              setHeadsUp(on); // flip right away, save in the background
              run('prefs', async () => {
                await api.setPrefs({ showHeadsUp: on });
                return on ? 'Heads up is on.' : 'Heads up is off.';
              });
            }}
          />
        </label>
      </section>

      {/* ---------- Widget ---------- */}
      <section className="card stack">
        <h2>Home Screen widget</h2>
        {!script ? (
          <>
            <p className="muted" style={{ margin: 0 }}>
              Shows this month’s spending vs. your budget on your iPhone Home Screen, using the Scriptable app.
              {bank?.widgetSetUp ? ' Your widget is set up. Make a new key only if you need the script again.' : ''}
            </p>
            <button className="btn block" disabled={busy !== null} onClick={makeWidgetKey}>
              {busy === 'widget' ? 'Making key…' : bank?.widgetSetUp ? 'Make a new widget key' : 'Set up widget'}
            </button>
          </>
        ) : (
          <>
            <ol className="muted" style={{ margin: 0, paddingLeft: 20 }}>
              <li>Tap “Copy script” below.</li>
              <li>Open Scriptable, tap +, paste, and name it “Budget”. Tap ▶︎ to preview.</li>
              <li>On your Home Screen, add a Scriptable widget (small or medium). Long-press it → Edit Widget → Script: Budget.</li>
            </ol>
            <button
              className="btn block"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(script);
                  setCopied(true);
                } catch {
                  setStatus({ kind: 'error', text: 'Couldn’t copy automatically. Select the text below and copy it.' });
                }
              }}
            >
              {copied ? 'Copied ✓' : 'Copy script'}
            </button>
            <pre className="code">{script}</pre>
            <p className="muted" style={{ margin: 0 }}>
              This script contains a key that can only read your monthly summary. It’s shown once; if you lose it, make a new one.
            </p>
          </>
        )}
      </section>

      {/* ---------- Data ---------- */}
      <section className="card stack">
        <h2>Import a CSV</h2>
        <p className="muted" style={{ margin: 0 }}>
          For history before bank sync. The first row must be: date,merchant,amount,category (account is optional). Importing the
          same file twice won’t create duplicates.
        </p>
        <label className="btn secondary block" style={{ cursor: 'pointer' }}>
          {busy === 'import' ? 'Importing…' : 'Choose CSV file'}
          <input type="file" accept=".csv,text/csv" onChange={importFile} hidden disabled={busy !== null} />
        </label>
        <div className="muted">{data.transactions.length} transactions stored.</div>
      </section>

      <section className="card">
        <h2>Account</h2>
        <button
          className="link-btn"
          onClick={async () => {
            await api.logout().catch(() => {});
            onLoggedOut();
          }}
        >
          Log out on this device
        </button>
        {bank?.connected && (
          <button
            className="danger-btn"
            onClick={() => {
              if (confirm('Disconnect bank sync? Transactions already downloaded stay. To fully remove access, also delete this connection on the SimpleFIN website.'))
                run('disconnect', async () => {
                  await api.disconnectBank();
                  return 'Bank sync disconnected.';
                });
            }}
          >
            Disconnect bank sync
          </button>
        )}
        <button
          className="danger-btn"
          onClick={() => {
            if (confirm('Delete all transactions? Your budget, category choices and bank connection stay. This can’t be undone.'))
              run('delete', async () => {
                await api.deleteAllTransactions();
                return 'All transactions deleted.';
              });
          }}
        >
          Delete all transactions
        </button>
      </section>
    </main>
  );
}

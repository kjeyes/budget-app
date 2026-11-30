import { useState, type FormEvent } from 'react';
import { api } from '../api';

/** First visit: create your password with the one-time setup code. Later visits: log in. */
export function LoginPage({ mode, onDone }: { mode: 'login' | 'setup'; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === 'setup' && password !== confirm) {
      setError('The two passwords don’t match.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'setup') await api.setup(code.trim(), password);
      else await api.login(password);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <h1>Budget</h1>
      <form className="card stack" onSubmit={submit}>
        {mode === 'setup' ? (
          <>
            <h2>Create your password</h2>
            <p className="muted" style={{ margin: 0 }}>
              Enter the one-time setup code you were given, then choose a password (at least 10 characters). You’ll use it to log in
              on each device.
            </p>
            <input className="input" placeholder="Setup code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" required />
            <input className="input" type="password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={10} required />
            <input className="input" type="password" placeholder="Type it again" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" minLength={10} required />
          </>
        ) : (
          <>
            <h2>Log in</h2>
            <input
              className="input"
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              autoFocus
              required
            />
          </>
        )}
        {error && <div className="banner error">{error}</div>}
        <button className="btn block" type="submit" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'setup' ? 'Create password' : 'Log in'}
        </button>
      </form>
    </main>
  );
}

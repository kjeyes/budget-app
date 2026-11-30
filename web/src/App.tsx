import { useCallback, useEffect, useState } from 'react';
import { configureCategories } from '../../shared/categories';
import { api, NotLoggedIn, type AppData } from './api';
import { TabBar, type Tab } from './components/TabBar';
import { BillsPage } from './pages/BillsPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { HomePage } from './pages/HomePage';
import { SpendingPage } from './pages/SpendingPage';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';

type Page = Tab | 'categories';
const PAGES: Page[] = ['month', 'spending', 'bills', 'settings', 'categories'];

function tabFromHash(): Page {
  const raw = window.location.hash.replace('#/', '');
  const t = (raw === 'trends' || raw === 'budget' ? 'spending' : raw) as Page; // old links still work
  return PAGES.includes(t) ? t : 'month';
}

export function App() {
  const [auth, setAuth] = useState<'checking' | 'login' | 'setup' | 'in'>('checking');
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Page>(tabFromHash());

  useEffect(() => {
    const onHash = () => {
      setTab(tabFromHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  /** Loads (or reloads) all your data. Call after any change. */
  const reload = useCallback(async () => {
    try {
      const d = await api.data();
      configureCategories(d.categories); // your category names and Need/Want, used everywhere
      setData(d);
      setError(null);
    } catch (e) {
      if (e instanceof NotLoggedIn) setAuth('login');
      else setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    api
      .session()
      .then((s) => {
        if (s.loggedIn) {
          setAuth('in');
          reload();
        } else setAuth(s.needsSetup ? 'setup' : 'login');
      })
      .catch(() => setError("Can't reach the server. Check your internet connection."));
  }, [reload]);

  if (auth === 'checking') {
    return <div className="login center muted">{error ?? 'Loading…'}</div>;
  }
  if (auth !== 'in') {
    return (
      <LoginPage
        mode={auth}
        onDone={() => {
          setAuth('in');
          reload();
        }}
      />
    );
  }

  return (
    <>
      {error && (
        <div className="page" style={{ paddingBottom: 0 }}>
          <div className="banner error">{error}</div>
        </div>
      )}
      {!data ? (
        <div className="login center muted">Loading…</div>
      ) : tab === 'month' ? (
        <HomePage data={data} reload={reload} />
      ) : tab === 'spending' ? (
        <SpendingPage data={data} reload={reload} />
      ) : tab === 'bills' ? (
        <BillsPage data={data} reload={reload} />
      ) : tab === 'categories' ? (
        <CategoriesPage data={data} reload={reload} />
      ) : (
        <SettingsPage data={data} reload={reload} onLoggedOut={() => setAuth('login')} />
      )}
      <TabBar active={tab === 'categories' ? 'spending' : tab} />
    </>
  );
}

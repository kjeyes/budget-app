import type { ReactElement } from 'react';

export type Tab = 'month' | 'spending' | 'bills' | 'settings';

const ICONS: Record<Tab, ReactElement> = {
  month: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M14.8 9.2c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2.1 0 3 5.8 1.5 5.8 4.3 0 1.3-1.3 2.1-3 2.1-1.3 0-2.5-.6-3-1.5M12 6v1.8M12 16.3V18" strokeLinecap="round" />
    </svg>
  ),
  spending: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 20h16" strokeLinecap="round" />
      <rect x="5.5" y="11" width="3" height="6.5" rx="1" />
      <rect x="10.5" y="6" width="3" height="11.5" rx="1" />
      <rect x="15.5" y="9" width="3" height="8.5" rx="1" />
    </svg>
  ),
  bills: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z" />
      <path d="M9 8h6M9 11.5h6M9 15h4" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M3.5 9.5 12 4l8.5 5.5M5.5 10v7M9.8 10v7M14.2 10v7M18.5 10v7M3.5 19.5h17" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};

const LABELS: Record<Tab, string> = { month: 'Home', spending: 'Spending', bills: 'Bills', settings: 'Settings' };

export function TabBar({ active }: { active: Tab }) {
  return (
    <nav className="tabbar" aria-label="Main">
      <div className="inner">
        {(Object.keys(LABELS) as Tab[]).map((t) => (
          <a key={t} href={`#/${t}`} className={t === active ? 'active' : ''} aria-current={t === active ? 'page' : undefined}>
            {ICONS[t]}
            {LABELS[t]}
          </a>
        ))}
      </div>
    </nav>
  );
}

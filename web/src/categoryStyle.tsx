import type { ReactElement } from 'react';
import { classify } from '../../shared/rules';
import type { Transaction } from '../../shared/types';

/*
 * Each category keeps the same color everywhere (donut, cards, list icons).
 * Your 6 biggest categories (by all-time spending) get the 6 chart colors; the rest share a soft gray.
 */
const SLOTS = 6;

export type CategoryColors = (category: string) => { color: string; tint: string };

export function makeCategoryColors(transactions: Transaction[]): CategoryColors {
  const totals = new Map<string, number>();
  for (const t of transactions) {
    const c = classify(t);
    if (c.kind === 'spending' && c.cents > 0) totals.set(c.category, (totals.get(c.category) ?? 0) + c.cents);
  }
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  return (category: string) => {
    const i = ranked.indexOf(category);
    if (i >= 0 && i < SLOTS) return { color: `var(--c${i + 1})`, tint: `var(--t${i + 1})` };
    return { color: 'var(--c-other)', tint: 'var(--t-other)' };
  };
}

/* Simple line icons (24×24). */
const P = (d: string) => <path d={d} />;
const ICONS: Record<string, ReactElement> = {
  dining_drinks: <>{P('M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V9z')}{P('M16 10h1.5a2.5 2.5 0 0 1 0 5H16')}{P('M8 3.5v2.5M11 3.5v2.5')}</>,
  groceries: <>{P('M4 8h16l-1.6 10.2a2 2 0 0 1-2 1.8H7.6a2 2 0 0 1-2-1.8L4 8z')}{P('M9 8l3-4 3 4')}</>,
  shopping: <>{P('M5 8h14l-1 12H6L5 8z')}{P('M9 8V6.5a3 3 0 0 1 6 0V8')}</>,
  health_wellness: <>{P('M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z')}</>,
  services: <>{P('M20 12a8 8 0 1 1-2.3-5.6')}{P('M20 4v4.5h-4.5')}</>,
  financial: <>{P('M3.5 7.5h17v10h-17z')}{P('M3.5 11h17')}{P('M7 14.5h3')}</>,
  transportation: <>{P('M5 16V11l2-5h10l2 5v5')}{P('M4 16h16v2.5H4z')}{P('M7.5 13h.01M16.5 13h.01')}</>,
  travel: <>{P('M3 13l18-7-5 14-3-6-10-1z')}</>,
  entertainment: <>{P('M12 4l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4l-4.8 2.5.9-5.4L4.2 9.7l5.4-.8L12 4z')}</>,
  education: <>{P('M4 6.5C6 5.5 9 5.5 12 7c3-1.5 6-1.5 8-.5v12c-2-1-5-1-8 .5-3-1.5-6-1.5-8-.5v-12z')}{P('M12 7v12')}</>,
  housing: <>{P('M4 11l8-6.5 8 6.5')}{P('M6 10v9.5h12V10')}{P('M10 19.5v-5h4v5')}</>,
  gifts_donations: <>{P('M4 9h16v4H4z')}{P('M5.5 13h13v7h-13z')}{P('M12 9v11')}{P('M12 9c-1.5-3-5-3-5-1s5 1 5 1zm0 0c1.5-3 5-3 5-1s-5 1-5 1z')}</>,
  sent_to_people: <>{P('M4 12l16-7-6 15-2.5-6.5L4 12z')}</>,
  income: <>{P('M12 19V6')}{P('M6.5 11.5L12 6l5.5 5.5')}</>,
  transfers: <>{P('M5 9h13l-3-3')}{P('M19 15H6l3 3')}</>,
};
const FALLBACK = <>{P('M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0')}{P('M9 12h.01M12 12h.01M15 12h.01')}</>;

export function CategoryIcon({ category }: { category: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[category] ?? FALLBACK}
    </svg>
  );
}

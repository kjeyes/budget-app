import { useMemo, useState } from 'react';
import { payPeriods, type Period } from '../../shared/payperiod';
import { currentMonthKey } from '../../shared/summary';
import type { Transaction } from '../../shared/types';

export type View = 'period' | 'month';

/** Today as YYYY-MM-DD in this device's time zone. */
export function todayKey(): string {
  const d = new Date();
  return `${currentMonthKey(d)}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Pay period (paycheck to paycheck) or calendar month — the choice is remembered on this device. */
export function useRange(transactions: Transaction[]) {
  const today = todayKey();
  const periods = useMemo(() => payPeriods(transactions, today), [transactions, today]);
  const [view, setViewState] = useState<View>(() => {
    try {
      return localStorage.getItem('budget.view') === 'month' ? 'month' : 'period';
    } catch {
      return 'period';
    }
  });
  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem('budget.view', v);
    } catch {
      // private browsing: just don't remember
    }
  };
  const [month, setMonth] = useState(currentMonthKey());
  const [periodIdx, setPeriodIdx] = useState<number | null>(null);
  const idx = periodIdx ?? periods.length - 1;
  const period: Period | null = view === 'period' && periods.length > 0 ? periods[idx] : null;
  const [y, m] = month.split('-').map(Number);
  const range = period ?? { start: `${month}-01`, end: `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` };
  return {
    today,
    periods,
    view,
    setView,
    month,
    setMonth,
    idx,
    setPeriodIdx,
    period,
    range,
    word: period ? 'paycheck' : 'month',
    isNow: today >= range.start && today <= range.end,
  };
}

export type Range = ReturnType<typeof useRange>;

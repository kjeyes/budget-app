import { periodLabel } from '../../../shared/payperiod';
import type { Range } from '../useRange';
import { MonthSwitcher } from './MonthSwitcher';

/** Pay period | Month switch, plus ‹ › to step back and forward. */
export function RangePicker({ r }: { r: Range }) {
  return (
    <>
      {r.periods.length > 0 && (
        <div className="segmented" role="group" aria-label="View" style={{ marginTop: 0 }}>
          <button className={r.view === 'period' ? 'on' : ''} onClick={() => r.setView('period')}>Pay period</button>
          <button className={r.view === 'month' ? 'on' : ''} onClick={() => r.setView('month')}>Month</button>
        </div>
      )}
      <div style={{ margin: '10px 0 4px' }}>
        {r.period ? (
          <div className="month-switcher" style={{ margin: 0 }}>
            <button onClick={() => r.setPeriodIdx(Math.max(0, r.idx - 1))} disabled={r.idx === 0} aria-label="Previous pay period">‹</button>
            <span>{periodLabel(r.period)}</span>
            <button onClick={() => r.setPeriodIdx(Math.min(r.periods.length - 1, r.idx + 1))} disabled={r.idx === r.periods.length - 1} aria-label="Next pay period">›</button>
          </div>
        ) : (
          <MonthSwitcher month={r.month} onChange={r.setMonth} />
        )}
      </div>
    </>
  );
}

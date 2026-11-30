import { categoryLabel } from '../../../shared/rules';
import { formatMoney } from '../../../shared/summary';
import type { OnTrack } from '../../../shared/ontrack';

const shortDate = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/** The "Stay on track" message at the top of This Month. */
export function OnTrackCard({ t }: { t: OnTrack }) {
  const over = t.overspent.length > 0;
  return (
    <section className={`card ${over ? 'notice' : ''}`}>
      <h2>{over ? '⚠️ Stay on track' : '✓ On track'}</h2>
      {over && (
        <p style={{ marginTop: -4 }}>
          You’re over in{' '}
          {t.overspent
            .slice(0, 3)
            .map((o) => `${categoryLabel(o.category)} (${formatMoney(o.overCents)})`)
            .join(', ')}
          {t.overspent.length > 3 ? ` and ${t.overspent.length - 3} more` : ''}.{' '}
          {t.shortfallCents === 0
            ? 'Your other wants have been lowered to cover it, so your needs and goals stay safe.'
            : 'Your wants can’t cover all of it.'}
        </p>
      )}
      <div className="label">You can still spend on wants</div>
      <div className="big">{formatMoney(t.wantsCanSpendCents)}</div>
      <div className="muted">
        about <strong className="num">{formatMoney(t.perDayCents)}</strong> a day for the {t.daysLeft} day{t.daysLeft === 1 ? '' : 's'} left
        {t.nextPayday && t.untilPaydayCents !== null && (
          <>
            {' '}
            · <strong className="num">{formatMoney(t.untilPaydayCents)}</strong> until your next paycheck (around {shortDate(t.nextPayday)})
          </>
        )}
      </div>
      <div className="muted mt">
        {formatMoney(t.needsLeftCents)} is still set aside for needs and bills.
        {t.shortfallCents > 0 ? (
          <strong className="up">
            {' '}
            {t.savingsGoalCents + t.debtGoalCents > 0 &&
              `To cover the extra ${formatMoney(t.shortfallCents)}, this month’s ${[
                t.savingsGoalCents > 0 ? `savings drops to ${formatMoney(t.savingsAfterCents)}` : '',
                t.debtGoalCents > 0 ? `debt payment drops to ${formatMoney(t.debtAfterCents)}` : '',
              ]
                .filter(Boolean)
                .join(' and ')}.`}
            {t.beyondGoalsCents > 0 &&
              ` ${formatMoney(t.beyondGoalsCents)} is more than ${t.savingsGoalCents + t.debtGoalCents > 0 ? 'even your goals' : 'your budget'} can cover — it comes out of your bank balance or goes on a card.`}
          </strong>
        ) : (
          (t.savingsAfterCents > 0 || t.debtAfterCents > 0) && (
            <>
              {' '}
              Your goals are safe: {formatMoney(t.savingsAfterCents)} to savings
              {t.debtAfterCents > 0 ? ` and ${formatMoney(t.debtAfterCents)} to debt` : ''}.
            </>
          )
        )}
      </div>
    </section>
  );
}

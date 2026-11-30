import { useMemo } from 'react';
import { billsThisMonth } from '../../shared/billcheck';
import { makeBucketer } from '../../shared/buckets';
import { merchantKey } from '../../shared/categorize';
import { computeInsight, lastPeriodRecap, type Nudge } from '../../shared/insights';
import { detectPaymentPlans, planPaymentsBetween } from '../../shared/paymentplans';
import { addDays, daysBetween } from '../../shared/payperiod';
import { classify } from '../../shared/rules';
import { formatMoney } from '../../shared/summary';
import type { AppData } from './api';
import type { Range } from './useRange';

const noCents = (c: number) => formatMoney(c).replace(/\.\d\d$/, '');
const short = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** Everything the app works out from your purchases for the chosen pay period or month. */
export function useMoney(data: AppData, r: Range) {
  const { today, range, period, periods, isNow } = r;
  const nextPayday = periods.length ? addDays(periods[periods.length - 1].end, 1) : null;

  const bucketer = useMemo(() => makeBucketer(data.transactions, data.billOverrides), [data.transactions, data.billOverrides, data.categories]);
  const plans = useMemo(
    () => detectPaymentPlans(data.transactions, today, nextPayday, data.planOverrides),
    [data.transactions, today, nextPayday, data.planOverrides]
  );
  const insight = useMemo(
    () =>
      computeInsight({
        transactions: data.transactions,
        start: range.start,
        end: range.end,
        today,
        billOverrides: data.billOverrides,
        payPeriod: !!period,
        keyOf: bucketer.bucketOf,
        planPayments: planPaymentsBetween(plans, today, range.end),
      }),
    [data.transactions, data.billOverrides, range.start, range.end, today, period, bucketer, plans]
  );
  const bills = useMemo(() => billsThisMonth(data.transactions, data.billOverrides, today, nextPayday), [data.transactions, data.billOverrides, today, nextPayday]);

  const rangeTxs = useMemo(() => data.transactions.filter((t) => t.date >= range.start && t.date <= range.end), [data.transactions, range.start, range.end]);
  const made = isNow ? insight.inCents : rangeTxs.reduce((s, t) => (classify(t).kind === 'income' ? s + classify(t).cents : s), 0);
  const spent = isNow ? insight.spentCents : rangeTxs.reduce((s, t) => (classify(t).kind === 'spending' ? s + classify(t).cents : s), 0);

  // Heads-ups: the app's notes, plus bills that haven't shown up — minus any you hid
  const nudges: Nudge[] = [];
  if (isNow) {
    for (const b of bills.filter((x) => x.status === 'late')) {
      nudges.push({
        id: `late:${merchantKey(b.merchant)}:${today.slice(0, 7)}`,
        tone: 'alert',
        text: `${b.merchant} usually comes out around ${short(b.dueOn)} and hasn’t yet.`,
        actions: [{ action: 'not-bill', label: 'Not a bill anymore', target: b.merchant }],
      });
    }
    nudges.push(...insight.nudges);
    const recap = period ? lastPeriodRecap(data.transactions, periods) : null;
    if (recap && daysBetween(range.start, today) <= 3) {
      nudges.push({
        id: `recap:${range.start}`,
        tone: recap.cents >= 0 ? 'good' : 'info',
        text: recap.cents >= 0 ? `Last paycheck (${recap.label}) you ended ${noCents(recap.cents)} ahead.` : `Last paycheck (${recap.label}) went ${noCents(-recap.cents)} past what came in.`,
      });
    }
  }
  const visibleNudges = nudges.filter((n) => !(data.hiddenNudges[n.id] && data.hiddenNudges[n.id] >= today));

  return { bucketer, plans, insight, bills, rangeTxs, made, spent, nudges: visibleNudges, nextPayday };
}

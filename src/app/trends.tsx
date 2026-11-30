import { useCallback, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { MonthSwitcher } from '../components/MonthSwitcher';
import { SavingsChart } from '../components/SavingsChart';
import { getAllTransactions } from '../lib/db';
import { categoryLabel } from '../lib/rules';
import { currentMonthKey, formatMoney, monthLabel, shiftMonth } from '../lib/summary';
import { averageSpending, compareCategories, monthlyTotals } from '../lib/trends';
import type { Transaction } from '../lib/types';
import { colors, common } from '../theme';

const CHART_MONTHS = 6;

export default function TrendsScreen() {
  const db = useSQLiteContext();
  const thisMonth = currentMonthKey();
  const [month, setMonth] = useState(thisMonth);
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  // Reload whenever this tab is shown, so a new import shows up here too.
  useFocusEffect(
    useCallback(() => {
      getAllTransactions(db)
        .then(setTransactions)
        .catch((e) => Alert.alert('Could not load data', String(e)));
    }, [db])
  );

  const totals = useMemo(
    () => monthlyTotals(transactions, month > thisMonth ? month : thisMonth),
    [transactions, month, thisMonth]
  );
  const average = useMemo(() => averageSpending(totals, thisMonth), [totals, thisMonth]);

  const selected = totals.find((t) => t.month === month);
  const previous = totals.find((t) => t.month === shiftMonth(month, -1));
  const chartMonths = totals.filter((t) => t.month <= month).slice(-CHART_MONTHS);
  const changes = compareCategories(selected, previous);
  const inProgress = month === thisMonth;
  const prevName = monthLabel(shiftMonth(month, -1)).split(' ')[0];

  return (
    <SafeAreaView style={common.screen} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={common.content}>
        <Text style={common.title}>Trends</Text>
        <MonthSwitcher month={month} onChange={setMonth} />

        {transactions.length === 0 ? (
          <View style={common.card}>
            <Text style={common.muted}>Import a CSV on the “This Month” tab to see trends.</Text>
          </View>
        ) : !selected ? (
          <View style={common.card}>
            <Text style={common.muted}>No data for {monthLabel(month)}.</Text>
          </View>
        ) : (
          <>
            {/* Average monthly spending */}
            <View style={common.card}>
              <Text style={common.label}>Average monthly spending</Text>
              <Text style={common.bigNumber}>{average ? formatMoney(average.cents) : '—'}</Text>
              {average && (
                <Text style={common.muted}>
                  Based on {describeMonths(average.months)}
                  {inProgress ? '. This month isn’t over, so it’s left out.' : '.'}
                </Text>
              )}
              {average && (
                <AboveBelow
                  label={`${monthLabel(month).split(' ')[0]}${inProgress ? ' so far' : ''}: ${formatMoney(selected.spentCents)}`}
                  diffCents={selected.spentCents - average.cents}
                  versus="average"
                />
              )}
            </View>

            {/* Savings over time */}
            <View style={common.card}>
              <Text style={common.sectionTitle}>Saved each month</Text>
              <Text style={[common.muted, styles.chartIntro]}>Income minus spending. Tap a bar to pick a month.</Text>
              <SavingsChart months={chartMonths} selected={month} onSelect={setMonth} />
              <View style={styles.divider} />
              <Text style={styles.detail}>
                {monthLabel(month)}: {formatMoney(selected.incomeCents)} came in, {formatMoney(selected.spentCents)} spent.
              </Text>
              <Text style={styles.detail}>
                {selected.savedCents >= 0
                  ? `You saved ${formatMoney(selected.savedCents)}.`
                  : `You spent ${formatMoney(-selected.savedCents)} more than came in.`}
              </Text>
              {previous && <SavingsTrend diffCents={selected.savedCents - previous.savedCents} prevName={prevName} />}
            </View>

            {/* Categories vs. last month */}
            <View style={common.card}>
              <Text style={common.sectionTitle}>
                {monthLabel(month).split(' ')[0]} vs. {prevName}
              </Text>
              {!previous && <Text style={common.muted}>No data for {prevName} to compare with.</Text>}
              {changes.map((c) => (
                <View key={c.category} style={styles.changeRow}>
                  <View style={styles.changeLeft}>
                    <Text style={styles.catName}>{categoryLabel(c.category)}</Text>
                    {previous && <Text style={styles.was}>was {formatMoney(c.lastCents)}</Text>}
                  </View>
                  <View style={styles.changeRight}>
                    <Text style={common.money}>{formatMoney(c.thisCents)}</Text>
                    {previous && <Change diffCents={c.diffCents} />}
                  </View>
                </View>
              ))}
              {inProgress && previous && (
                <Text style={[common.muted, styles.note]}>
                  {monthLabel(month).split(' ')[0]} isn’t over yet, so these numbers can still go up.
                </Text>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** ▲ $625.93 (red, spent more) / ▼ $277.26 (green, spent less) */
function Change({ diffCents }: { diffCents: number }) {
  if (diffCents === 0) return <Text style={styles.same}>no change</Text>;
  const up = diffCents > 0;
  return (
    <Text
      style={[styles.change, { color: up ? colors.up : colors.down }]}
      accessibilityLabel={`${up ? 'up' : 'down'} ${formatMoney(Math.abs(diffCents))}`}
    >
      {up ? '▲' : '▼'} {formatMoney(Math.abs(diffCents))}
    </Text>
  );
}

function AboveBelow({ label, diffCents, versus }: { label: string; diffCents: number; versus: string }) {
  const up = diffCents > 0;
  return (
    <Text style={[styles.detail, styles.aboveBelow]}>
      {label} ·{' '}
      <Text style={{ color: up ? colors.up : colors.down }}>
        {up ? '▲' : '▼'} {formatMoney(Math.abs(diffCents))} {up ? 'above' : 'below'} {versus}
      </Text>
    </Text>
  );
}

function SavingsTrend({ diffCents, prevName }: { diffCents: number; prevName: string }) {
  if (diffCents === 0) return <Text style={styles.detail}>Same as {prevName}.</Text>;
  const better = diffCents > 0;
  return (
    <Text style={[styles.detail, { color: better ? colors.down : colors.up }]}>
      {better ? '▲' : '▼'} Savings went {better ? 'up' : 'down'} {formatMoney(Math.abs(diffCents))} compared with {prevName}.
    </Text>
  );
}

/** ['2026-09','2026-10'] -> 'September–October 2026 (2 months)' */
function describeMonths(months: string[]): string {
  const first = monthLabel(months[0]);
  const last = monthLabel(months[months.length - 1]);
  const n = months.length;
  if (n === 1) return first;
  const sameYear = months[0].slice(0, 4) === months[n - 1].slice(0, 4);
  const start = sameYear ? first.split(' ')[0] : first;
  return `${start}–${last} (${n} months)`;
}

const styles = StyleSheet.create({
  chartIntro: { marginTop: -4, marginBottom: 14 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.track, marginVertical: 12 },
  detail: { fontSize: 15, color: colors.text, lineHeight: 22 },
  aboveBelow: { marginTop: 8 },
  changeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.track,
  },
  changeLeft: { flex: 1, marginRight: 12 },
  changeRight: { alignItems: 'flex-end' },
  catName: { fontSize: 15, color: colors.text },
  was: { fontSize: 13, color: colors.muted, marginTop: 2, fontVariant: ['tabular-nums'] },
  change: { fontSize: 13, marginTop: 2, fontVariant: ['tabular-nums'] },
  same: { fontSize: 13, marginTop: 2, color: colors.muted },
  note: { marginTop: 10 },
});

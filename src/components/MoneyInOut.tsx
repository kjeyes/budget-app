import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatMoney, monthLabel } from '../lib/summary';
import type { MonthTotals } from '../lib/trends';
import { colors } from '../theme';

type Props = {
  months: MonthTotals[];
  selected: string;
  /** The month that isn't over yet. */
  inProgress: string;
  onSelect: (month: string) => void;
};

/**
 * For each month: a blue "In" bar and an orange "Out" bar on the same scale,
 * plus what was left over (or how much short). Tap a month to select it.
 */
export function MoneyInOut({ months, selected, inProgress, onSelect }: Props) {
  const max = Math.max(1, ...months.flatMap((m) => [m.incomeCents, m.spentCents]));

  return (
    <View>
      {[...months].reverse().map((m) => {
        const leftOver = m.incomeCents - m.spentCents;
        const isSelected = m.month === selected;
        const name = monthLabel(m.month).split(' ')[0];
        return (
          <Pressable
            key={m.month}
            onPress={() => onSelect(m.month)}
            style={[styles.month, isSelected && styles.monthSelected]}
            accessibilityRole="button"
            accessibilityLabel={`${name}: in ${formatMoney(m.incomeCents)}, out ${formatMoney(m.spentCents)}, ${
              leftOver >= 0 ? `${formatMoney(leftOver)} left over` : `${formatMoney(-leftOver)} short`
            }`}
          >
            <View style={styles.header}>
              <Text style={[styles.monthName, isSelected && styles.bold]}>
                {name}
                {m.month === inProgress ? ' (so far)' : ''}
              </Text>
              <Text style={[styles.result, { color: leftOver >= 0 ? colors.down : colors.up }]}>
                {leftOver >= 0 ? `${formatMoney(leftOver)} left over` : `${formatMoney(-leftOver)} short`}
              </Text>
            </View>
            <Bar label="In" cents={m.incomeCents} max={max} color={colors.moneyIn} />
            <Bar label="Out" cents={m.spentCents} max={max} color={colors.moneyOut} />
          </Pressable>
        );
      })}
    </View>
  );
}

function Bar({ label, cents, max, color }: { label: string; cents: number; max: number; color: string }) {
  const pct = Math.max(0, Math.min(100, (cents / max) * 100));
  return (
    <View style={styles.barRow}>
      <Text style={styles.barLabel}>{label}</Text>
      <View style={styles.barArea}>
        <View style={[styles.bar, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.barValue}>{formatMoney(cents)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  month: { paddingVertical: 10, paddingHorizontal: 10, marginHorizontal: -10, borderRadius: 10 },
  monthSelected: { backgroundColor: colors.selectedRow },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 },
  monthName: { fontSize: 15, color: colors.text },
  bold: { fontWeight: '600' },
  result: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  barRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  barLabel: { width: 34, fontSize: 13, color: colors.muted },
  barArea: { flex: 1, height: 12, justifyContent: 'center' },
  bar: { height: 12, borderTopRightRadius: 4, borderBottomRightRadius: 4 },
  barValue: { width: 92, textAlign: 'right', fontSize: 13, color: colors.text, fontVariant: ['tabular-nums'] },
});

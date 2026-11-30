import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatMoney, monthLabel } from '../lib/summary';
import type { MonthTotals } from '../lib/trends';
import { colors } from '../theme';

type Props = {
  months: MonthTotals[];
  selected: string;
  onSelect: (month: string) => void;
};

const HEIGHT = 140;

/**
 * One bar per month: blue above the line = saved, red below = spent more than came in.
 * Tap a bar to select that month.
 */
export function SavingsChart({ months, selected, onSelect }: Props) {
  const posMax = Math.max(0, ...months.map((m) => m.savedCents));
  const negMax = Math.max(0, ...months.map((m) => -m.savedCents));
  const range = posMax + negMax || 1;
  const upperH = (HEIGHT * posMax) / range;
  const lowerH = HEIGHT - upperH;

  return (
    <View>
      <View style={styles.plot}>
        {months.map((m) => {
          const barH = m.savedCents === 0 ? 0 : Math.max(2, (HEIGHT * Math.abs(m.savedCents)) / range);
          const dim = m.month !== selected;
          const name = monthLabel(m.month);
          return (
            <Pressable
              key={m.month}
              style={styles.column}
              onPress={() => onSelect(m.month)}
              accessibilityRole="button"
              accessibilityLabel={`${name}: ${m.savedCents >= 0 ? 'saved' : 'overspent'} ${formatMoney(Math.abs(m.savedCents))}`}
            >
              <View style={[styles.half, { height: upperH, justifyContent: 'flex-end' }]}>
                {m.savedCents > 0 && (
                  <View style={[styles.bar, styles.barUp, { height: barH }, dim && styles.dim]} />
                )}
              </View>
              <View style={styles.zeroLine} />
              <View style={[styles.half, { height: lowerH }]}>
                {m.savedCents < 0 && (
                  <View style={[styles.bar, styles.barDown, { height: barH }, dim && styles.dim]} />
                )}
              </View>
              <Text style={[styles.monthText, !dim && styles.selectedText]}>{name.slice(0, 3)}</Text>
              <Text style={[styles.valueText, !dim && styles.selectedText]} numberOfLines={1} adjustsFontSizeToFit>
                {formatShort(m.savedCents)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.legend}>
        <View style={[styles.swatch, { backgroundColor: colors.saved }]} />
        <Text style={styles.legendText}>Saved</Text>
        <View style={[styles.swatch, { backgroundColor: colors.overspent }]} />
        <Text style={styles.legendText}>Spent more than came in</Text>
      </View>
    </View>
  );
}

/** -71016 -> '−$710' */
function formatShort(cents: number): string {
  const dollars = Math.round(Math.abs(cents) / 100).toLocaleString('en-US');
  return `${cents < 0 ? '−' : ''}$${dollars}`;
}

const styles = StyleSheet.create({
  plot: { flexDirection: 'row', gap: 2 },
  column: { flex: 1, alignItems: 'center' },
  half: { width: '100%', alignItems: 'center' },
  bar: { width: '62%', maxWidth: 36 },
  barUp: { backgroundColor: colors.saved, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  barDown: { backgroundColor: colors.overspent, borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
  dim: { opacity: 0.4 },
  zeroLine: { height: 1, width: '100%', backgroundColor: colors.zeroLine },
  monthText: { marginTop: 6, fontSize: 13, color: colors.muted },
  valueText: { fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] },
  selectedText: { color: colors.text, fontWeight: '600' },
  legend: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 12, gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  legendText: { fontSize: 13, color: colors.muted, marginRight: 10 },
});

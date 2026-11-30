import { Pressable, StyleSheet, Text, View } from 'react-native';
import { monthLabel, shiftMonth } from '../lib/summary';
import { colors } from '../theme';

type Props = { month: string; onChange: (month: string) => void };

/** ‹ November 2026 › */
export function MonthSwitcher({ month, onChange }: Props) {
  return (
    <View style={styles.row}>
      <Pressable
        hitSlop={16}
        onPress={() => onChange(shiftMonth(month, -1))}
        accessibilityRole="button"
        accessibilityLabel="Previous month"
      >
        <Text style={styles.arrow}>‹</Text>
      </Pressable>
      <Text style={styles.text}>{monthLabel(month)}</Text>
      <Pressable
        hitSlop={16}
        onPress={() => onChange(shiftMonth(month, 1))}
        accessibilityRole="button"
        accessibilityLabel="Next month"
      >
        <Text style={styles.arrow}>›</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    marginVertical: 16,
  },
  arrow: { fontSize: 30, color: colors.accent, paddingHorizontal: 8 },
  text: { fontSize: 18, fontWeight: '600', color: colors.text, minWidth: 160, textAlign: 'center' },
});

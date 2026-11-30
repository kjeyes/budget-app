import { StyleSheet } from 'react-native';

export const colors = {
  bg: '#F4F5F7',
  card: '#FFFFFF',
  text: '#111827',
  muted: '#6B7280',
  accent: '#257DE0',
  track: '#E5E7EB',
  /** Money in vs. money out bars. */
  moneyIn: '#257DE0',
  moneyOut: '#F47230',
  selectedRow: '#EEF4FD',
  /** Text for "spent more" / "spent less". Always shown with ▲/▼ too. */
  up: '#B91C1C',
  down: '#15803D',
  positive: '#15803D',
  danger: '#B91C1C',
};

export const common = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  // Extra bottom space so the floating tab bar doesn't cover the last item.
  content: { padding: 16, paddingBottom: 120 },
  title: { fontSize: 32, fontWeight: '700', color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 16, marginBottom: 12 },
  label: { fontSize: 14, color: colors.muted },
  bigNumber: {
    fontSize: 40,
    fontWeight: '700',
    color: colors.text,
    marginVertical: 4,
    fontVariant: ['tabular-nums'],
  },
  muted: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  sectionTitle: { fontSize: 17, fontWeight: '600', color: colors.text, marginBottom: 10 },
  money: { fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
});

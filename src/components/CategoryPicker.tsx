import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { categoryLabel, classify } from '../lib/rules';
import { formatMoney } from '../lib/summary';
import type { Transaction } from '../lib/types';
import { colors } from '../theme';

type Props = {
  /** The transaction being changed, or null when closed. */
  tx: Transaction | null;
  categories: string[];
  onPick: (category: string, applyToAll: boolean) => void;
  onClose: () => void;
};

/** A sheet that slides up to pick a category for one transaction (or all from that merchant). */
export function CategoryPicker({ tx, categories, onPick, onClose }: Props) {
  const [applyToAll, setApplyToAll] = useState(true);
  const current = tx ? classify(tx).category : '';

  return (
    <Modal visible={tx !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet} edges={['bottom']}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} numberOfLines={1}>
              {tx?.merchant}
            </Text>
            {tx && (
              <Text style={styles.subtitle}>
                {formatMoney(tx.amountCents)} · {tx.date}
              </Text>
            )}
          </View>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
            <Text style={styles.cancel}>Cancel</Text>
          </Pressable>
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Use for every “{tx?.merchant}” transaction, now and in future</Text>
          <Switch value={applyToAll} onValueChange={setApplyToAll} />
        </View>

        <FlatList
          data={categories}
          keyExtractor={(c) => c}
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              onPress={() => onPick(item, applyToAll)}
              accessibilityRole="button"
              accessibilityState={{ selected: item === current }}
            >
              <Text style={styles.rowText}>{categoryLabel(item)}</Text>
              {item === current && <Text style={styles.check}>✓</Text>}
            </Pressable>
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 20 },
  headerText: { flex: 1, marginRight: 12 },
  title: { fontSize: 20, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 14, color: colors.muted, marginTop: 2 },
  cancel: { fontSize: 17, color: colors.accent },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 14,
    borderRadius: 12,
    gap: 12,
  },
  switchLabel: { flex: 1, fontSize: 15, color: colors.text },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowPressed: { backgroundColor: colors.selectedRow },
  rowText: { fontSize: 16, color: colors.text },
  check: { fontSize: 16, color: colors.accent, fontWeight: '700' },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.track },
});

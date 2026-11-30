import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import { MonthSwitcher } from '../components/MonthSwitcher';
import { parseTransactionsCsv } from '../lib/csv';
import {
  countTransactions,
  deleteAllTransactions,
  getMonthTransactions,
  insertTransactions,
} from '../lib/db';
import { categoryLabel, classify } from '../lib/rules';
import { currentMonthKey, formatMoney, monthLabel, summarizeMonth, type MonthSummary } from '../lib/summary';
import type { Transaction } from '../lib/types';
import { colors, common } from '../theme';

/** How many transactions to show before "Show all". */
const RECENT_COUNT = 10;

export default function ThisMonthScreen() {
  const db = useSQLiteContext();
  const [month, setMonth] = useState(currentMonthKey());
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [summary, setSummary] = useState<MonthSummary | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  function changeMonth(m: string) {
    setMonth(m);
    setShowAll(false);
  }

  const load = useCallback(async () => {
    const txs = await getMonthTransactions(db, month);
    setTransactions(txs);
    setSummary(summarizeMonth(txs));
    setTotalCount(await countTransactions(db));
  }, [db, month]);

  // Reload whenever this tab is shown (or the month changes).
  useFocusEffect(
    useCallback(() => {
      load().catch((e) => Alert.alert('Could not load data', String(e)));
    }, [load])
  );

  async function importCsv() {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/comma-separated-values', 'text/plain', 'public.comma-separated-values-text'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;

      setBusy(true);
      const text = await new File(picked.assets[0].uri).text();
      const result = parseTransactionsCsv(text);
      if (result.error) {
        Alert.alert("Couldn't import", result.error);
        return;
      }
      const added = await insertTransactions(db, result.transactions);
      const skipped = result.transactions.length - added;
      const lines = [`Added ${added} new transaction${added === 1 ? '' : 's'}.`];
      if (skipped > 0) lines.push(`Skipped ${skipped} already imported.`);
      if (result.badRows.length > 0) {
        lines.push(
          `Couldn't read row(s): ${result.badRows.slice(0, 10).join(', ')}${result.badRows.length > 10 ? '…' : ''}`
        );
      }
      Alert.alert('Import finished', lines.join('\n'));
      await load();
    } catch (e) {
      Alert.alert('Import failed', String(e));
    } finally {
      setBusy(false);
    }
  }

  function confirmDeleteAll() {
    Alert.alert('Delete all data?', 'This removes every transaction from this phone. Your CSV files are not touched.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteAllTransactions(db);
          await load();
        },
      },
    ]);
  }

  const header = (
    <View>
      <View style={styles.titleRow}>
        <Text style={common.title}>Budget</Text>
        <Pressable style={styles.button} onPress={importCsv} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Import CSV</Text>}
        </Pressable>
      </View>

      <MonthSwitcher month={month} onChange={changeMonth} />

      {totalCount === 0 ? (
        <View style={common.card}>
          <Text style={styles.emptyTitle}>No transactions yet</Text>
          <Text style={common.muted}>
            Save your CSV to the Files app (for example in iCloud Drive), then tap “Import CSV”. The first row must be:
            date,merchant,amount,category
          </Text>
        </View>
      ) : (
        <>
          <View style={common.card}>
            <Text style={common.label}>Spent</Text>
            <Text style={common.bigNumber}>{formatMoney(summary?.spentCents ?? 0)}</Text>
            <Text style={common.muted}>
              Income {formatMoney(summary?.incomeCents ?? 0)} · transfers aren’t counted
            </Text>
          </View>

          <View style={common.card}>
            <Text style={common.sectionTitle}>By category</Text>
            {summary && summary.byCategory.length > 0 ? (
              summary.byCategory.map((c) => {
                const share = summary.spentCents > 0 ? c.cents / summary.spentCents : 0;
                return (
                  <View key={c.category} style={styles.catRow}>
                    <View style={styles.catTextRow}>
                      <Text style={styles.catName}>{categoryLabel(c.category)}</Text>
                      <Text style={common.money}>{formatMoney(c.cents)}</Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFill, { width: `${Math.min(100, share * 100)}%` }]} />
                    </View>
                  </View>
                );
              })
            ) : (
              <Text style={common.muted}>No spending this month.</Text>
            )}
          </View>

          <Text style={[common.sectionTitle, styles.listTitle]}>
            {transactions.length > RECENT_COUNT && !showAll ? 'Recent transactions' : `Transactions (${transactions.length})`}
          </Text>
        </>
      )}
    </View>
  );

  const hiddenCount = showAll ? 0 : Math.max(0, transactions.length - RECENT_COUNT);
  const visible = totalCount === 0 ? [] : showAll ? transactions : transactions.slice(0, RECENT_COUNT);

  const footer =
    totalCount > 0 ? (
      <View>
        {transactions.length > RECENT_COUNT && (
          <Pressable onPress={() => setShowAll(!showAll)} style={styles.showAllButton} accessibilityRole="button">
            <Text style={styles.showAllText}>
              {showAll ? 'Show fewer' : `Show all ${transactions.length} transactions (${hiddenCount} more)`}
            </Text>
          </Pressable>
        )}
        <Pressable onPress={confirmDeleteAll} style={styles.deleteButton}>
          <Text style={styles.deleteText}>Delete all data</Text>
        </Pressable>
      </View>
    ) : undefined;

  return (
    <SafeAreaView style={common.screen} edges={['top', 'left', 'right']}>
      <FlatList
        data={visible}
        keyExtractor={(t) => t.id}
        renderItem={({ item }) => <TransactionRow tx={item} />}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        contentContainerStyle={common.content}
      />
    </SafeAreaView>
  );
}

function TransactionRow({ tx }: { tx: Transaction }) {
  const counted = classify(tx);
  const isTransfer = counted.kind === 'transfer';
  const day = Number(tx.date.slice(8, 10));
  const details = [
    `${monthLabel(tx.date.slice(0, 7)).slice(0, 3)} ${day}`,
    counted.note ?? categoryLabel(counted.category),
    tx.account,
  ].filter(Boolean);

  return (
    <View style={[styles.txRow, isTransfer && styles.txTransfer]}>
      <View style={styles.txLeft}>
        <Text style={styles.txMerchant} numberOfLines={1}>
          {tx.merchant}
        </Text>
        <Text style={styles.txDetails} numberOfLines={1}>
          {details.join(' · ')}
        </Text>
      </View>
      <Text style={[common.money, tx.amountCents > 0 && styles.txPositive]}>
        {tx.amountCents > 0 ? '+' : ''}
        {formatMoney(tx.amountCents)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  button: {
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    minWidth: 110,
    alignItems: 'center',
  },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: colors.text, marginBottom: 6 },
  listTitle: { marginTop: 8 },
  catRow: { marginBottom: 12 },
  catTextRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 },
  catName: { fontSize: 15, color: colors.text },
  barTrack: { height: 8, backgroundColor: colors.track, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8, backgroundColor: colors.accent, borderRadius: 4 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.track },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  txTransfer: { opacity: 0.5 },
  txLeft: { flex: 1, marginRight: 12 },
  txMerchant: { fontSize: 15, color: colors.text },
  txDetails: { fontSize: 13, color: colors.muted, marginTop: 2 },
  txPositive: { color: colors.positive },
  showAllButton: {
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.track,
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
  },
  showAllText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  deleteButton: { alignItems: 'center', marginTop: 28, padding: 12 },
  deleteText: { color: colors.danger, fontSize: 15 },
});

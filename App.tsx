import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import { parseTransactionsCsv } from './src/lib/csv';
import {
  DATABASE_NAME,
  countTransactions,
  deleteAllTransactions,
  getMonthTransactions,
  insertTransactions,
  migrate,
} from './src/lib/db';
import { categoryLabel, kindOf } from './src/lib/rules';
import {
  currentMonthKey,
  formatMoney,
  monthLabel,
  shiftMonth,
  summarizeMonth,
  type MonthSummary,
} from './src/lib/summary';
import type { Transaction } from './src/lib/types';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SQLiteProvider databaseName={DATABASE_NAME} onInit={migrate}>
        <HomeScreen />
      </SQLiteProvider>
    </SafeAreaProvider>
  );
}

function HomeScreen() {
  const db = useSQLiteContext();
  const [month, setMonth] = useState(currentMonthKey());
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [summary, setSummary] = useState<MonthSummary | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const txs = await getMonthTransactions(db, month);
    setTransactions(txs);
    setSummary(summarizeMonth(txs));
    setTotalCount(await countTransactions(db));
  }, [db, month]);

  useEffect(() => {
    load().catch((e) => Alert.alert('Could not load data', String(e)));
  }, [load]);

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
        lines.push(`Couldn't read row(s): ${result.badRows.slice(0, 10).join(', ')}${result.badRows.length > 10 ? '…' : ''}`);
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
        <Text style={styles.title}>Budget</Text>
        <Pressable style={styles.button} onPress={importCsv} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Import CSV</Text>}
        </Pressable>
      </View>

      <View style={styles.monthRow}>
        <Pressable hitSlop={16} onPress={() => setMonth(shiftMonth(month, -1))}>
          <Text style={styles.arrow}>‹</Text>
        </Pressable>
        <Text style={styles.monthText}>{monthLabel(month)}</Text>
        <Pressable hitSlop={16} onPress={() => setMonth(shiftMonth(month, 1))}>
          <Text style={styles.arrow}>›</Text>
        </Pressable>
      </View>

      {totalCount === 0 ? (
        <View style={styles.card}>
          <Text style={styles.emptyTitle}>No transactions yet</Text>
          <Text style={styles.muted}>
            Save your CSV to the Files app (for example in iCloud Drive), then tap “Import CSV”. The first row must be:
            date,merchant,amount,category
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.label}>Spent</Text>
            <Text style={styles.bigNumber}>{formatMoney(summary?.spentCents ?? 0)}</Text>
            <Text style={styles.muted}>
              Income {formatMoney(summary?.incomeCents ?? 0)} · transfers aren’t counted
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>By category</Text>
            {summary && summary.byCategory.length > 0 ? (
              summary.byCategory.map((c) => {
                const share = summary.spentCents > 0 ? c.cents / summary.spentCents : 0;
                return (
                  <View key={c.category} style={styles.catRow}>
                    <View style={styles.catTextRow}>
                      <Text style={styles.catName}>{categoryLabel(c.category)}</Text>
                      <Text style={styles.catAmount}>{formatMoney(c.cents)}</Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFill, { width: `${Math.min(100, share * 100)}%` }]} />
                    </View>
                  </View>
                );
              })
            ) : (
              <Text style={styles.muted}>No spending this month.</Text>
            )}
          </View>

          <Text style={[styles.sectionTitle, styles.listTitle]}>
            Transactions ({transactions.length})
          </Text>
        </>
      )}
    </View>
  );

  const footer =
    totalCount > 0 ? (
      <Pressable onPress={confirmDeleteAll} style={styles.deleteButton}>
        <Text style={styles.deleteText}>Delete all data</Text>
      </Pressable>
    ) : undefined;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <FlatList
        data={totalCount === 0 ? [] : transactions}
        keyExtractor={(t) => t.id}
        renderItem={({ item }) => <TransactionRow tx={item} />}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        contentContainerStyle={styles.content}
      />
    </SafeAreaView>
  );
}

function TransactionRow({ tx }: { tx: Transaction }) {
  const kind = kindOf(tx);
  const isTransfer = kind === 'transfer';
  const day = Number(tx.date.slice(8, 10));
  const details = [
    `${monthLabel(tx.date.slice(0, 7)).split(' ')[0].slice(0, 3)} ${day}`,
    isTransfer ? 'Transfer · not counted' : categoryLabel(tx.category),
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
      <Text style={[styles.txAmount, tx.amountCents > 0 && styles.txPositive]}>
        {tx.amountCents > 0 ? '+' : ''}
        {formatMoney(tx.amountCents)}
      </Text>
    </View>
  );
}

const colors = {
  bg: '#F4F5F7',
  card: '#FFFFFF',
  text: '#111827',
  muted: '#6B7280',
  accent: '#2563EB',
  track: '#E5E7EB',
  positive: '#15803D',
  danger: '#B91C1C',
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 32, fontWeight: '700', color: colors.text },
  button: {
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    minWidth: 110,
    alignItems: 'center',
  },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    marginVertical: 16,
  },
  arrow: { fontSize: 30, color: colors.accent, paddingHorizontal: 8 },
  monthText: { fontSize: 18, fontWeight: '600', color: colors.text, minWidth: 160, textAlign: 'center' },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 16, marginBottom: 12 },
  label: { fontSize: 14, color: colors.muted },
  bigNumber: { fontSize: 40, fontWeight: '700', color: colors.text, marginVertical: 4, fontVariant: ['tabular-nums'] },
  muted: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: colors.text, marginBottom: 6 },
  sectionTitle: { fontSize: 17, fontWeight: '600', color: colors.text, marginBottom: 10 },
  listTitle: { marginTop: 8 },
  catRow: { marginBottom: 12 },
  catTextRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 },
  catName: { fontSize: 15, color: colors.text },
  catAmount: { fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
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
  txAmount: { fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
  txPositive: { color: colors.positive },
  deleteButton: { alignItems: 'center', marginTop: 28, padding: 12 },
  deleteText: { color: colors.danger, fontSize: 15 },
});

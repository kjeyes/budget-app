import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { getBankAccounts, type BankAccount } from '../lib/db';
import { isCountedAccount } from '../lib/rules';
import { formatMoney } from '../lib/summary';
import { connect, disconnect, getSyncInfo, syncNow, type SyncResult } from '../lib/sync';
import { colors, common } from '../theme';

type Info = Awaited<ReturnType<typeof getSyncInfo>>;

export default function BankScreen() {
  const db = useSQLiteContext();
  const [info, setInfo] = useState<Info | null>(null);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setInfo(await getSyncInfo(db));
    setAccounts(await getBankAccounts(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load().catch((e) => Alert.alert('Could not load', String(e)));
    }, [load])
  );

  async function run(action: () => Promise<SyncResult>, title: string) {
    setBusy(true);
    try {
      const r = await action();
      setWarnings(r.warnings);
      await load();
      Alert.alert(title, `Added ${r.added} new transaction${r.added === 1 ? '' : 's'}.`);
    } catch (e) {
      Alert.alert('Something went wrong', e instanceof Error ? e.message : String(e));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function onConnect() {
    const t = token.trim();
    if (!t) return;
    setToken(''); // don't keep the token around; it only works once anyway
    await run(() => connect(db, t), 'Connected');
  }

  function onDisconnect() {
    Alert.alert(
      'Disconnect bank sync?',
      'The app will forget its SimpleFIN access. Transactions already downloaded stay. To fully remove access, also delete this app’s connection on the SimpleFIN website.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            await disconnect(db);
            setWarnings([]);
            await load();
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView style={common.screen} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        <Text style={[common.title, styles.title]}>Bank</Text>

        {info === null ? (
          <ActivityIndicator />
        ) : !info.connected ? (
          <View style={common.card}>
            <Text style={common.sectionTitle}>Connect with SimpleFIN</Text>
            <Text style={[common.muted, styles.paragraph]}>
              1. On the SimpleFIN Bridge website, create a new setup token for this app and copy it.{'\n'}
              2. Paste it below and tap Connect.
            </Text>
            <Text style={[common.muted, styles.paragraph]}>
              A setup token only works once. The app swaps it for a private access key that’s stored only in your
              iPhone’s Keychain.
            </Text>
            <TextInput
              style={styles.input}
              value={token}
              onChangeText={setToken}
              placeholder="Paste setup token here"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              multiline
            />
            <Pressable
              style={[styles.button, (!token.trim() || busy) && styles.buttonDisabled]}
              onPress={onConnect}
              disabled={!token.trim() || busy}
              accessibilityRole="button"
            >
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Connect</Text>}
            </Pressable>
          </View>
        ) : (
          <>
            <View style={common.card}>
              <Text style={common.sectionTitle}>Connected to SimpleFIN</Text>
              <Text style={common.muted}>
                Last synced: {info.lastSyncAt ? new Date(info.lastSyncAt).toLocaleString() : 'never'}
                {'\n'}
                The app syncs when you open it (at most every 6 hours), or pull down on This Month.
              </Text>
              {info.syncStart && (
                <Text style={[common.muted, styles.paragraph]}>
                  Bank sync adds transactions from {info.syncStart} on. Older ones come from your CSV.
                </Text>
              )}
              <Pressable
                style={[styles.button, busy && styles.buttonDisabled]}
                onPress={() => run(() => syncNow(db), 'Synced')}
                disabled={busy}
                accessibilityRole="button"
              >
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Sync now</Text>}
              </Pressable>
            </View>

            {warnings.length > 0 && (
              <View style={[common.card, styles.warningCard]}>
                <Text style={common.sectionTitle}>⚠️ SimpleFIN says</Text>
                {warnings.map((w) => (
                  <Text key={w} style={styles.warning}>
                    {w}
                  </Text>
                ))}
                <Text style={[common.muted, styles.paragraph]}>
                  This usually means you need to log in to that bank again on the SimpleFIN website.
                </Text>
              </View>
            )}

            <View style={common.card}>
              <Text style={common.sectionTitle}>Accounts</Text>
              <Text style={[common.muted, styles.accountsIntro]}>
                Only checking and credit card accounts count toward spending. Moving money to or from savings isn’t
                spending.
              </Text>
              {accounts.length === 0 ? (
                <Text style={common.muted}>No accounts yet. Tap Sync now.</Text>
              ) : (
                accounts.map((a) => (
                  <View key={a.id} style={styles.accountRow}>
                    <View style={styles.accountLeft}>
                      <Text style={styles.accountName}>{a.name}</Text>
                      <Text style={common.muted}>
                        {a.org ? `${a.org} · ` : ''}
                        {isCountedAccount(a.name) ? 'Counted in spending' : 'Not counted (savings or investment)'}
                      </Text>
                    </View>
                    <Text style={common.money}>{formatMoney(a.balanceCents)}</Text>
                  </View>
                ))
              )}
            </View>

            <Pressable onPress={onDisconnect} style={styles.disconnect} accessibilityRole="button">
              <Text style={styles.disconnectText}>Disconnect bank sync</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { marginBottom: 16 },
  paragraph: { marginTop: 8 },
  input: {
    marginTop: 14,
    minHeight: 90,
    borderWidth: 1,
    borderColor: colors.track,
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
    color: colors.text,
    textAlignVertical: 'top',
  },
  button: {
    marginTop: 14,
    backgroundColor: colors.accent,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  warningCard: { borderWidth: 1, borderColor: '#F5C26B' },
  warning: { fontSize: 15, color: colors.text, marginBottom: 4 },
  accountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.track,
  },
  accountsIntro: { marginTop: -4, marginBottom: 4 },
  accountLeft: { flex: 1, marginRight: 12 },
  accountName: { fontSize: 15, color: colors.text },
  disconnect: { alignItems: 'center', marginTop: 20, padding: 12 },
  disconnectText: { color: colors.danger, fontSize: 15 },
});

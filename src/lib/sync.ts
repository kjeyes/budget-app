import type { SQLiteDatabase } from 'expo-sqlite';
import { learnCategories } from './categorize';
import {
  deleteBankAccounts,
  getAllTransactions,
  getCategoryRules,
  getLatestCsvDate,
  getSetting,
  insertTransactions,
  saveBankAccounts,
  setSetting,
} from './db';
import { claimSetupToken, fetchAccounts, forgetAccess, isConnected } from './simplefin';
import { convertResponse } from './simplefinData';

/*
 * Avoiding double counting: your CSV and the bank sync can contain the same purchases.
 * So bank sync only adds transactions ON OR AFTER the "sync start" date, and CSV import
 * only adds transactions BEFORE it. The sync start is the day after your newest CSV
 * transaction (or 90 days ago if you never imported a CSV).
 */
export const SYNC_START = 'sync_start';
const LAST_SYNC_AT = 'last_sync_at';
const LAST_SYNC_DATE = 'last_sync_date';

/** SimpleFIN only keeps about 90 days. */
const MAX_HISTORY_DAYS = 89;
/** Re-check this many days before the last sync, for purchases that post late. */
const OVERLAP_DAYS = 14;
/** Sync automatically when the app opens if the last sync is older than this. */
const AUTO_SYNC_HOURS = 6;

export type SyncResult = { added: number; warnings: string[] };

export async function connect(db: SQLiteDatabase, setupToken: string): Promise<SyncResult> {
  await claimSetupToken(setupToken);
  const latestCsv = await getLatestCsvDate(db);
  const start = latestCsv ? addDays(latestCsv, 1) : addDays(today(), -MAX_HISTORY_DAYS);
  await setSetting(db, SYNC_START, start);
  await setSetting(db, LAST_SYNC_DATE, null);
  return syncNow(db);
}

export async function syncNow(db: SQLiteDatabase): Promise<SyncResult> {
  const syncStart = (await getSetting(db, SYNC_START)) ?? addDays(today(), -MAX_HISTORY_DAYS);
  const lastSyncDate = await getSetting(db, LAST_SYNC_DATE);
  const from = maxDate(
    syncStart,
    lastSyncDate ? addDays(lastSyncDate, -OVERLAP_DAYS) : syncStart,
    addDays(today(), -MAX_HISTORY_DAYS)
  );

  const resp = await fetchAccounts(from);
  const rules = await getCategoryRules(db);
  const learned = learnCategories(await getAllTransactions(db));
  const { transactions, accounts, warnings } = convertResponse(resp, syncStart, rules, learned);

  const added = await insertTransactions(db, transactions);
  await saveBankAccounts(db, accounts);
  await setSetting(db, LAST_SYNC_AT, new Date().toISOString());
  await setSetting(db, LAST_SYNC_DATE, today());
  return { added, warnings };
}

/** Syncs only if connected and it's been a while. Never throws (used when the app opens). */
export async function syncIfDue(db: SQLiteDatabase): Promise<SyncResult | null> {
  try {
    if (!(await isConnected())) return null;
    const last = await getSetting(db, LAST_SYNC_AT);
    if (last && Date.now() - new Date(last).getTime() < AUTO_SYNC_HOURS * 3600 * 1000) return null;
    return await syncNow(db);
  } catch {
    return null;
  }
}

/** Forgets the SimpleFIN connection. Transactions already downloaded stay. */
export async function disconnect(db: SQLiteDatabase): Promise<void> {
  await forgetAccess();
  await deleteBankAccounts(db);
  await setSetting(db, LAST_SYNC_AT, null);
  await setSetting(db, LAST_SYNC_DATE, null);
  // SYNC_START is kept so a later CSV import still won't overlap synced transactions.
}

export async function getSyncInfo(db: SQLiteDatabase) {
  return {
    connected: await isConnected(),
    syncStart: await getSetting(db, SYNC_START),
    lastSyncAt: await getSetting(db, LAST_SYNC_AT),
  };
}

/* ---------- date helpers (YYYY-MM-DD, phone's time zone) ---------- */

export function today(): string {
  return fmt(new Date());
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return fmt(new Date(y, m - 1, d + days));
}

function maxDate(...dates: string[]): string {
  return dates.reduce((a, b) => (a > b ? a : b));
}

function fmt(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** After deleting all data, the next sync downloads the full history again. */
export async function resetSyncWindow(db: SQLiteDatabase): Promise<void> {
  await setSetting(db, LAST_SYNC_DATE, null);
}

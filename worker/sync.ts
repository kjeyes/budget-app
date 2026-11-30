/*
 * Syncing with SimpleFIN from the server (on a schedule, or when you tap "Sync now").
 */
import { learnCategories } from '../shared/categorize';
import { convertResponse, decodeSetupToken, parseAccessUrl, SimpleFinError, type SfResponse } from '../shared/simplefin';
import { dateInZone } from '../shared/summary';
import { decrypt, encrypt } from './security';
import {
  allTransactions,
  categoryRules,
  deleteBankAccounts,
  getSetting,
  insertTransactions,
  latestCsvDate,
  saveBalanceSnapshot,
  saveBankAccounts,
  setSetting,
} from './store';

/*
 * Avoiding double counting: your CSV and the bank sync can contain the same purchases.
 * Bank sync only adds transactions ON OR AFTER the "sync start" date, and CSV import
 * only adds transactions BEFORE it.
 */
export const KEYS = {
  access: 'simplefin_access', // encrypted access URL
  syncStart: 'sync_start',
  lastSyncAt: 'last_sync_at',
  lastSyncDate: 'last_sync_date',
  warnings: 'last_sync_warnings',
  timeZone: 'time_zone',
};

/** SimpleFIN keeps about 90 days. */
const MAX_HISTORY_DAYS = 89;
/** Re-check this many days before the last sync, for purchases that post late. */
const OVERLAP_DAYS = 14;

export type SyncResult = { added: number; warnings: string[] };

export async function timeZoneOf(db: D1Database): Promise<string> {
  return (await getSetting(db, KEYS.timeZone)) ?? 'America/Chicago';
}

export async function connect(env: Env, setupToken: string): Promise<SyncResult> {
  const claimUrl = decodeSetupToken(setupToken);
  let res: Response;
  try {
    res = await fetch(claimUrl, { method: 'POST', headers: { 'Content-Length': '0' } });
  } catch {
    throw new SimpleFinError("Couldn't reach SimpleFIN. Try again in a minute.");
  }
  const text = (await res.text()).trim();
  if (res.status === 403 || text.startsWith('Forbidden')) {
    throw new SimpleFinError(
      'This setup token was already used or has expired. On the SimpleFIN website, create a new setup token and paste that one.'
    );
  }
  if (!res.ok) throw new SimpleFinError(`SimpleFIN returned an error (${res.status}). Try again in a few minutes.`);
  parseAccessUrl(text); // validate before saving
  await setSetting(env.DB, KEYS.access, await encrypt(text, env.ENCRYPTION_KEY));

  const tz = await timeZoneOf(env.DB);
  const latestCsv = await latestCsvDate(env.DB);
  const today = dateInZone(new Date(), tz);
  await setSetting(env.DB, KEYS.syncStart, latestCsv ? addDays(latestCsv, 1) : addDays(today, -MAX_HISTORY_DAYS));
  await setSetting(env.DB, KEYS.lastSyncDate, null);
  return syncNow(env);
}

export async function isConnected(db: D1Database): Promise<boolean> {
  return (await getSetting(db, KEYS.access)) !== null;
}

export async function syncNow(env: Env): Promise<SyncResult> {
  const db = env.DB;
  const stored = await getSetting(db, KEYS.access);
  if (!stored) throw new SimpleFinError('Not connected to SimpleFIN.');
  const accessUrl = await decrypt(stored, env.ENCRYPTION_KEY);

  const tz = await timeZoneOf(db);
  const today = dateInZone(new Date(), tz);
  const syncStart = (await getSetting(db, KEYS.syncStart)) ?? addDays(today, -MAX_HISTORY_DAYS);
  const lastSyncDate = await getSetting(db, KEYS.lastSyncDate);
  const from = [syncStart, lastSyncDate ? addDays(lastSyncDate, -OVERLAP_DAYS) : syncStart, addDays(today, -MAX_HISTORY_DAYS)]
    .reduce((a, b) => (a > b ? a : b));

  const resp = await fetchAccounts(accessUrl, from);
  const rules = await categoryRules(db);
  const learned = learnCategories(await allTransactions(db));
  const { transactions, accounts, warnings } = convertResponse(resp, syncStart, rules, learned, tz);

  const added = await insertTransactions(db, transactions);
  await saveBankAccounts(db, accounts);
  await saveBalanceSnapshot(db, accounts, today);
  await setSetting(db, KEYS.lastSyncAt, new Date().toISOString());
  await setSetting(db, KEYS.lastSyncDate, today);
  await setSetting(db, KEYS.warnings, JSON.stringify(warnings));
  return { added, warnings };
}

/** Forgets the SimpleFIN connection. Downloaded transactions stay. */
export async function disconnect(db: D1Database): Promise<void> {
  await setSetting(db, KEYS.access, null);
  await setSetting(db, KEYS.lastSyncAt, null);
  await setSetting(db, KEYS.lastSyncDate, null);
  await setSetting(db, KEYS.warnings, null);
  await deleteBankAccounts(db);
  // KEYS.syncStart is kept so a later CSV import still won't overlap synced transactions.
}

async function fetchAccounts(accessUrl: string, startDate: string): Promise<SfResponse> {
  const { baseUrl, username, password } = parseAccessUrl(accessUrl);
  const [y, m, d] = startDate.split('-').map(Number);
  // A day early to cover time zones; anything before the sync start is filtered out later.
  const startSeconds = Math.floor(Date.UTC(y, m - 1, d) / 1000) - 86400;

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/accounts?start-date=${startSeconds}`, {
      headers: { Authorization: `Basic ${btoa(`${username}:${password}`)}` },
    });
  } catch {
    throw new SimpleFinError("Couldn't reach SimpleFIN. Try again in a minute.");
  }
  if (res.status === 403) {
    throw new SimpleFinError(
      'SimpleFIN no longer accepts this connection (it may have been deleted or expired). Disconnect, then connect again with a new setup token.'
    );
  }
  if (res.status === 429) throw new SimpleFinError('SimpleFIN says too many syncs today. It will work again tomorrow.');
  if (!res.ok) throw new SimpleFinError(`SimpleFIN returned an error (${res.status}). Try again later.`);
  const json = (await res.json()) as SfResponse;
  if (!json || !Array.isArray(json.accounts)) throw new SimpleFinError('SimpleFIN sent back something unexpected.');
  return json;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

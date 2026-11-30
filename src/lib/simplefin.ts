/*
 * Talking to SimpleFIN Bridge.
 *
 * How it works:
 * 1. You create a "setup token" on the SimpleFIN website and paste it into the app.
 * 2. The token is a base64-encoded "claim" URL. The app POSTs to it once and gets back
 *    an access URL like https://USER:PASS@bridge.simplefin.org/simplefin
 *    (a setup token only works once).
 * 3. The access URL is saved in the iPhone Keychain (expo-secure-store) — never in the
 *    database, the code, or git. It's used for GET {access URL}/accounts.
 */
import * as SecureStore from 'expo-secure-store';
import { parseAccessUrl, decodeSetupToken, SimpleFinError, type SfResponse } from './simplefinData';

const ACCESS_URL_KEY = 'simplefin_access_url';
const KEYCHAIN = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

/* ---------- Connecting ---------- */

/** Uses up the setup token and stores the access URL in the Keychain. */
export async function claimSetupToken(token: string): Promise<void> {
  const claimUrl = decodeSetupToken(token);
  let res: Response;
  try {
    res = await fetch(claimUrl, { method: 'POST', headers: { 'Content-Length': '0' } });
  } catch {
    throw new SimpleFinError("Couldn't reach SimpleFIN. Check your internet connection and try again.");
  }
  const text = (await res.text()).trim();
  if (res.status === 403 || text.startsWith('Forbidden')) {
    throw new SimpleFinError(
      'This setup token was already used or has expired. In SimpleFIN Bridge, create a new setup token and paste that one.'
    );
  }
  if (!res.ok) throw new SimpleFinError(`SimpleFIN returned an error (${res.status}). Try again in a few minutes.`);
  parseAccessUrl(text); // make sure it's valid before saving
  await SecureStore.setItemAsync(ACCESS_URL_KEY, text, KEYCHAIN);
}

export async function isConnected(): Promise<boolean> {
  return (await SecureStore.getItemAsync(ACCESS_URL_KEY, KEYCHAIN)) !== null;
}

/** Forgets the access URL. (To fully revoke it, also delete the app's connection on the SimpleFIN website.) */
export async function forgetAccess(): Promise<void> {
  await SecureStore.deleteItemAsync(ACCESS_URL_KEY, KEYCHAIN);
}

/* ---------- Fetching ---------- */

/** All accounts with their posted transactions from `startDate` (YYYY-MM-DD) until now. */
export async function fetchAccounts(startDate: string): Promise<SfResponse> {
  const accessUrl = await SecureStore.getItemAsync(ACCESS_URL_KEY, KEYCHAIN);
  if (!accessUrl) throw new SimpleFinError('Not connected to SimpleFIN.');
  const { baseUrl, username, password } = parseAccessUrl(accessUrl);

  const [y, m, d] = startDate.split('-').map(Number);
  const startSeconds = Math.floor(new Date(y, m - 1, d).getTime() / 1000);

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/accounts?start-date=${startSeconds}`, {
      headers: { Authorization: `Basic ${btoa(`${username}:${password}`)}` },
    });
  } catch {
    throw new SimpleFinError("Couldn't reach SimpleFIN. Check your internet connection and try again.");
  }
  if (res.status === 403) {
    throw new SimpleFinError(
      'SimpleFIN no longer accepts this connection (it may have been deleted or expired). Disconnect, then connect again with a new setup token.'
    );
  }
  if (res.status === 429) {
    throw new SimpleFinError('SimpleFIN says too many syncs today. It will work again tomorrow.');
  }
  if (!res.ok) throw new SimpleFinError(`SimpleFIN returned an error (${res.status}). Try again later.`);
  const json = (await res.json()) as SfResponse;
  if (!json || !Array.isArray(json.accounts)) throw new SimpleFinError('SimpleFIN sent back something unexpected.');
  return json;
}

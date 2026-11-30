import type { CategoryDef } from '../../shared/categories';
import type { Goal } from '../../shared/goals';
import type { BankAccount, Transaction } from '../../shared/types';
export type { BankAccount };

/** Thrown when the server says you're not logged in. */
export class NotLoggedIn extends Error {}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Budget': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // no JSON body
  }
  if (res.status === 401 && path !== '/api/login' && path !== '/api/setup') throw new NotLoggedIn();
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `Something went wrong (${res.status}).`;
    throw new Error(msg);
  }
  return data as T;
}

export type AppData = {
  transactions: Transaction[];
  /** Bank accounts with today's balances (from SimpleFIN). */
  accounts: BankAccount[];
  /** Saved daily balances, for progress over time. */
  balanceHistory: { accountId: string; date: string; cents: number }[];
  lastSyncAt: string | null;
  syncWarnings: string[];
  bankConnected: boolean;
  /** Your corrections to payment plans. */
  planOverrides: Record<string, { done?: boolean; left?: number }>;
  /** Heads-ups you hid, with the date they stay hidden until. */
  hiddenNudges: Record<string, string>;
  /** Show the "Heads up" notes on Home (Settings toggle). */
  showHeadsUp: boolean;
  /** Goals you set up (pay off a card, save up, spend less). */
  goals: Goal[];
  /** Merchant key -> true (is a bill) / false (not a bill). */
  billOverrides: Record<string, boolean>;
  /** Your custom category list (null = defaults). */
  categories: CategoryDef[] | null;
  /** Category suggestions you said "No thanks" to. */
  dismissedSuggestions: string[];
  timeZone: string;
};
export type BankInfo = {
  connected: boolean;
  lastSyncAt: string | null;
  syncStart: string | null;
  warnings: string[];
  accounts: BankAccount[];
  widgetSetUp: boolean;
};
export type ImportResult = {
  added: number;
  alreadyImported: number;
  coveredBySync: number;
  syncStart: string | null;
  badRows: number[];
};

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const api = {
  session: () => call<{ loggedIn: boolean; needsSetup: boolean }>('GET', '/api/session'),
  setup: (code: string, password: string) => call('POST', '/api/setup', { code, password, timeZone: timeZone() }),
  login: (password: string) => call('POST', '/api/login', { password, timeZone: timeZone() }),
  logout: () => call('POST', '/api/logout', {}),
  data: () => call<AppData>('GET', '/api/data'),
  importCsv: (csv: string) => call<ImportResult>('POST', '/api/import', { csv }),
  setCategory: (tx: Pick<Transaction, 'id' | 'merchant'>, category: string, applyToAll: boolean) =>
    call('POST', '/api/category', { id: tx.id, merchant: tx.merchant, category, applyToAll }),
  setBill: (merchant: string, isBill: boolean | null) => call('POST', '/api/bill', { merchant, isBill }),
  saveCategories: (categories: CategoryDef[]) => call('PUT', '/api/categories', { categories }),
  acceptSuggestion: (s: { key: string; name: string; kind: 'need' | 'want'; merchants: string[] }) => call('POST', '/api/suggestions/accept', s),
  dismissSuggestion: (id: string) => call('POST', '/api/suggestions/dismiss', { id }),
  applySuggestion: (a: { key: string; name: string; kind: 'need' | 'want'; allFrom: string[]; transactionIds: string[]; skipMerchants: string[] }) =>
    call('POST', '/api/suggestions/apply', a),
  deleteCategory: (key: string, moveTo: string, categories: CategoryDef[]) =>
    call<{ moved: number }>('POST', '/api/categories/delete', { key, moveTo, categories }),
  setPlan: (id: string, change: { done?: boolean | null; left?: number | null }) => call('POST', '/api/plan', { id, ...change }),
  hideNudge: (id: string, until: string) => call('POST', '/api/nudge/hide', { id, until }),
  setPrefs: (prefs: { showHeadsUp?: boolean }) => call('POST', '/api/prefs', prefs),
  saveGoal: (goal: Goal) => call('POST', '/api/goals/save', { goal }),
  deleteGoal: (id: string) => call('POST', '/api/goals/delete', { id }),
  bank: () => call<BankInfo>('GET', '/api/bank'),
  connectBank: (setupToken: string) => call<{ added: number; warnings: string[] }>('POST', '/api/bank/connect', { setupToken }),
  syncBank: () => call<{ added: number; warnings: string[] }>('POST', '/api/bank/sync', {}),
  disconnectBank: () => call('POST', '/api/bank/disconnect', {}),
  newWidgetToken: () => call<{ token: string }>('POST', '/api/widget-token', {}),
  deleteAllTransactions: () => call('DELETE', '/api/transactions'),
};

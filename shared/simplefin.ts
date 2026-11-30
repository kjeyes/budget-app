/*
 * SimpleFIN Bridge: data formats and conversion (no network access here, so it can be tested).
 *
 * How connecting works:
 * 1. You create a "setup token" on the SimpleFIN website and paste it into the website.
 * 2. The token is a base64-encoded "claim" URL. The server POSTs to it once and gets back
 *    an access URL like https://USER:PASS@bridge.simplefin.org/simplefin
 * 3. The server stores that access URL encrypted, and uses it for GET {access URL}/accounts.
 */
import { parseAmountCents } from './csv';
import { guessCategory, type Learned } from './categorize';
import { dateInZone } from './summary';
import type { BankAccount, Transaction } from './types';

/** An error with a message that's fine to show to you as-is. */
export class SimpleFinError extends Error {}

/* ---------- The SimpleFIN response, as documented ---------- */

export type SfTransaction = {
  id: string;
  /** Unix seconds when it posted (0 if pending). */
  posted: number;
  /** "-12.34" = money out. */
  amount: string;
  description?: string;
  payee?: string;
  memo?: string;
  /** Unix seconds when the purchase happened, if the bank says. */
  transacted_at?: number;
  pending?: boolean;
};

export type SfAccount = {
  id: string;
  name: string;
  currency?: string;
  balance: string;
  'balance-date': number;
  org?: { name?: string; domain?: string };
  transactions?: SfTransaction[];
};

export type SfResponse = { errors?: string[]; accounts: SfAccount[] };

/** Setup token -> claim URL. Throws a friendly error if it doesn't look right. */
export function decodeSetupToken(token: string): string {
  const clean = token.replace(/\s/g, '');
  let decoded = '';
  try {
    decoded = atob(clean);
  } catch {
    // fall through to the error below
  }
  if (!/^https:\/\/\S+$/.test(decoded) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]\S*$/.test(decoded)) {
    throw new SimpleFinError(
      "That doesn't look like a SimpleFIN setup token. Copy the whole token from SimpleFIN Bridge and paste it again."
    );
  }
  return decoded;
}

type Credentials = { baseUrl: string; username: string; password: string };

/** 'https://USER:PASS@host/path' -> parts. React Native's fetch can't use a password inside the URL. */
export function parseAccessUrl(accessUrl: string): Credentials {
  const m = accessUrl.trim().match(/^(https?:\/\/)([^:/@]+):([^@]+)@(.+)$/);
  if (!m) throw new SimpleFinError('SimpleFIN sent back something unexpected. Try again with a new setup token.');
  const [, scheme, user, pass, rest] = m;
  return {
    baseUrl: `${scheme}${rest.replace(/\/+$/, '')}`,
    username: decodeURIComponent(user),
    password: decodeURIComponent(pass),
  };
}

/* ---------- Turning the response into our transactions ---------- */

export type Converted = { transactions: Transaction[]; accounts: BankAccount[]; warnings: string[] };

/**
 * Pure function (no network): SimpleFIN response -> our transactions and accounts.
 * Skips pending transactions (their ids change once they post) and anything before `syncStart`.
 */
export function convertResponse(
  resp: SfResponse,
  syncStart: string,
  rules: Map<string, string>,
  learned: Learned,
  /** Your time zone, e.g. 'America/Chicago', so dates match your calendar. */
  timeZone: string
): Converted {
  const localDate = (unixSeconds: number) => dateInZone(new Date(unixSeconds * 1000), timeZone);
  const transactions: Transaction[] = [];
  const accounts: BankAccount[] = [];

  for (const acc of resp.accounts) {
    const balanceCents = parseAmountCents(String(acc.balance ?? '0')) ?? 0;
    accounts.push({
      id: acc.id,
      name: acc.name,
      org: acc.org?.name ?? '',
      balanceCents,
      balanceDate: acc['balance-date'] ? localDate(acc['balance-date']) : '',
    });

    for (const tx of acc.transactions ?? []) {
      if (tx.pending || !tx.posted) continue;
      const date = localDate(tx.transacted_at || tx.posted);
      if (date < syncStart) continue;
      const amountCents = parseAmountCents(String(tx.amount));
      if (amountCents === null) continue;

      const merchant = (tx.payee?.trim() || tx.description?.trim() || 'Unknown').replace(/\s+/g, ' ');
      let guess = guessCategory(merchant, rules, learned);
      if (guess.category === 'uncategorized' && tx.description && tx.description !== merchant) {
        guess = guessCategory(tx.description, rules, learned);
      }

      transactions.push({
        id: `sf|${acc.id}|${tx.id}`,
        date,
        merchant,
        amountCents,
        category: guess.category,
        account: acc.name,
        source: 'simplefin',
        userCategory: guess.fromRule,
      });
    }
  }

  return { transactions, accounts, warnings: resp.errors ?? [] };
}

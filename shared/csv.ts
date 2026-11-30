import Papa from 'papaparse';
import type { Transaction } from './types';

export type ParseResult = {
  transactions: Transaction[];
  /** Row numbers (as seen in a spreadsheet) that couldn't be read. */
  badRows: number[];
  /** Set when the file is missing a required column. */
  error?: string;
};

const REQUIRED = ['date', 'merchant', 'amount'] as const;

/** Turns CSV text into transactions. Never throws. */
export function parseTransactionsCsv(text: string): ParseResult {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim().toLowerCase(),
  });

  const headers = parsed.meta.fields ?? [];
  const missing = REQUIRED.filter((c) => !headers.includes(c));
  if (missing.length > 0) {
    return {
      transactions: [],
      badRows: [],
      error: `This file is missing the column(s): ${missing.join(', ')}. The first row must be a header like: date,merchant,amount,category`,
    };
  }

  const transactions: Transaction[] = [];
  const badRows: number[] = [];
  // Counts identical rows, so two real $20 charges on the same day both survive.
  const seen = new Map<string, number>();

  parsed.data.forEach((row, i) => {
    const date = parseDate(row.date ?? '');
    const amountCents = parseAmountCents(row.amount ?? '');
    const merchant = (row.merchant ?? '').trim();
    if (!date || amountCents === null || !merchant) {
      badRows.push(i + 2); // +1 for header, +1 because spreadsheets start at 1
      return;
    }
    const category = (row.category ?? '').trim().toLowerCase() || 'uncategorized';
    const account = (row.account ?? '').trim();

    const base = `${date}|${merchant}|${amountCents}|${account}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);

    transactions.push({
      id: `csv|${base}|${n}`,
      date,
      merchant,
      amountCents,
      category,
      account,
      source: 'csv',
    });
  });

  return { transactions, badRows };
}

/** Accepts 2026-11-29, 11/29/2026 or 11/29/26. Returns YYYY-MM-DD or null. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/))) {
    [m, d, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (y < 100) y += 2000;
  } else {
    return null;
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Accepts -43.87, "$1,236.57", (43.87). Returns whole cents or null. */
export function parseAmountCents(raw: string): number | null {
  let s = raw.trim().replace(/[$,\s]/g, '');
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (!/^[-+]?\d*\.?\d+$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return negative ? -cents : cents;
}

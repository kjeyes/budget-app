/*
 * Suggested categories inside Needs / Wants, from your spending. You say Add or No thanks.
 * Saying no just leaves those purchases in Needs/Wants without a category.
 */
import type { Bucketer } from './buckets';
import { merchantKey } from './categorize';
import { categoryKey, classify } from './rules';
import type { Transaction } from './types';

export type Suggestion = {
  /** Stable id, so a "No thanks" is remembered. */
  id: string;
  name: string;
  kind: 'need' | 'want';
  merchants: string[];
  count: number;
  cents: number;
  /** The purchases this suggestion covers, newest first (for reviewing one by one). */
  transactions: Transaction[];
};

/** Name ideas by merchant name (first match wins), then by the bank's category. */
const BY_MERCHANT: [RegExp, string, 'need' | 'want'][] = [
  [/starbucks|coffee|espresso|caf[eé]|tea (bar|house)|sharetea|gong cha|cc's|trumpet|bagel/i, 'Coffee & Treats', 'want'],
  [/beauty|ulta|wax center|salon|nail|sephora/i, 'Beauty', 'want'],
  [/doordash|uber eats|grubhub|postmates/i, 'Delivery', 'want'],
  [/chick-fil-a|mcdonald|subway|sonic|taco|burger|wendy|cane'?s|waffle|pizza|firehouse/i, 'Fast food', 'want'],
  [/apple cash|zelle|cash app|venmo/i, 'Sent to people', 'want'],
  [/amazon|target|walmart|tj maxx|marshalls|sam's|discount zone|dollar/i, 'Shopping', 'want'],
  [/shell|quiktrip|exxon|chevron|gas|fuel|car wash/i, 'Gas & car', 'need'],
  [/walgreens|cvs|pharmacy/i, 'Pharmacy', 'need'],
  [/dermatolog|urgent care|clinic|hospital|lcmc|health services|medical|dental/i, 'Medical', 'need'],
  [/rouses|aldi|whole foods|market|grocery|kroger/i, 'Groceries', 'need'],
  [/uber|lyft|parking|transit/i, 'Rides', 'want'],
];
const BY_CATEGORY: Record<string, [string, 'need' | 'want']> = {
  dining_drinks: ['Eating out', 'want'],
  entertainment: ['Fun', 'want'],
  travel: ['Travel', 'want'],
  education: ['School', 'need'],
};

export function suggestCategories(transactions: Transaction[], b: Bucketer, existing: { key: string; name: string }[], dismissed: string[]): Suggestion[] {
  const groups = new Map<string, Suggestion>();
  const since = new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10);
  for (const t of transactions) {
    if (t.date < since) continue;
    const bucket = b.bucketOf(t);
    if (bucket !== 'needs' && bucket !== 'wants') continue; // only purchases without a category yet
    const c = classify(t);
    const hit = BY_MERCHANT.find(([re]) => re.test(t.merchant));
    const idea = hit ? [hit[1], hit[2]] : BY_CATEGORY[c.category];
    if (!idea) continue;
    const [name, kind] = idea as [string, 'need' | 'want'];
    const id = categoryKey(name);
    // Places you already said no to for this suggestion stay out of it
    const mk = merchantKey(t.merchant);
    const same = existing.find((e) => e.key === id || e.name.toLowerCase() === name.toLowerCase());
    if (dismissed.includes(`${id}:${mk}`) || (same && dismissed.includes(`${same.key}:${mk}`))) continue;
    const g = groups.get(id) ?? { id, name, kind, merchants: [], count: 0, cents: 0, transactions: [] };
    if (!g.merchants.includes(t.merchant) && !g.merchants.some((m) => merchantKey(m) === merchantKey(t.merchant))) g.merchants.push(t.merchant);
    g.count++;
    g.cents += c.cents;
    g.transactions.push(t);
    groups.set(id, g);
  }
  return [...groups.values()]
    .filter((g) => !dismissed.includes(g.id) && (g.count >= 4 || g.cents >= 10000))
    .map((g) => {
      // Already have a category with this name? Then the suggestion is to add these merchants to it.
      const same = existing.find((e) => e.key === g.id || e.name.toLowerCase() === g.name.toLowerCase());
      return same ? { ...g, id: same.key, name: same.name } : g;
    })
    .sort((a, b) => b.cents - a.cents);
}

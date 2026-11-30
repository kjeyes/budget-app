/*
 * Guessing categories for bank-synced transactions (SimpleFIN sends none).
 * Order: your own rules → what your CSV history says → 'uncategorized'.
 */

/** 'STARBUCKS STORE #12345 NEW ORLEANS' -> 'starbucks store new orleans' */
export function merchantKey(merchant: string): string {
  return merchant
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ') // drop digits, #, *, ®, punctuation
    .replace(/\s+/g, ' ')
    .trim();
}

export type Learned = { key: string; category: string }[];

/** From past transactions, the most common category for each merchant. Longest names first. */
export function learnCategories(history: { merchant: string; category: string }[]): Learned {
  const counts = new Map<string, Map<string, number>>();
  for (const t of history) {
    const key = merchantKey(t.merchant);
    if (key.length < 3 || t.category === 'uncategorized') continue;
    const byCat = counts.get(key) ?? new Map<string, number>();
    byCat.set(t.category, (byCat.get(t.category) ?? 0) + 1);
    counts.set(key, byCat);
  }
  const learned: Learned = [];
  for (const [key, byCat] of counts) {
    const [category] = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
    learned.push({ key, category });
  }
  return learned.sort((a, b) => b.key.length - a.key.length);
}

export type Guess = { category: string; fromRule: boolean };

/**
 * Best category for a merchant name.
 * A match is either the same name, or a known name appearing as whole words inside it
 * (so 'starbucks' matches 'starbucks store new orleans').
 */
export function guessCategory(merchant: string, rules: Map<string, string>, learned: Learned): Guess {
  const key = merchantKey(merchant);
  const padded = ` ${key} `;
  const contains = (k: string) => k.length >= 3 && padded.includes(` ${k} `);

  const exactRule = rules.get(key);
  if (exactRule) return { category: exactRule, fromRule: true };
  const ruleKeys = [...rules.keys()].sort((a, b) => b.length - a.length);
  const ruleHit = ruleKeys.find(contains);
  if (ruleHit) return { category: rules.get(ruleHit)!, fromRule: true };

  const learnedHit = learned.find((l) => l.key === key) ?? learned.find((l) => contains(l.key));
  if (learnedHit) return { category: learnedHit.category, fromRule: false };

  return { category: 'uncategorized', fromRule: false };
}

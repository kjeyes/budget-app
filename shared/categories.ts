/*
 * Your categories: names and whether each is a Need or a Want.
 * If you haven't customized them yet, sensible defaults are used.
 */

export type CategoryKind = 'need' | 'want';
export type CategoryDef = { key: string; name: string; kind: CategoryKind };

/** Not real spending categories — never shown in the category list, can't be deleted. */
export const SPECIAL_CATEGORIES = new Set(['transfers', 'income', 'from_people', 'uncategorized']);

/** Starting categories offered before you customize. */
export const STANDARD_CATEGORIES = [
  'dining_drinks', 'groceries', 'shopping', 'health_wellness', 'services', 'financial',
  'transportation', 'travel', 'entertainment', 'education', 'housing', 'gifts_donations',
  'sent_to_people', 'other',
];

/** Default Needs (everything else defaults to a Want). */
const DEFAULT_NEEDS = new Set(['groceries', 'health_wellness', 'housing', 'utilities', 'transportation', 'financial', 'education']);

const LABELS: Record<string, string> = {
  dining_drinks: 'Dining & Drinks',
  health_wellness: 'Health & Wellness',
  gifts_donations: 'Gifts & Donations',
  sent_to_people: 'Sent to People',
  from_people: 'From People',
  transfers: 'Transfer (not counted)',
};

let custom: Map<string, CategoryDef> | null = null;

/** Called once your saved categories are loaded (null = use defaults). */
export function configureCategories(defs: CategoryDef[] | null): void {
  custom = defs ? new Map(defs.map((d) => [d.key, d])) : null;
}

export function isNeed(key: string): boolean {
  const def = custom?.get(key);
  return def ? def.kind === 'need' : DEFAULT_NEEDS.has(key);
}

/** 'dining_drinks' -> 'Dining & Drinks' (or the name you gave it) */
export function categoryName(key: string): string {
  const def = custom?.get(key);
  if (def) return def.name;
  if (LABELS[key]) return LABELS[key];
  return key
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** Your category list: saved ones, or the defaults plus any category your purchases already use. */
export function categoryDefs(usedKeys: Iterable<string>): CategoryDef[] {
  if (custom) return [...custom.values()];
  const keys = new Set([...STANDARD_CATEGORIES, ...usedKeys]);
  return [...keys]
    .filter((k) => !SPECIAL_CATEGORIES.has(k))
    .map((key) => ({ key, name: categoryName(key), kind: isNeed(key) ? 'need' : 'want' }) as CategoryDef)
    .sort((a, b) => a.name.localeCompare(b.name));
}

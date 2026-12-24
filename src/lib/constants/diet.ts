/**
 * The dietary vocabulary the API accepts.
 *
 * `UpdateDietaryPreferencesRequest` validates every tag with
 * `Rule::in(config('diet.tags'))` and every allergen with
 * `Rule::in(config('diet.allergens'))`, so anything not listed here is a
 * guaranteed 422. Mirrored verbatim from `ahaar-backend/config/diet.php` —
 * when that file gains a value, add it here too.
 */
export const DIETARY_TAGS = [
  'halal',
  'vegetarian',
  'vegan',
  'gluten_free',
  'dairy_free',
  'low_carb',
  'high_protein',
  'spicy',
] as const;

/**
 * Food tags, one list for the kitchen ("this dish contains") and the customer
 * ("I avoid": an allergy, religion or taste). Two groups, so the everyday
 * words come first.
 */
export const MEAT_AND_SEAFOOD = [
  'beef',
  'chicken',
  'mutton',
  'fish',
  'prawn',
  'crab',
  'shellfish',
] as const;

export const OTHER_FOODS = [
  'eggs',
  'dairy',
  'gluten',
  'peanuts',
  'tree_nuts',
  'soy',
  'sesame',
  'mustard',
  'celery',
  'sulphites',
] as const;

export const ALLERGENS = [...MEAT_AND_SEAFOOD, ...OTHER_FOODS] as const;

/** The same picture next to the same food everywhere; the word always stays. */
const FOOD_ICONS: Record<string, string> = {
  beef: '🥩', chicken: '🍗', mutton: '🐑', fish: '🐟', prawn: '🦐', crab: '🦀', shellfish: '🦑',
  eggs: '🥚', dairy: '🥛', gluten: '🌾', peanuts: '🥜', tree_nuts: '🌰', soy: '🌱', celery: '🥬',
};
export const foodIcon = (tag: string): string => FOOD_ICONS[tag] ?? '';

/** The foods in `contains` this customer avoids. Shellfish and prawn or crab match both ways, as on the server. */
export function foodConflicts(avoid: readonly string[], contains: readonly string[]): string[] {
  const all = new Set(avoid);
  if (all.has('shellfish')) all.add('prawn').add('crab');
  else if (all.has('prawn') || all.has('crab')) all.add('shellfish');
  return contains.filter((c) => all.has(c));
}

/** A box nobody has checked yet does not suit anyone who avoids something. */
export function boxSuits(
  box: { allergens: string[]; allergens_declared: boolean },
  avoid: readonly string[],
): boolean {
  return (
    avoid.length === 0 ||
    (box.allergens_declared && foodConflicts(avoid, box.allergens).length === 0)
  );
}

/** The API's list in the two groups. A tag this version does not know goes last. */
export function groupFoodTags<T extends string>(tags: readonly T[]): { key: 'meat' | 'other'; tags: T[] }[] {
  const meat = MEAT_AND_SEAFOOD as readonly string[];
  const groups = [
    { key: 'meat' as const, tags: tags.filter((t) => meat.includes(t)) },
    { key: 'other' as const, tags: tags.filter((t) => !meat.includes(t)) },
  ];
  return groups.filter((g) => g.tags.length > 0);
}

export type DietaryTag = (typeof DIETARY_TAGS)[number];
export type Allergen = (typeof ALLERGENS)[number];

/** `"gluten_free"` → `"Gluten free"`. The API stores snake_case. */
export function humanise(value: string): string {
  const spaced = value.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Translation keys for the display labels. The values above are what the API
 * stores; translate at render time so the label follows the app language:
 * `t(dietTagLabelKey(tag), { defaultValue: humanise(tag) })`.
 */
export function dietTagLabelKey(tag: string): string {
  return `profile.diet.tags.${tag}`;
}

export function allergenLabelKey(allergen: string): string {
  return `profile.diet.allergens.${allergen}`;
}

/**
 * Locales accepted across AHAAR ecosystem: English (en), Bangla (bn), Arabic (ar).
 * Labels are endonyms (each language in its own script), so they are never
 * translated.
 */
export const LOCALES = [
  { value: 'en', label: 'English' },
  { value: 'bn', label: 'বাংলা' },
  { value: 'ar', label: 'العربية' },
] as const;

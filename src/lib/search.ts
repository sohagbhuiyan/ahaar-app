/**
 * Search over a list that is already loaded: the menu, the meal boxes, plans.
 * The same file is in the website and the customer app; keep them identical.
 */

/** Lower case, without accents or Arabic vowel marks, and one shape for each Arabic letter. */
export function searchable(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\s,.;:!?()[\]"'’“”+&/\\|_-]+/g, ' ')
    .trim();
}

interface Fields {
  name: string;
  /** Also searched, but found after a match in the name: category, dishes, description. */
  more?: Array<string | null | undefined>;
}

/**
 * What matches every word typed, in any order. Names that start a word with it
 * come first ("egg" finds Egg Fry before Veggies); the list's own order decides
 * the rest. An empty term returns the list as it is.
 */
export function searchList<T>(items: T[], term: string, fieldsOf: (item: T) => Fields): T[] {
  const words = searchable(term).split(' ').filter(Boolean);
  if (words.length === 0) return items;

  const ranked: T[][] = [[], [], []];
  for (const item of items) {
    const { name, more = [] } = fieldsOf(item);
    const title = searchable(name);
    const all = `${title} ${searchable(more.filter(Boolean).join(' '))}`;
    if (!words.every((word) => all.includes(word))) continue;
    const rank = words.every((word) => ` ${title}`.includes(` ${word}`))
      ? 0
      : words.every((word) => title.includes(word))
        ? 1
        : 2;
    ranked[rank].push(item);
  }
  return ranked.flat();
}

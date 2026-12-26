/**
 * Matching a typed or geocoded district to the API's list. Mirrors
 * `District::nameKey` in the backend and `ahaar/src/lib/districts.ts`
 * — change them together.
 */
export function districtKey(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/^حي\s+/, '')
    .replace(/\s+(district|dist\.?)$|^(district|dist\.?)\s+/g, '')
    .replace(/['’`]/g, '')
    .replace(/^(al|ar|as|ash|an|at|ath|az|ad|adh)[\s-]+/, '')
    .replace(/(^|\s)ال/g, '$1')
    .replace(/ah(?=$|\s|-)/g, 'a')
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

interface Named {
  id: number
  name_en: string
  name_ar: string | null
}

/** The listed place meant by an id, else by either name. */
export function findPlace<T extends Named>(list: readonly T[], name: string | null | undefined, id?: number | null): T | undefined {
  const byId = id ? list.find((item) => item.id === id) : undefined
  if (byId) return byId
  const key = districtKey(name)
  if (!key) return undefined
  return list.find((item) => districtKey(item.name_en) === key || districtKey(item.name_ar) === key)
}

/** The name in the customer's language; the English one is what gets saved. */
export function placeName(item: Named, locale: string): string {
  return locale === 'ar' && item.name_ar ? item.name_ar : item.name_en
}

/** Both languages in one label, so either can be typed into the search. */
export function placeLabel(item: Named, locale: string): string {
  const first = placeName(item, locale)
  const second = first === item.name_en ? item.name_ar : item.name_en
  return second ? `${first} · ${second}` : first
}

/**
 * Phone numbers, the Ahaar way: every number the app stores or submits is
 * E.164 (`+` + calling code + national significant number, digits only).
 *
 * This is the shared contract the backend (`App\Support\Phone`), the website
 * and the rider app implement too, rule for rule — so a number the app accepts
 * is a number the API accepts, and the country table below is the picker in the
 * same order everywhere. Change it only together with the other three.
 */

export type PhoneLocale = 'en' | 'ar' | 'bn';

export interface PhoneCountry {
  iso: string;
  /** Calling code, digits only (`966`). */
  dial: string;
  name: Record<PhoneLocale, string>;
  flag: string;
  /** Allowed national significant number lengths. */
  nsnLengths: number[];
  /** An example national number, used as the input placeholder. */
  example: string;
}

/** Picker order = this order. Saudi Arabia first, and the default. */
export const PHONE_COUNTRIES: readonly PhoneCountry[] = [
  { iso: 'SA', dial: '966', name: { en: 'Saudi Arabia', ar: 'السعودية', bn: 'সৌদি আরব' }, flag: '🇸🇦', nsnLengths: [9], example: '512345678' },
  { iso: 'BD', dial: '880', name: { en: 'Bangladesh', ar: 'بنغلاديش', bn: 'বাংলাদেশ' }, flag: '🇧🇩', nsnLengths: [10], example: '1712345678' },
  { iso: 'AE', dial: '971', name: { en: 'United Arab Emirates', ar: 'الإمارات', bn: 'সংযুক্ত আরব আমিরাত' }, flag: '🇦🇪', nsnLengths: [8, 9], example: '501234567' },
  { iso: 'KW', dial: '965', name: { en: 'Kuwait', ar: 'الكويت', bn: 'কুয়েত' }, flag: '🇰🇼', nsnLengths: [8], example: '50012345' },
  { iso: 'QA', dial: '974', name: { en: 'Qatar', ar: 'قطر', bn: 'কাতার' }, flag: '🇶🇦', nsnLengths: [8], example: '33123456' },
  { iso: 'BH', dial: '973', name: { en: 'Bahrain', ar: 'البحرين', bn: 'বাহরাইন' }, flag: '🇧🇭', nsnLengths: [8], example: '36001234' },
  { iso: 'OM', dial: '968', name: { en: 'Oman', ar: 'عُمان', bn: 'ওমান' }, flag: '🇴🇲', nsnLengths: [8], example: '92123456' },
  { iso: 'JO', dial: '962', name: { en: 'Jordan', ar: 'الأردن', bn: 'জর্ডান' }, flag: '🇯🇴', nsnLengths: [8, 9], example: '790123456' },
  { iso: 'EG', dial: '20', name: { en: 'Egypt', ar: 'مصر', bn: 'মিশর' }, flag: '🇪🇬', nsnLengths: [8, 9, 10], example: '1001234567' },
  { iso: 'YE', dial: '967', name: { en: 'Yemen', ar: 'اليمن', bn: 'ইয়েমেন' }, flag: '🇾🇪', nsnLengths: [8, 9], example: '712345678' },
  { iso: 'SD', dial: '249', name: { en: 'Sudan', ar: 'السودان', bn: 'সুদান' }, flag: '🇸🇩', nsnLengths: [9], example: '911231234' },
  { iso: 'PK', dial: '92', name: { en: 'Pakistan', ar: 'باكستان', bn: 'পাকিস্তান' }, flag: '🇵🇰', nsnLengths: [9, 10], example: '3012345678' },
  { iso: 'IN', dial: '91', name: { en: 'India', ar: 'الهند', bn: 'ভারত' }, flag: '🇮🇳', nsnLengths: [10], example: '8123456789' },
  { iso: 'NP', dial: '977', name: { en: 'Nepal', ar: 'نيبال', bn: 'নেপাল' }, flag: '🇳🇵', nsnLengths: [8, 9, 10], example: '9841234567' },
  { iso: 'LK', dial: '94', name: { en: 'Sri Lanka', ar: 'سريلانكا', bn: 'শ্রীলঙ্কা' }, flag: '🇱🇰', nsnLengths: [9], example: '712345678' },
  { iso: 'PH', dial: '63', name: { en: 'Philippines', ar: 'الفلبين', bn: 'ফিলিপাইন' }, flag: '🇵🇭', nsnLengths: [8, 9, 10], example: '9051234567' },
  { iso: 'ID', dial: '62', name: { en: 'Indonesia', ar: 'إندونيسيا', bn: 'ইন্দোনেশিয়া' }, flag: '🇮🇩', nsnLengths: [9, 10, 11, 12], example: '812345678' },
  { iso: 'GB', dial: '44', name: { en: 'United Kingdom', ar: 'المملكة المتحدة', bn: 'যুক্তরাজ্য' }, flag: '🇬🇧', nsnLengths: [10], example: '7400123456' },
  { iso: 'US', dial: '1', name: { en: 'United States / Canada', ar: 'الولايات المتحدة / كندا', bn: 'যুক্তরাষ্ট্র / কানাডা' }, flag: '🇺🇸', nsnLengths: [10], example: '2015550123' },
];

export const DEFAULT_PHONE_COUNTRY: PhoneCountry = PHONE_COUNTRIES[0];

/** The table row for an ISO code, if any. */
export function phoneCountryByIso(iso: string | null | undefined): PhoneCountry | undefined {
  const code = iso?.toUpperCase();
  return PHONE_COUNTRIES.find((c) => c.iso === code);
}

/** The country whose calling code is the longest prefix of `digits`. */
export function phoneCountryForDigits(digits: string): PhoneCountry | undefined {
  let best: PhoneCountry | undefined;
  for (const country of PHONE_COUNTRIES) {
    if (digits.startsWith(country.dial) && (!best || country.dial.length > best.dial.length)) {
      best = country;
    }
  }
  return best;
}

/** The country name in the given UI language (English for anything else). */
export function phoneCountryName(country: PhoneCountry, language: string | null | undefined): string {
  const lang = (language ?? 'en').slice(0, 2) as PhoneLocale;
  return country.name[lang] ?? country.name.en;
}

const isDigits = (s: string) => /^\d+$/.test(s);

/** A picker dial (`+966`, `966`, `00966`) as bare digits; '' when there is none. */
function cleanDial(dial: string | null | undefined): string {
  if (!dial) return '';
  return dial.replace(/\D/g, '').replace(/^00/, '');
}

function nsnAllowed(country: PhoneCountry, length: number): boolean {
  return country.nsnLengths.includes(length);
}

/** Step 3 of the contract: is `full` (digits after `+`) a valid E.164 number? */
function validFull(full: string): boolean {
  if (!isDigits(full) || full.length < 8 || full.length > 15 || full.startsWith('0')) return false;
  const country = phoneCountryForDigits(full);
  // A calling code outside the table passes on the generic 8–15 rule alone.
  return !country || nsnAllowed(country, full.length - country.dial.length);
}

/**
 * Normalize what a customer typed (or a stored legacy value) to E.164.
 *
 * `dial` is the picker's country, when there is one. Returns null for an
 * invalid or empty number.
 */
export function normalizePhone(input: string | null | undefined, dial?: string | null): string | null {
  const s = (input ?? '').trim().replace(/[\s\-().]/g, '');
  if (!s) return null;

  let full: string;
  if (s.startsWith('+')) {
    full = s.slice(1);
  } else if (s.startsWith('00')) {
    full = s.slice(2);
  } else {
    if (!isDigits(s)) return null;
    const d = cleanDial(dial);
    if (d) {
      const country = phoneCountryForDigits(d);
      const alreadyInternational =
        !!country &&
        country.dial === d &&
        s.startsWith(d) &&
        !s.startsWith('0') &&
        nsnAllowed(country, s.length - d.length) &&
        !nsnAllowed(country, s.length);
      full = alreadyInternational ? s : d + s.replace(/^0+/, '');
    } else if (/^01[3-9]\d{8}$/.test(s)) {
      // Bangladesh mobile in local form.
      full = '880' + s.slice(1);
    } else {
      const country = s.startsWith('0') ? undefined : phoneCountryForDigits(s);
      full =
        country && nsnAllowed(country, s.length - country.dial.length)
          ? s
          : '966' + s.replace(/^0+/, '');
    }
  }

  return validFull(full) ? `+${full}` : null;
}

export interface SplitPhone {
  iso: string;
  dial: string;
  national: string;
}

/** A stored value split for prefilling the picker. Legacy `05…` / `01…` land in the right country. */
export function splitPhone(value: string | null | undefined): SplitPhone {
  const raw = (value ?? '').trim();
  if (!raw) return { iso: DEFAULT_PHONE_COUNTRY.iso, dial: DEFAULT_PHONE_COUNTRY.dial, national: '' };

  const e164 = normalizePhone(raw);
  if (e164) {
    const full = e164.slice(1);
    const country = phoneCountryForDigits(full);
    if (country) return { iso: country.iso, dial: country.dial, national: full.slice(country.dial.length) };
  }
  return {
    iso: DEFAULT_PHONE_COUNTRY.iso,
    dial: DEFAULT_PHONE_COUNTRY.dial,
    national: raw.replace(/\D/g, ''),
  };
}

/**
 * `+966 512345678` for a parseable stored number, else the value as stored.
 * Render it left to right (`writingDirection: 'ltr'`) so Arabic UI never
 * reverses the digits or the `+`.
 */
export function formatPhoneDisplay(value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  const e164 = normalizePhone(raw);
  if (!e164) return raw;
  const full = e164.slice(1);
  const country = phoneCountryForDigits(full);
  return country ? `+${country.dial} ${full.slice(country.dial.length)}` : e164;
}

/** `tel:` URL for a stored number — E.164 when parseable, so legacy local values still dial abroad. */
export function phoneTelUrl(value: string | null | undefined): string | null {
  const e164 = normalizePhone(value);
  const fallback = value?.replace(/[^\d+]/g, '');
  const target = e164 ?? fallback;
  return target ? `tel:${target}` : null;
}

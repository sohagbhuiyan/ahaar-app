/**
 * "What is at this pin?" — one answer for GPS, the map and search.
 *
 * The Ahaar API answers first: it holds the Google key and writes the address
 * its country's way, exactly as the website and admin see it. When the API
 * can't be reached, or knows only the country, the device's own geocoder fills
 * in what it can. Either way the pin itself is never thrown away.
 */
import type * as LocationTypes from 'expo-location';
import { Location } from './expoLocation';

import { getServiceArea, reverseGeocode } from '../api/endpoints/geo';
import { uuidV4 } from '../id';
import type { GeoPlace, LocationSource } from '../api/types/geo';
import {
  composeAddress,
  draftFromGeocode,
  draftFromPlace,
  type AddressDraft,
  type Coordinates,
} from './address';
import { countryRules, detectCountry, isSupportedCountry } from './countries';

export interface PlaceLookup {
  draft: AddressDraft;
  /** Whether Ahaar delivers here, as the server says. */
  supported: boolean;
  /** Why not, in the customer's words. */
  message?: string | null;
  /** ISO alpha-2 of the pin, when known. */
  country: string | null;
  countryName: string | null;
  /** A street or a city was found — otherwise the customer types the rest. */
  found: boolean;
  formatted: string;
}

/**
 * The admin decides which cities and districts are served, so the server is
 * asked. A country Ahaar never serves needs no call; when the server cannot
 * answer, the customer is not blocked here — saving and ordering ask again.
 */
async function withServiceArea(lookup: PlaceLookup, signal?: AbortSignal): Promise<PlaceLookup> {
  const { lat, lng } = lookup.draft;
  if (lookup.country && !isSupportedCountry(lookup.country)) return { ...lookup, supported: false };
  if (lat == null || lng == null) return lookup;
  const area = await getServiceArea(lat, lng, signal);
  return area ? { ...lookup, supported: area.supported, message: area.message ?? null } : lookup;
}

/** A place the API already resolved — a search pick — as a lookup. */
export function lookupFromPlace(
  place: GeoPlace,
  source: LocationSource,
  { signal }: { signal?: AbortSignal } = {},
): Promise<PlaceLookup> {
  return withServiceArea(fromPlace(place, source), signal);
}

function fromPlace(place: GeoPlace, source: LocationSource): PlaceLookup {
  const draft = draftFromPlace(place, source);
  return {
    draft,
    supported: true,
    country: place.country_code,
    countryName: place.country_name ?? (isSupportedCountry(place.country_code) ? countryRules(place.country_code).name : null),
    found: Boolean(place.line1 || place.city),
    formatted: place.formatted || composeAddress(draft),
  };
}

export async function lookupPlace(
  coords: Coordinates,
  source: LocationSource,
  { signal }: { signal?: AbortSignal } = {},
): Promise<PlaceLookup> {
  let api: GeoPlace | null = null;
  try {
    api = await reverseGeocode(coords.latitude, coords.longitude, { signal });
    if (api.line1 || api.city) return await lookupFromPlace(api, source, { signal });
  } catch {
    // Offline, or the API is down — the device geocoder below still knows a lot.
  }
  if (signal?.aborted) throw new Error('aborted');

  let geocoded: LocationTypes.LocationGeocodedAddress | null = null;
  try {
    const results = await Location.reverseGeocodeAsync(coords);
    geocoded = results[0] ?? null;
  } catch {
    geocoded = null;
  }

  // Nothing better from the device: keep the API's answer, country and all.
  if (!geocoded && api) return lookupFromPlace(api, source, { signal });

  const draft = { ...draftFromGeocode(coords, geocoded), location_source: source };
  const iso = geocoded?.isoCountryCode?.toUpperCase() ?? null;
  const country = iso ?? detectCountry(coords.latitude, coords.longitude);

  return withServiceArea(
    {
      draft,
      supported: true,
      country,
      countryName: isSupportedCountry(country) ? countryRules(country).name : null,
      found: Boolean(geocoded),
      formatted: composeAddress(draft),
    },
    signal,
  );
}

/** A UUID v4 grouping one search with the result it ends in — Google bills them as one. */
export function newSearchSession(): string {
  return uuidV4();
}

/**
 * `expo-location`, loaded on first use instead of at import.
 *
 * The library calls `requireNativeModule('ExpoLocation')` when it is
 * imported, which throws in a binary without its native half (a development
 * build made before it was added). Imported at module scope from the
 * location pill's lookup, that would crash the app at start; loaded here, it
 * only fails the one call that needs GPS, which every caller already handles
 * as "no position".
 */
type LocationLib = typeof import('expo-location');

let lib: LocationLib | null = null;
let missing = false;

/** The library, or null when this binary lacks the native module. */
export function loadLocation(): LocationLib | null {
  if (lib || missing) return lib;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    lib = require('expo-location') as LocationLib;
  } catch {
    missing = true;
  }
  return lib;
}

/** This binary can use device location at all. */
export function locationAvailable(): boolean {
  return loadLocation() !== null;
}

/**
 * The library's API, resolved per access. In a binary without the module
 * every member is a function returning a rejected promise (every expo-location
 * call the app makes is async and already handles failure), so nothing
 * throws synchronously and nothing crashes at load.
 */
export const Location: LocationLib = new Proxy({} as LocationLib, {
  get(_target, key) {
    const loaded = loadLocation();
    if (loaded) return loaded[key as keyof LocationLib];
    return () => Promise.reject(new Error('expo-location is not available in this build'));
  },
});

/**
 * Whether this installed binary can draw a native map, and the map/WebView
 * libraries loaded only once we know it can.
 *
 * Two ways a native map kills the app before any React error boundary can
 * help, both on development clients built before a dependency was added:
 *
 *  1. `react-native-maps` and `react-native-webview` call
 *     `TurboModuleRegistry.getEnforcing(...)` when they are *imported*. A
 *     binary without their native half throws at module load, so a plain
 *     top-level `import` crashes the screen (or the app, if the route is
 *     evaluated at start). They are required lazily here instead, after a
 *     non-throwing `TurboModuleRegistry.get` check.
 *  2. Android's Google Maps SDK throws `IllegalStateException: API key not
 *     found` on the UI thread when a MapView mounts in a build without
 *     `com.google.android.geo.API_KEY`. So Android mounts a Google map only
 *     when the binary itself says it was built with the key.
 *
 * The key flag comes from the manifest embedded in the APK
 * (`ExponentConstants.manifest`, written by expo-constants' Gradle task on
 * every build, from the same env the react-native-maps config plugin uses),
 * not from `Constants.expoConfig`: in a dev client that one is what Metro
 * serves from the current `.env.local`, and can say "key present" for an APK
 * built without one. Same approach as the rider app's `binaryHasGoogleMapsKey`.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform, TurboModuleRegistry } from 'react-native';

type MapsLib = typeof import('react-native-maps');
type WebViewLib = typeof import('react-native-webview');

/** `extra` of the app config baked into this binary, or null when unreadable. */
export function embeddedExtra(): Record<string, unknown> | null {
  try {
    const raw = requireOptionalNativeModule<{ manifest?: string | object }>('ExponentConstants')?.manifest;
    const embedded = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const extra = (embedded as { extra?: unknown } | undefined)?.extra;
    return extra && typeof extra === 'object' ? (extra as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * The installed Android binary has a Google Maps key (`extra.googleMapsAndroid`,
 * set by `app.config.ts`). APKs built before the flag existed count as "no key".
 */
export function binaryHasGoogleMapsKey(extra: Record<string, unknown> | null = embeddedExtra()): boolean {
  return extra?.googleMapsAndroid === true;
}

function linked(name: string): boolean {
  try {
    return TurboModuleRegistry.get(name) != null;
  } catch {
    return false;
  }
}

/** The binary contains react-native-maps' native module. */
export function nativeMapsLinked(): boolean {
  return linked('RNMapsAirModule');
}

/** The binary contains react-native-webview's native module (the OpenStreetMap fallback). */
export function webViewLinked(): boolean {
  return linked('RNCWebViewModule');
}

/**
 * The decision itself, pure so it is tested without a device: iOS draws Apple
 * Maps (no key needed); Android draws Google Maps only with a key in the
 * binary; anything else never mounts a native map.
 */
export function canUseNativeMap(os: string, mapsLinked: boolean, androidKeyInBinary: boolean): boolean {
  if (!mapsLinked) return false;
  if (os === 'ios') return true;
  if (os === 'android') return androidKeyInBinary;
  return false;
}

let nativeDecision: boolean | null = null;

/** Mount a native map (else the OpenStreetMap WebView). Decided once per launch. */
export function usesNativeMap(): boolean {
  nativeDecision ??= canUseNativeMap(
    Platform.OS,
    nativeMapsLinked(),
    Platform.OS === 'android' && binaryHasGoogleMapsKey(),
  );
  return nativeDecision;
}

let mapsLib: MapsLib | null = null;
let webViewLib: WebViewLib | null = null;

/** react-native-maps, loaded on first use. Call only when `usesNativeMap()`. */
export function loadMaps(): MapsLib {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  mapsLib ??= require('react-native-maps') as MapsLib;
  return mapsLib;
}

/** react-native-webview, loaded on first use; null when the binary lacks it. */
export function loadWebView(): WebViewLib | null {
  if (webViewLib) return webViewLib;
  if (!webViewLinked()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    webViewLib = require('react-native-webview') as WebViewLib;
  } catch {
    return null;
  }
  return webViewLib;
}

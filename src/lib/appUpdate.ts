/** Deciding whether to ask for an update, and opening the Play Store. */
import { Linking } from 'react-native';

const PACKAGE = 'store.ahaar';
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export interface AppUpdateInfo {
  /** "1.2.0". Null = ask nobody to update. */
  latest_version: string | null;
  /** The app can't be used until it is updated. */
  required: boolean;
}

/**
 * The server's answer, or an error when it is anything else (a host's HTML
 * page, a number, half an object): an answer we can't read counts as a failed
 * check, and a failed check stops nobody.
 */
export function parseAppUpdate(payload: unknown): AppUpdateInfo {
  const data = (payload as { data?: Partial<AppUpdateInfo> } | null | undefined)?.data;
  const version = data?.latest_version;
  const readable = version === null || (typeof version === 'string' && VERSION.test(version));
  if (!data || !readable || typeof data.required !== 'boolean') {
    throw new Error('Unreadable app update answer');
  }
  return { latest_version: version, required: data.required };
}

/** Is `installed` older than `latest`? Number by number, so 1.10.0 is newer than 1.9.0. */
export function isOlderVersion(installed: string, latest: string): boolean {
  const a = installed.split('.').map(Number);
  const b = latest.split('.').map(Number);
  // An unreadable version is never a reason to stop anyone.
  if ([...a, ...b].some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return false;
}

/** What "Later" remembers: this version, on this day of the phone's calendar. */
export function laterKey(version: string, at: number): string {
  return `${version}|${new Date(at).toDateString()}`;
}

/** AHAAR in the Play Store app, or its web page where there is none. False = neither opened. */
export async function openPlayStore(): Promise<boolean> {
  for (const url of [`market://details?id=${PACKAGE}`, `https://play.google.com/store/apps/details?id=${PACKAGE}`]) {
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      // Try the next one.
    }
  }
  return false;
}

import * as WebBrowser from 'expo-web-browser';

import { colors } from './theme';

/**
 * The website hosts every customer policy (Terms, Privacy, Refund, …) in
 * English, Bangla and Arabic. The app links to those pages instead of
 * shipping its own copy, so both always show the same, current text.
 */
export const WEBSITE_URL = process.env.EXPO_PUBLIC_WEBSITE_URL ?? 'https://www.ahaar.store';

/** Customer policies, in the website footer's order. `key` names the label under `profile.legal`. */
export const POLICY_LINKS = [
  { key: 'terms', path: '/terms' },
  { key: 'privacy', path: '/privacy' },
  { key: 'refund', path: '/refund-policy' },
  { key: 'cancellation', path: '/cancellation-policy' },
  { key: 'subscription', path: '/subscription-policy' },
  { key: 'cookies', path: '/cookies' },
  { key: 'deleteAccount', path: '/delete-account' },
] as const;

export type PolicyKey = (typeof POLICY_LINKS)[number]['key'];

export function policyUrl(locale: string, path: string): string {
  return `${WEBSITE_URL}/${locale}${path}`;
}

/** Opens a policy page in the in-app browser, in the app's language. */
export async function openPolicy(locale: string, path: string): Promise<void> {
  await WebBrowser.openBrowserAsync(policyUrl(locale, path), {
    toolbarColor: colors.surface.DEFAULT,
    controlsColor: colors.brand[500],
    dismissButtonStyle: 'close',
    enableBarCollapsing: true,
  });
}

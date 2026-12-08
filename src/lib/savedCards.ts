/**
 * Pure rules for the saved-card picker. No React, no network: these decide what
 * the picker shows and what happens after the customer chooses.
 */
import type { SavedCard } from './api/endpoints/savedCards';

/**
 * What the customer chose in the picker.
 *  - `new`: pay on the hosted card page; `save` keeps the card if Moyasar confirms.
 *  - `charged`: the API has already charged the saved card; `transactionUrl` is
 *    the bank's confirmation page when one is needed.
 */
export type CardOutcome =
  | { kind: 'new'; save: boolean }
  | { kind: 'charged'; transactionUrl: string | null };

export type CardNext =
  | { action: 'hosted'; save: boolean }
  | { action: 'challenge'; url: string }
  | { action: 'done' };

/** What to do once the picker has resolved. */
export function nextAfterChoice(outcome: CardOutcome): CardNext {
  if (outcome.kind === 'new') return { action: 'hosted', save: outcome.save };
  if (outcome.transactionUrl) return { action: 'challenge', url: outcome.transactionUrl };
  return { action: 'done' };
}

/** The card that is pre-selected: the default if it can still be charged, else the first usable one. */
export function preselectedCard(cards: SavedCard[]): SavedCard | null {
  const usable = cards.filter((c) => !c.expired);
  return usable.find((c) => c.is_default) ?? usable[0] ?? null;
}

/** Brand as shown to the customer: `mada` → `Mada`. Unknown brands read as "Card". */
export function brandLabel(brand: string | null): string {
  if (!brand) return 'Card';
  return brand.charAt(0).toUpperCase() + brand.slice(1).toLowerCase();
}

/** `MM/YY` for the expiry line. */
export function expiryLabel(card: Pick<SavedCard, 'expiry_month' | 'expiry_year'>): string {
  const month = String(card.expiry_month).padStart(2, '0');
  const year = String(card.expiry_year % 100).padStart(2, '0');
  return `${month}/${year}`;
}

/** The CVC field takes digits only, up to four. */
export function cleanCvc(value: string): string {
  return value.replace(/\D/g, '').slice(0, 4);
}

/**
 * The user's pay-link URL with the save choice added, so the hosted page starts
 * with "Save this card" ticked. The API ignores it; the hosted page reads it.
 */
export function withSaveFlag(url: string, save: boolean): string {
  if (!save) return url;
  return `${url}${url.includes('?') ? '&' : '?'}save=1`;
}

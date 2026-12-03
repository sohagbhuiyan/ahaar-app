/**
 * Plan renewal ("pay to continue") — the pure parts, tested without a device.
 *
 * Every date comes from the server (`renewal.opens_on`, `proposed_start`,
 * `deadline_at`): the app decides only *when to offer* renewing, never when
 * the next cycle starts.
 */
import { normalizeSubscription } from './api/normalize';
import { isApiError } from './api/types/common';
import type { Subscription } from './api/types/subscription';

type Raw = Record<string, unknown>;

/**
 * Whether a plan's card offers renewing today: a running plan from `opens_on`
 * (3 days before its end), an ended one (completed or cancelled) always, as
 * "Restart". Never while a next cycle exists, and never when the server says
 * it can't be renewed.
 */
export function showsRenewPrompt(
  sub: Pick<Subscription, 'status' | 'renewal' | 'next_cycle'>,
  today: string,
): boolean {
  const r = sub.renewal;
  if (!r || !r.can_renew || sub.next_cycle) return false;
  if (sub.status === 'completed' || sub.status === 'cancelled') return true;
  return !!r.opens_on && today >= r.opens_on;
}

/** An ended plan is restarted (with a start date to pick), a running one renewed. */
export function isRestart(sub: Pick<Subscription, 'status'>): boolean {
  return sub.status === 'completed' || sub.status === 'cancelled';
}

export interface RenewalRefusal {
  code: string | null;
  message: string | null;
  /** On `renewal_exists`: the renewal already open (the double-renewal lock). */
  renewal: Subscription | null;
}

/** A refused renew, as the screen needs it. */
export function renewalRefusal(error: unknown): RenewalRefusal {
  if (!isApiError(error)) return { code: null, message: null, renewal: null };
  const d = (error.details ?? {}) as Raw;
  return {
    code: typeof d.code === 'string' ? d.code : null,
    message: error.message || null,
    renewal: d.renewal && typeof d.renewal === 'object' ? normalizeSubscription(d.renewal as Raw) : null,
  };
}

const BLOCKED = ['not_started', 'never_started', 'superseded', 'plan_unavailable'] as const;
export type BlockedKey = (typeof BLOCKED)[number] | 'other';

/** The translation key for why a plan can't be renewed. */
export function blockedKey(reason: string | null): BlockedKey {
  return (BLOCKED as readonly string[]).includes(reason ?? '') ? (reason as BlockedKey) : 'other';
}

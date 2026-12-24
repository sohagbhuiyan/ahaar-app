/**
 * What the compact subscription card on Home says: where the customer is in
 * their plan, what arrives next, and the one thing worth knowing right now.
 *
 * Pure, and built only from what Home already fetches — the subscription list
 * and the (shared, cached) delivery list — so the card costs no request.
 */
import type { Delivery, DeliveryStatus, Subscription } from './api/types/subscription';

/** Deliveries still on their way (not yet delivered, paused or skipped). */
const UPCOMING: ReadonlySet<DeliveryStatus> = new Set<DeliveryStatus>([
  'scheduled',
  'locked',
  'packed',
  'out_for_delivery',
]);

/** Days that never become a meal: they are not part of the "meals" total. */
const NOT_SERVED: ReadonlySet<DeliveryStatus> = new Set<DeliveryStatus>(['paused', 'skipped']);

export interface SubscriptionProgress {
  /** 1-based day of the plan, clamped to [1, totalDays]. */
  day: number;
  totalDays: number;
  /** Plan days after today. 0 on the last day. */
  daysLeft: number;
  /** Null until the delivery list has loaded (or when it has nothing). */
  mealsDelivered: number | null;
  mealsTotal: number | null;
  /** The next delivery still to come, today included. */
  nextDelivery: Delivery | null;
}

/** Inclusive day count between two YYYY-MM-DD dates; UTC so no timezone drift. */
export function daySpan(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.floor((end - start) / 86_400_000) + 1;
}

/** YYYY-MM-DD plus `days`. */
export function addDays(iso: string, days: number): string {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

function byDateThenTime(a: Delivery, b: Delivery): number {
  return (
    a.delivery_date.localeCompare(b.delivery_date) ||
    (a.slot?.start_time ?? '99:99').localeCompare(b.slot?.start_time ?? '99:99')
  );
}

export function subscriptionProgress(
  subscription: Pick<Subscription, 'start_date' | 'end_date'> &
    Partial<Pick<Subscription, 'delivery_dates'>>,
  deliveries: Delivery[] | undefined,
  today: string,
): SubscriptionProgress {
  // Picked dates can have gaps, so they are counted; otherwise it runs daily.
  // Paused days are made up for after the last one, so later dates come from
  // the deliveries once those are known.
  const picked = subscription.delivery_dates
    ? [
        ...new Set(
          deliveries && deliveries.length > 0
            ? deliveries.filter((d) => !NOT_SERVED.has(d.status)).map((d) => d.delivery_date)
            : subscription.delivery_dates,
        ),
      ]
    : null;
  const totalDays =
    picked?.length ?? Math.max(daySpan(subscription.start_date, subscription.end_date), 0);
  const elapsed =
    picked?.filter((date) => date <= today).length ?? daySpan(subscription.start_date, today);
  const day = Math.min(Math.max(elapsed, 1), Math.max(totalDays, 1));

  const served = (deliveries ?? []).filter((d) => !NOT_SERVED.has(d.status));
  const known = deliveries !== undefined && served.length > 0;

  const nextDelivery =
    (deliveries ?? [])
      .filter((d) => d.delivery_date >= today && UPCOMING.has(d.status))
      .sort(byDateThenTime)[0] ?? null;

  return {
    day,
    totalDays,
    daysLeft: Math.max(0, totalDays - day),
    mealsDelivered: known ? served.filter((d) => d.status === 'delivered').length : null,
    mealsTotal: known ? served.length : null,
    nextDelivery,
  };
}

export type SubscriptionHint =
  | { kind: 'paused' }
  | { kind: 'renewSoon'; daysLeft: number }
  | { kind: 'changeTomorrow'; cutoffAt: string }
  | { kind: 'swapAvailable' }
  | null;

/**
 * The one hint worth a line on the card, most urgent first:
 *
 *  1. paused — nothing is coming until they resume;
 *  2. renew soon — two plan days or fewer left, while it is running;
 *  3. tomorrow's meal can still be changed — with the cutoff to beat;
 *  4. a swap is available on an upcoming meal;
 *  otherwise nothing (no hint beats a filler line).
 *
 * `before_cutoff` and `can_swap` are server-decided; this only reads them, and
 * re-checks the cutoff against `now` so a card left open past it stops saying so.
 */
export function pickSubscriptionHint(args: {
  subscription: Pick<Subscription, 'status'>;
  progress: Pick<SubscriptionProgress, 'daysLeft' | 'totalDays'>;
  deliveries: Delivery[] | undefined;
  today: string;
  now?: Date;
}): SubscriptionHint {
  const { subscription, progress, deliveries = [], today, now = new Date() } = args;

  if (subscription.status === 'paused') return { kind: 'paused' };

  if (subscription.status === 'active' && progress.totalDays > 0 && progress.daysLeft <= 2) {
    return { kind: 'renewSoon', daysLeft: progress.daysLeft };
  }

  const tomorrow = addDays(today, 1);
  const changeable = deliveries
    .filter((d) => d.delivery_date === tomorrow && d.before_cutoff && UPCOMING.has(d.status))
    .filter((d) => {
      const cutoff = Date.parse(d.cutoff_at);
      return Number.isNaN(cutoff) || cutoff > now.getTime();
    })
    .sort((a, b) => a.cutoff_at.localeCompare(b.cutoff_at))[0];
  if (changeable) return { kind: 'changeTomorrow', cutoffAt: changeable.cutoff_at };

  const swappable = deliveries.some(
    (d) => d.delivery_date >= today && UPCOMING.has(d.status) && d.can_swap,
  );
  if (swappable) return { kind: 'swapAvailable' };

  return null;
}

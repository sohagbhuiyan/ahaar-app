/**
 * What the API answers when something is bought.
 *
 * Cash and bKash/Nagad buy at once and return the thing bought. Card buys nothing
 * yet: the order or plan is created only once Moyasar confirms the payment, so the
 * answer is `{ checkout, payment }` and the client sends the customer to the
 * gateway at `checkout_url`.
 */
import { normalizeOrder } from './normalize';
import type { Order } from './types/order';

type Raw = Record<string, unknown>;

export type Placement =
  | { kind: 'order'; order: Order }
  | { kind: 'checkout'; checkoutUrl: string };

/** The gateway link of a card purchase, or null when the purchase was made at once. `body` is the envelope's `data`. */
export function checkoutUrlOf(body: Raw): string | null {
  if (!body.checkout) return null;
  const payment = body.payment as { checkout_url?: string | null } | undefined;
  if (!payment?.checkout_url) throw new Error('Online checkout did not return a payment link');
  return payment.checkout_url;
}

/** `body` is the envelope's `data`. */
export function parsePlacement(body: Raw): Placement {
  const checkoutUrl = checkoutUrlOf(body);
  if (checkoutUrl) return { kind: 'checkout', checkoutUrl };
  return { kind: 'order', order: normalizeOrder(((body.order as Raw | undefined) ?? body) as Raw) };
}

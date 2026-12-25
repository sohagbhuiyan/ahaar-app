/**
 * Orders and payments.
 *
 * "Extra order" covers everything bought outside the subscription's included
 * meals — it is always payable. Three kinds exist, all through `/orders`:
 *   - `extra`   → items added onto an existing subscription delivery
 *   - `guest`   → the delivery's own items ×N guest portions
 *   - `instant` → standalone, no subscription (walk-in / one-off)
 *
 * Mirrors `OrderResource`, `OrderItemResource` and `PaymentResource`.
 */
import type { DeliveryAddress } from './catalog';
import type { PackageLineInput } from './package';

export type OrderType = 'extra' | 'guest' | 'instant';

/**
 * The payment methods an order may be created with.
 *
 * `cash` is settled at the door and has no checkout page — see
 * `lib/payments.ts`. It is accepted on all three order types but **not** on a
 * subscription, which the API bills up front; `CreateSubscriptionPayload`
 * therefore keeps its own narrower union.
 *
 * `test` only resolves in the API's local/testing environments.
 */
export type PaymentGateway = 'test' | 'mollie' | 'stripe' | 'moyasar' | 'cash' | 'manual';

/**
 * bKash / Nagad (`manual`) while unpaid: who to WhatsApp and what to say.
 * `amount` is the SAR string the API recorded; past `expires_at` an unpaid
 * order is cancelled. Null on every other payment and once this one settles.
 */
export interface ManualPaymentInfo {
  label: string;
  reference: string;
  amount: string;
  currency: string;
  whatsapp_number: string | null;
  whatsapp_url: string | null;
  message: string;
  expires_at: string | null;
}

/**
 * The order's money/lifecycle field. `dispatched` is set when a rider picks an
 * instant order up at the kitchen; where the food *is* lives in
 * `delivery_status`.
 */
export type OrderStatus = 'pending' | 'confirmed' | 'dispatched' | 'cancelled' | 'delivered';

/**
 * Where an instant order's delivery leg is (`orders.delivery_status`). Null on
 * pending orders and on extra/guest orders, which ride along with a
 * subscription delivery.
 */
export type OrderDeliveryStatus =
  | 'searching_rider'
  | 'assigned'
  | 'accepted'
  | 'heading_to_pickup'
  | 'picked_up'
  | 'on_the_way'
  | 'delivered'
  | 'failed'
  | 'cancelled';

export type PaymentStatus =
  | 'pending'
  | 'succeeded'
  | 'failed'
  | 'refunded'
  | 'partially_refunded';

/** `App\Http\Resources\Customer\PaymentResource` */
export interface Payment {
  id: number;
  amount: number;
  currency: string;
  status: PaymentStatus;
  /** Widened to `string`: the API may add gateways the app does not know. */
  gateway: PaymentGateway | (string & {});
  /**
   * Hand the user here while `status === 'pending'`.
   *
   * Always `null` for `cash`, which has nowhere to send them — that null is
   * what stops a "Pay now" button appearing on a cash order.
   */
  checkout_url: string | null;
  paid_at: string | null;
  created_at: string;
  /** bKash / Nagad hand-off while unpaid (see `ManualPaymentInfo`). */
  manual?: ManualPaymentInfo | null;
  /**
   * A failed card payment whose order or plan still awaits the money: the
   * customer may start a new attempt (`POST /payments/{id}/retry`). Only ever
   * true for a failed Moyasar payment.
   */
  can_retry: boolean;
  /** While pending: the outcome of the latest card attempt (`failed` after a decline). */
  last_attempt?: string | null;
  /** The card was closed because its order was cancelled to pay another way. */
  cancelled?: boolean;
  /** Paid after its order was cancelled: held for a refund, never fulfilled. */
  refund_pending?: boolean;
}

/**
 * `App\Http\Resources\Customer\OrderItemResource`
 *
 * A line is either a dish or a bundle, never both — `kind` says which, so no
 * caller has to null-check two ids to print one label. A bundle stays whole
 * here so its price is charged once; it is only exploded into component dishes
 * on the delivery the kitchen packs.
 */
export interface OrderItem {
  id: number;
  kind: 'item' | 'package';
  /** What to print on the line, whichever kind it is. */
  name: string;
  menu_item_id: number | null;
  menu_item?: { id: number; name: string; slug: string; image_url: string | null };
  package_id: number | null;
  package?: { id: number; name: string; slug: string; image_url: string | null };
  quantity: number;
  unit_price: number;
  /** VAT percentage, e.g. 9.00. */
  tax_rate: number;
  subtotal: number;
}

/** `App\Http\Resources\Customer\OrderResource` */
export interface Order {
  id: number;
  /** YYMMDD-NNN — the number people read (e.g. 261201-001). Use orderRef(). */
  order_number: string | null;
  type: OrderType;
  subscription_id: number | null;
  daily_delivery_id: number | null;
  /** YYYY-MM-DD */
  delivery_date: string;
  /** Null for a menu-item (ASAP) order: no meal time. */
  slot_id: number | null;
  address_id: number | null;
  /** Where it goes, frozen when the order was placed. Null on older orders. */
  delivery_address: DeliveryAddress | null;
  subtotal: number;
  /** Part of total_amount (total = subtotal + delivery_fee + payment_fee); 0 when free. */
  delivery_fee: number;
  /** The card processing fee charged once on an order paid by card; 0 for cash / bKash. */
  payment_fee?: number;
  /** The customer's note for the kitchen / rider, if any. */
  notes: string | null;
  tax_amount: number;
  /** VAT percentage; null on older orders. */
  tax_rate?: number | null;
  /** False: `tax_amount` was added on top of the prices. */
  tax_included?: boolean;
  total_amount: number;
  currency: string;
  status: OrderStatus;
  /** Instant orders only; see `OrderDeliveryStatus`. */
  delivery_status: OrderDeliveryStatus | null;
  /** A rider is on the move (heading to pickup / picked up / on the way). */
  is_trackable: boolean;
  /**
   * Server-decided: false once the food has left the kitchen (or the order is
   * finished). The cancel button follows this, never a client re-derivation.
   */
  can_cancel: boolean;
  guests_count: number | null;
  confirmed_at: string | null;
  picked_up_at: string | null;
  /** The rider pressed "I've arrived" at the door. */
  arrived_at?: string | null;
  /** Cash to have ready at the door; null when paid online or already collected. */
  cash_due?: number | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  items?: OrderItem[];
  payment?: Payment;
  created_at: string;
}

/** A line on any order-creation payload. */
export interface OrderLineInput {
  menu_item_id: number;
  /** 1-20, enforced server-side. */
  quantity: number;
}

/**
 * POST /orders/extra — attaches to an existing delivery, before its cutoff.
 *
 * A basket holds two kinds of line and needs at least one of either: single
 * dishes (`items`) and bundles (`packages`). Neither is required on its own,
 * which is why both are optional here and the API rejects an empty basket.
 */
export interface CreateExtraOrderPayload {
  daily_delivery_id: number;
  items?: OrderLineInput[];
  packages?: PackageLineInput[];
  gateway?: PaymentGateway;
}

/** POST /orders/guest — mirrors the delivery's items ×`guests_count` (1-10). */
export interface CreateGuestOrderPayload {
  daily_delivery_id: number;
  guests_count: number;
  gateway?: PaymentGateway;
}

/**
 * POST /orders/instant — standalone and ASAP: no date or meal time, just
 * the address. Takes dishes, bundles, or both; at least one line of either kind.
 */
export interface CreateInstantOrderPayload {
  address_id?: number | null;
  items?: OrderLineInput[];
  packages?: PackageLineInput[];
  gateway?: PaymentGateway;
}

export interface OrderFilters {
  type?: OrderType;
  status?: OrderStatus;
  page?: number;
}

/**
 * Subscriptions, their day-by-day deliveries, and entitlement quota.
 *
 * Mirrors `SubscriptionResource`, `DailyDeliveryResource`,
 * `DailyDeliveryItemResource` and `SubscriptionQuotaResource`.
 */
import type { DeliveryAddress, DeliverySlot, Plan } from './catalog';
import type { BoxSelection, PlanChoiceInput } from './builder';
import type { Payment } from './order';
import type { Pricing } from './pricing';
import type { SwapBlockedReason } from './swap';

/**
 * `scheduled`: a paid renewal waiting behind the cycle it continues (it
 * starts the day after that one ends). `completed`: ran its full length.
 */
export type SubscriptionStatus =
  | 'pending'
  | 'scheduled'
  | 'active'
  | 'paused'
  | 'completed'
  | 'cancelled';

/** A meal of a subscription, with where it is delivered. */
export interface SubscriptionSlot extends DeliverySlot {
  address_id: number | null;
  delivery_address: DeliveryAddress | null;
}

/** The meal box on a scheduled meal, with what is really on the plate. */
export interface ServedBox {
  id: number;
  name: string;
  image_url: string | null;
  items: { menu_item_id: number | null; name: string; image_url: string | null; quantity: number }[];
}

/** Whether a scheduled meal may trade places with another day. Server-decided. */
export interface MealSwapState {
  /** Null on an older plan, whose meals are single dishes. */
  box: ServedBox | null;
  can_swap: boolean;
  swap_blocked_reason: SwapBlockedReason | null;
  swap_blocked_message: string | null;
  was_swapped: boolean;
  /** The box the plan first put here. */
  swapped_from: string | null;
  /** Another box of the same day's menu can still be taken. Server-decided. */
  can_change?: boolean;
  /** The customer already did. */
  was_changed?: boolean;
}

/** `App\Http\Resources\Customer\SubscriptionResource` */
export interface Subscription {
  id: number;
  /** YYMMDD-NNN — the number people read (e.g. 261201-001). Use orderRef(). */
  order_number: string | null;
  /** Only present when eager-loaded (show/store do; index does too). */
  plan?: Plan;
  address_id: number | null;
  /** Where it is delivered, frozen at purchase. Null on older subscriptions. */
  delivery_address: DeliveryAddress | null;
  /**
   * Every meal this subscription delivers each day, in time-of-day order.
   *
   * The plan's flat price buys the whole board its weekly menu defines, so this
   * is a list, not a choice — and it is frozen at purchase, so a plan gaining a
   * breakfast next month does not widen what an existing subscriber paid for.
   */
  slots: SubscriptionSlot[];
  subscription_type: string | null;
  /** The days picked at purchase (YYYY-MM-DD); null when it runs every day. */
  delivery_dates: string[] | null;
  avoid_allergens: string[];
  status: SubscriptionStatus;
  /** YYYY-MM-DD */
  start_date: string;
  /** YYYY-MM-DD — moves later each time a day is paused. */
  end_date: string;
  /** YYYY-MM-DD — the end date before any pauses. */
  original_end_date: string;
  /** The plan's own price, without the card fee. */
  price_paid: number;
  /** Charged on top of `price_paid` when paid by card; 0 otherwise. */
  payment_fee: number;
  delivery_fee?: number;
  tax_amount?: number;
  /** Null on older plans. */
  tax_rate?: number | null;
  tax_included?: boolean;
  /** Everything the plan cost; missing from an older API. */
  total_amount?: number | null;
  activated_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  payment?: Payment;
  /** Bought with cash on delivery and not accepted by AHAAR yet. */
  awaiting_acceptance: boolean;
  /** Cash to have ready for the driver; null when nothing is due. */
  cash_to_collect: number | null;
  /** The cycle this one renews (cycles are linked). */
  renewed_from_id: number | null;
  /** The queued or unpaid cycle after this one, if any. */
  next_cycle: NextCycle | null;
  /** Renew / restart availability; null while this cycle itself hasn't started. */
  renewal: RenewalSummary | null;
}

/**
 * Whether and from when a plan can be renewed (or restarted once it ended).
 * Every date is the server's: the app shows them, never computes them.
 */
export interface RenewalSummary {
  /** Running plan: the day the renew prompt opens (3 days before the end). Null once ended. */
  opens_on: string | null;
  /** First day the next cycle can start (all of its meals still open). */
  proposed_start: string | null;
  /** When that first meal closes: pay before this. ISO-8601 with offset. */
  deadline_at: string | null;
  can_renew: boolean;
  /** not_started | never_started | renewal_exists | superseded | plan_unavailable */
  blocked_reason: string | null;
}

/** The cycle after this one: queued (paid) or waiting for payment. */
export interface NextCycle {
  id: number;
  order_number: string | null;
  status: SubscriptionStatus;
  plan: { id: number; name: string; duration_days: number } | null;
  start_date: string;
  end_date: string;
  price_paid: number;
  payment?: Payment;
  awaiting_acceptance: boolean;
  cash_to_collect: number | null;
}

/** One plan on sale, as the renew screen offers it. */
export interface RenewalPlanOption {
  id: number;
  name: string;
  duration_days: number;
  price: number;
  is_current: boolean;
  /** The customer's own subscription, not one of the admin's plans. */
  is_custom?: boolean;
}

export interface RenewalMeal {
  id: number;
  name: string;
  start_time: string | null;
  end_time: string | null;
  address_id: number | null;
}

export interface MealAddressRow {
  slot_id: number;
  address_id: number;
}

/** GET /subscriptions/{id}/renewal — everything the renew screen needs. */
export interface RenewalContext {
  subscription_id: number;
  can_renew: boolean;
  blocked_reason: string | null;
  /** The plan has ended (completed or cancelled): restarting, with a start date to pick. */
  restart: boolean;
  current_plan_id: number;
  current_plan_available: boolean;
  selected_plan_id: number | null;
  price: number;
  /** For the address the renewal goes to; null when it cannot be priced. */
  pricing?: Pricing | null;
  plans: RenewalPlanOption[];
  address_id: number | null;
  /** The chosen plan's meals; `address_id` is null when one goes with the rest. Empty on an older API. */
  meals: RenewalMeal[];
  proposed_start: string | null;
  proposed_end: string | null;
  deadline_at: string | null;
  opens_on: string | null;
  /** A renewal already open (waiting for payment, queued or started). */
  renewal: Subscription | null;
}

/** A paid order (extra food or guest portions) riding on a plan meal. */
export interface MealExtra {
  order_id: number;
  order_number: string | null;
  type: 'extra' | 'guest';
  status: string;
  /** paid | cash_due | cash_collected | awaiting_transfer | awaiting_payment | unpaid | refund_due | refunded */
  payment_state: string;
  total_amount: number;
  cash_to_collect: number | null;
  /** Server-decided: whether the customer may still cancel it. */
  can_cancel: boolean;
  items: { name: string; quantity: number; unit_price: number; kind: 'item' | 'package' }[];
}

/** One upcoming meal that still takes extra food. */
export interface ExtraDelivery {
  delivery_id: number;
  /** YYYY-MM-DD */
  date: string;
  slot_id: number;
  slot_name: string;
  box_name: string | null;
  cutoff_at: string | null;
  address: string | null;
  extras: MealExtra[];
}

/** GET /subscriptions/{id}/extra-options */
export interface ExtraOptions {
  can_add: boolean;
  deliveries: ExtraDelivery[];
}

/** POST /subscriptions/{id}/renew */
export interface RenewSubscriptionPayload {
  plan_id?: number;
  address_id?: number | null;
  /** Where each meal goes; left out, each keeps the address it has. */
  addresses?: MealAddressRow[];
  /** Restart only: a later first day than `proposed_start`. */
  start_date?: string;
  /** Omitted: the API's default gateway. Cash is allowed on a renewal. */
  gateway?: 'moyasar' | 'cash' | 'manual';
}

export type DeliveryStatus =
  | 'scheduled'
  | 'locked'
  | 'packed'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed_attempt'
  | 'returned'
  | 'paused'
  | 'skipped';

/** Where an item on a delivery came from. */
export type DeliveryItemSource = 'plan' | 'customization' | 'extra' | 'guest';

/** `App\Http\Resources\Customer\DailyDeliveryItemResource` */
export interface DeliveryItem {
  id: number;
  menu_item_id: number | null;
  menu_item?: { id: number; name: string; slug: string; image_url: string | null };
  category_id: number;
  /** `is_swappable: false` categories are fixed parts of the meal. */
  category?: { id: number; name: string; is_swappable: boolean };
  quantity: number;
  is_addon: boolean;
  /** An add-on that came with the plan, as opposed to one bought as an extra. */
  is_free_addon: boolean;
  is_default: boolean;
  source: DeliveryItemSource;
  /** Set when this line was materialised from a bundle the customer bought. */
  package?: { id: number; name: string } | null;
}

/**
 * `App\Http\Resources\Customer\DailyDeliveryResource`
 *
 * One row per **meal** per calendar day. A subscription covering breakfast,
 * lunch and dinner has three of these per date. The whole meal is what trades
 * places with another day, never one of its dishes.
 */
export interface Delivery extends MealSwapState {
  id: number;
  subscription_id: number;
  /** YYYY-MM-DD */
  delivery_date: string;
  slot_id: number;
  /** Eager-loaded on every customer read, so the meal can be named. */
  slot?: DeliverySlot;
  /** Copied from the subscription when the day was generated. */
  delivery_address: DeliveryAddress | null;
  status: DeliveryStatus;
  is_customized: boolean;
  /** ISO-8601 timestamp after which nothing on this delivery may change. */
  cutoff_at: string;
  /** Server-computed; the only source of truth for "can I still edit this?". */
  before_cutoff: boolean;
  /** On a car route that has left the kitchen: `GET /deliveries/{id}/tracking` is worth opening. */
  is_trackable: boolean;
  delivered_at: string | null;
  items?: DeliveryItem[];
}

/**
 * `App\Http\Resources\Customer\SubscriptionQuotaResource`
 *
 * The customer's *entitlement* quota — how many times they may receive a given
 * item in a given week of their subscription. Distinct from kitchen capacity
 * (per item, per calendar date), which the API does not expose yet.
 *
 * A meal swap never moves these numbers: both ends of an exchange sit in the
 * same week, so the week still contains the same dishes the same number of
 * times. Only pauses, extras and the plan's own defaults touch them.
 */
export interface SubscriptionQuota {
  menu_item_id: number;
  menu_item?: { id: number; name: string; slug: string };
  /** 1-based week from the subscription's start_date (days 1-7 → week 1). */
  week_number: number;
  allowed: number;
  consumed: number;
  remaining: number;
}

/**
 * POST /subscriptions
 *
 * An admin's plan (`plan_id`) or the customer's own (`custom`), on exactly the
 * chosen days, with a box for every meal of the first seven. The server checks
 * all of it again, the price included.
 */
export type CreateSubscriptionPayload = PlanChoiceInput & {
  delivery_dates: string[];
  selections: BoxSelection[];
  avoid_allergens: string[];
  address_id?: number | null;
  /** Only the meals that go somewhere else than `address_id`. */
  addresses?: { slot_id: number; address_id: number }[];
  /** The total on screen: a different one is refused with 409 `price_changed`. */
  expected_total?: number;
  /** Omitted: the API's default gateway. Cash is allowed on a plan. */
  gateway?: 'moyasar' | 'cash' | 'manual';
};

/** PATCH /subscriptions/{id}/address: one meal, or all of them without `slot_id`. */
export interface ChangeAddressPayload {
  address_id: number;
  slot_id?: number;
}

/** What an address change did: meals already being prepared keep the old one. */
export interface AddressChange {
  updated: number;
  kept: number;
}

/** POST /subscriptions/{id}/pause */
export interface PauseSubscriptionPayload {
  /** YYYY-MM-DD dates to skip; each appends a compensating day at the end. */
  dates: string[];
}

/** Query params for `GET /deliveries`. */
export interface DeliveryFilters {
  subscription_id?: number;
  /** YYYY-MM-DD */
  from?: string;
  /** YYYY-MM-DD */
  to?: string;
  slot_id?: number;
  status?: DeliveryStatus;
  page?: number;
}

/**
 * Subscriptions, their day-by-day deliveries, and entitlement quota.
 *
 * Mirrors `SubscriptionResource`, `DailyDeliveryResource`,
 * `DailyDeliveryItemResource` and `SubscriptionQuotaResource`.
 */
import type { DeliveryAddress, DeliverySlot, Plan } from './catalog';
import type { Payment } from './order';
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
   * It is also what makes swapping possible: moving tonight's fish onto today's
   * lunch needs both plates to belong to the same subscription.
   */
  slots: DeliverySlot[];
  status: SubscriptionStatus;
  /** YYYY-MM-DD */
  start_date: string;
  /** YYYY-MM-DD — moves later each time a day is paused. */
  end_date: string;
  /** YYYY-MM-DD — the end date before any pauses. */
  original_end_date: string;
  price_paid: number;
  activated_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  payment?: Payment;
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
}

/** One plan on sale, as the renew screen offers it. */
export interface RenewalPlanOption {
  id: number;
  name: string;
  duration_days: number;
  price: number;
  is_current: boolean;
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
  plans: RenewalPlanOption[];
  address_id: number | null;
  proposed_start: string | null;
  proposed_end: string | null;
  deadline_at: string | null;
  opens_on: string | null;
  /** A renewal already open (waiting for payment, queued or started). */
  renewal: Subscription | null;
}

/** POST /subscriptions/{id}/renew */
export interface RenewSubscriptionPayload {
  plan_id?: number;
  address_id?: number | null;
  /** Restart only: a later first day than `proposed_start`. */
  start_date?: string;
  /** Omitted: the default card gateway (`test` during development). Never cash. */
  gateway?: 'manual';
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

  /**
   * Swap state — all server-decided.
   *
   * A position gets exactly one exchange and is then settled for good, which is
   * what `swap_locked` records. `can_swap` already folds in the cutoff, the lock
   * and whether the category is swappable at all, so the UI must never re-derive
   * it from dates or flags of its own.
   */
  swap_locked: boolean;
  swap_locked_at: string | null;
  was_swapped: boolean;
  /** What the plan originally scheduled here, once it has been swapped away. */
  swapped_from: string | null;
  can_swap: boolean;
  swap_blocked_reason: SwapBlockedReason | null;
  swap_blocked_message: string | null;
}

/**
 * `App\Http\Resources\Customer\DailyDeliveryResource`
 *
 * One row per **meal** per calendar day. A subscription covering breakfast,
 * lunch and dinner has three of these per date — which is what makes moving
 * tonight's fish onto today's lunch a move between two plates the customer
 * already owns.
 */
export interface Delivery {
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
 * There is no meal to choose: the subscription covers every one its plan
 * serves, read from the plan's weekly menu server-side.
 */
export interface CreateSubscriptionPayload {
  plan_id: number;
  address_id?: number | null;
  /** YYYY-MM-DD — must be tomorrow or later. */
  start_date: string;
  /** Defaults server-side to `payments.default`; 'test' during development. */
  gateway?: 'test' | 'mollie' | 'stripe' | 'manual';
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

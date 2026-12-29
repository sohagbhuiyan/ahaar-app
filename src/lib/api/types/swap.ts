/**
 * Meal swapping, and the day-by-day schedule.
 *
 * A swap trades two whole meals of the same subscription: Monday's lunch box
 * goes to Thursday and Thursday's comes to Monday. Same meal of the day, both
 * before their cutoff, once per meal. Single dishes never move.
 *
 * Every rule is decided server-side. The client must not re-derive whether
 * something can be swapped from dates, cutoffs or lock flags of its own.
 *
 * Mirrors `MealSwapController` + `MealSwapService`.
 */
import type { MealBox } from './builder';
import type { DeliveryAddress, DeliverySlot } from './catalog';
import type { MealSwapState, ServedBox } from './subscription';

/** Why the server refused, as a stable code the UI can branch on. */
export type SwapBlockedReason =
  | 'past_cutoff'
  | 'already_swapped'
  | 'different_meal'
  | 'same_box'
  | 'different_week'
  | 'same_position'
  | 'not_scheduled'
  | 'whole_box_only'
  | 'no_alternatives'
  | 'not_on_menu'
  | 'no_other_box'
  | 'outside_subscription';

/** One scheduled meal, as either end of a swap. */
export interface SwapMeal {
  delivery_id: number;
  /** YYYY-MM-DD */
  delivery_date: string;
  slot_id: number | null;
  slot_name: string | null;
  box: ServedBox | null;
  /** What is on it; the only description of an older meal without a box. */
  dishes: { name: string; quantity: number }[];
}

/** A day this meal could trade with. Refused ones come too, with the reason. */
export interface SwapTarget extends SwapMeal {
  eligible: boolean;
  reason: SwapBlockedReason | null;
  message: string | null;
}

/** GET /deliveries/{id}/swap-options */
export interface DeliverySwapOptions extends SwapMeal {
  cutoff_at: string | null;
  can_swap: boolean;
  blocked_reason: SwapBlockedReason | null;
  blocked_message: string | null;
  targets: SwapTarget[];
}

/** GET /deliveries/{id}/box-options — what the kitchen cooks for this meal that day. */
export interface BoxChangeOptions {
  delivery_id: number;
  /** YYYY-MM-DD */
  delivery_date: string;
  slot_name: string | null;
  /** The box on it now. */
  box_id: number | null;
  cutoff_at: string | null;
  can_change: boolean;
  blocked_message: string | null;
  boxes: MealBox[];
  /** Boxes left out because of the customer's allergies. */
  hidden_count: number;
}

/** POST /subscriptions/{id}/swaps — exchange two meals. */
export interface ApplySwapPayload {
  from_delivery_id: number;
  to_delivery_id: number;
}

// ── The plan schedule ────────────────────────────────────────────────────────

/** A dish on a scheduled meal, as the plan view renders it. */
export interface SchedulePlate {
  id: number;
  menu_item_id: number;
  name: string | null;
  slug: string | null;
  image_url: string | null;
  category_id: number;
  category_name: string | null;
  quantity: number;
  is_addon: boolean;
  /** An add-on that came with the plan rather than being bought. */
  is_free_addon: boolean;
  source: string;
  package: { id: number; name: string } | null;
}

/** One meal on one day. */
export interface ScheduleMeal extends MealSwapState {
  delivery_id: number;
  slot: Pick<DeliverySlot, 'id' | 'name' | 'slug'> & {
    start_time: string | null;
    end_time: string | null;
  };
  status: string;
  cutoff_at: string | null;
  before_cutoff: boolean;
  is_customized: boolean;
  delivery_address: DeliveryAddress | null;
  items: SchedulePlate[];
}

export interface ScheduleDay {
  /** YYYY-MM-DD */
  date: string;
  /** ISO weekday, 1 = Monday. */
  day_number: number;
  day_name: string;
  week_number: number;
  meals: ScheduleMeal[];
}

export interface ScheduleWeek {
  week_number: number;
  starts_on: string;
  ends_on: string;
  days: ScheduleDay[];
}

/** GET /subscriptions/{id}/schedule — the whole plan as bought. */
export interface SubscriptionSchedule {
  subscription_id: number;
  start_date: string;
  end_date: string;
  weeks: ScheduleWeek[];
}

/** One entry of the customer's own swap history. */
export interface MealSwapEntry {
  id: number;
  week_number: number;
  category: string | null;
  swapped_at: string;
  moved: { dish: string | null; from: string | null; to: string | null };
  in_exchange_for: { dish: string | null; from: string | null; to: string | null };
}

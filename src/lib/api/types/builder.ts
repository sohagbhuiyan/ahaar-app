/**
 * The guided way to a subscription: the questions, the meal boxes on offer and
 * the price. All public reads; signing in is only needed to buy.
 *
 * Mirrors `SubscriptionBuilderController` (backend `docs/meal-boxes-api.md`).
 */
import type { DeliverySlot, Plan } from './catalog';
import type { Pricing } from './pricing';

/** One dish in a meal box. */
export interface MealBoxItem {
  menu_item_id: number;
  name: string;
  image_url: string | null;
  quantity: number;
  allergens: string[];
}

/** Several dishes packed as one meal. Boxes are chosen and swapped whole. */
export interface MealBox {
  id: number;
  name: string;
  description: string | null;
  image_url: string | null;
  subscription_type: string | null;
  allergens: string[];
  /** False: the kitchen has not said what is in it yet, which is not "none". */
  allergens_declared: boolean;
  items: MealBoxItem[];
}

export interface BuilderType {
  slug: string;
  name: string;
  description: string | null;
  min_items: number | null;
  max_items: number | null;
  /** Price of one day, by how many meals a day. Null = not on sale. */
  price_per_day: Record<string, number | null>;
  available: boolean;
}

/** GET /subscription-builder */
export interface BuilderOptions {
  allergens: string[];
  meals: DeliverySlot[];
  types: BuilderType[];
  days: { presets: number[]; min: number; max: number };
}

export interface MatchedPlan extends Plan {
  matches: { type: boolean; meals: boolean; days: boolean };
  /** Fits every answer. */
  is_match: boolean;
}

/** The customer's own subscription, as far as the answers allow one. */
export interface CustomOffer {
  available: boolean;
  price: number | null;
  price_per_day: number | null;
  meals: { slot_id: number; boxes: number }[];
}

/** GET /subscription-builder/matches */
export interface BuilderMatches {
  plans: MatchedPlan[];
  custom: CustomOffer | null;
}

/** The boxes cooked for a meal on an ISO weekday; null = every day. Only these can be chosen. */
export interface BoxOption {
  day_number: number | null;
  slot_id: number;
  box_ids: number[];
  /** Boxes left out because of the customer's allergies. */
  hidden_count: number;
}

/** GET /subscription-builder/boxes */
export interface BuilderBoxes {
  meals: DeliverySlot[];
  boxes: MealBox[];
  /** Empty on a plan that still has an older dish menu: nothing to choose. */
  options: BoxOption[];
  /** ISO weekdays that can be delivered: something suitable is cooked then. */
  open_weekdays?: number[];
  /** Bookable range, YYYY-MM-DD. */
  first_date: string | null;
  last_date: string | null;
}

export interface CustomPlanInput {
  type: string;
  slot_ids: number[];
  days: number;
}

/** A box for one meal on an ISO weekday; the same every week. */
export interface BoxSelection {
  weekday: number;
  slot_id: number;
  package_id: number;
}

/** What is being bought: an admin's plan, or the customer's own. */
export type PlanChoiceInput = { plan_id: number } | { custom: CustomPlanInput };

/** POST /subscription-builder/quote */
export type QuotePayload = PlanChoiceInput & {
  delivery_dates: string[];
  selections: BoxSelection[];
  avoid_allergens: string[];
  /** Where it would go, so delivery is priced for it. */
  address_id?: number;
  addresses?: { slot_id: number; address_id: number }[];
};

export interface QuoteDay {
  date: string;
  /** The ISO weekday whose choice this day serves. */
  pattern_day: number;
  is_repeat: boolean;
  meals: { slot_id: number; package_id: number | null }[];
}

/** The subscription exactly as it would be bought. The only authoritative price. */
export interface SubscriptionQuote {
  plan_id: number | null;
  plan_name: string | null;
  subscription_type: string | null;
  days: number;
  meals: DeliverySlot[];
  start_date: string;
  end_date: string;
  /** The plan itself; what goes back as `expected_total`, whatever the method. */
  price: number;
  price_per_day: number;
  /** Added once when paid by card; never for cash or bKash / Nagad. */
  card_fee?: number;
  /** `price` + `card_fee`. */
  card_total?: number;
  /** Delivery, card fee and VAT included; null where we do not deliver. */
  pricing?: Pricing | null;
  boxes: MealBox[];
  schedule: QuoteDay[];
}

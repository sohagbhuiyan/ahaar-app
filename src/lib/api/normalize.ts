/**
 * Raw API payloads â†’ the domain types in `./types`.
 *
 * There is exactly one systematic transformation: Laravel casts money columns
 * with `decimal:2`, which JSON-encodes as a **string** ("49.95"). Parsing here
 * means no component ever calls `parseFloat`, and a missing/garbage price
 * becomes 0 rather than `NaN` propagating into a total.
 *
 * Field names are otherwise left exactly as the Laravel resources emit them â€”
 * per the brief, mobile mirrors the API rather than inventing aliases. (The
 * web app additionally carries legacy `*_sar` duplicates; those are not
 * reproduced here.)
 */
import i18n from '../i18n';
import { composeAddress } from '../location/address';
import type {
  BoxOption,
  BuilderBoxes,
  BuilderMatches,
  BuilderOptions,
  BuilderType,
  MealBox,
  SubscriptionQuote,
} from './types/builder';
import type {
  Address,
  DeliveryAddress,
  CatalogVideo,
  Category,
  DeliverySlot,
  MediaImage,
  MenuItem,
  Plan,
  PlanBoxDay,
  PlanMenuEntryType,
  PlanQuotaSummary,
  PlanScheduleDay,
  PlanScheduleItem,
  PlanScheduleSlot,
  PlanSlot,
} from './types/catalog';
import { pricingField } from './pricing';
import type { Order, OrderItem, Payment } from './types/order';
import type {
  Delivery,
  AddressChange,
  DeliveryItem,
  MealSwapState,
  NextCycle,
  RenewalContext,
  RenewalSummary,
  ServedBox,
  Subscription,
  SubscriptionQuota,
  ExtraOptions,
} from './types/subscription';
import type {
  AppSectionType,
  HomeBanner,
  HomeContent,
  HomeSectionContent,
  PromoCode,
} from './types/home';
import { APP_SECTION_TYPES } from './types/home';
import type {
  BoxChangeOptions,
  DeliverySwapOptions,
  MealSwapEntry,
  ScheduleDay,
  ScheduleMeal,
  SchedulePlate,
  SubscriptionSchedule,
  SwapBlockedReason,
  SwapMeal,
  SwapTarget,
} from './types/swap';
import type { FoodPackage } from './types/package';
import type { MediaComment, MediaVideo } from './types/media';
import type { Paginated, PaginationMeta } from './types/common';

/**
 * Fallback for the rare payload that omits `currency`.
 *
 * SAR because that is what the API emits: `config('payments.currency')` is
 * 'SAR' and `GET /plans` returns `"currency":"SAR"`.
 *
 * **This is data, not a display value.** Nothing in the UI reads it. Ahaar sells
 * in Saudi Arabia, so every amount is rendered as SAR by `formatMoney` in
 * `lib/utils.ts`, which ignores the payload's currency entirely. The field is
 * kept on the normalised entities because it is a true statement about what the
 * gateway will charge.
 */
export const FALLBACK_CURRENCY = 'SAR';

/** Money/number coercion. Accepts the API's decimal strings and real numbers. */
export function toNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/** Nullable variant â€” keeps `null` distinct from 0 (used for lat/lng). */
function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = toNumber(value);
  return parsed;
}

type Raw = Record<string, unknown>;

// â”€â”€ Catalogue â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/** `PlanSchedule::slot()` — times and cutoff may all be null. */
export function normalizePlanSlot(raw: Raw): PlanSlot {
  return {
    id: raw.id as number,
    name: (raw.name as string) ?? '',
    slug: (raw.slug as string) ?? '',
    start_time: (raw.start_time as string | null) ?? null,
    end_time: (raw.end_time as string | null) ?? null,
    cutoff_hours:
      raw.cutoff_hours === null || raw.cutoff_hours === undefined
        ? null
        : toNumber(raw.cutoff_hours),
  };
}

/** Anything unrecognised is treated as part of the meal — the safe reading. */
function toEntryType(raw: unknown, isAddon: unknown): PlanMenuEntryType {
  if (raw === 'optional_addon' || raw === 'default_addon' || raw === 'included') {
    return raw;
  }
  return isAddon ? 'default_addon' : 'included';
}

function normalizeScheduleItem(raw: Raw): PlanScheduleItem {
  const menuItem = raw.menu_item as Raw | null | undefined;
  const category = raw.category as Raw | null | undefined;
  const entryType = toEntryType(raw.entry_type, raw.is_addon);

  return {
    id: (raw.id as number) ?? (raw.menu_item_id as number),
    menu_item_id: raw.menu_item_id as number,
    menu_item: menuItem ? normalizeMenuItem(menuItem) : undefined,
    category: category
      ? {
          id: category.id as number,
          name: category.name as string,
          slug: category.slug as string,
          is_swappable: Boolean(category.is_swappable),
        }
      : undefined,
    // A missing count means one portion — 0 would render the item as if it
    // weren't served at all.
    quantity: Math.max(1, Math.trunc(toNumber(raw.quantity ?? 1)) || 1),
    entry_type: entryType,
    is_addon: raw.is_addon === undefined ? entryType === 'default_addon' : Boolean(raw.is_addon),
  };
}

function normalizeScheduleSlot(raw: Raw): PlanScheduleSlot {
  const slot = raw.slot as Raw | null | undefined;
  return {
    slot_id: raw.slot_id as number,
    slot: slot ? normalizePlanSlot(slot) : undefined,
    items: ((raw.items as Raw[] | null) ?? []).map(normalizeScheduleItem),
    addons: ((raw.addons as Raw[] | null) ?? []).map(normalizeScheduleItem),
  };
}

/**
 * Fallback when the API omits `day_name` (it normally sends it localized):
 * ISO weekday 1..7 → the shared weekday name in the current language.
 */
function dayNameFallback(dayNumber: number): string {
  if (dayNumber < 1 || dayNumber > 7) return '';
  return i18n.t(`common.weekdays.long.${dayNumber}`);
}

function normalizeScheduleDay(raw: Raw): PlanScheduleDay {
  const dayNumber = (raw.day_number as number) ?? 1;
  return {
    day_number: dayNumber,
    day_name: (raw.day_name as string) ?? dayNameFallback(dayNumber),
    slots: ((raw.slots as Raw[] | null) ?? []).map(normalizeScheduleSlot),
  };
}

function normalizePlanQuota(raw: Raw): PlanQuotaSummary {
  const menuItem = raw.menu_item as Raw | null | undefined;
  return {
    menu_item_id: raw.menu_item_id as number,
    menu_item: menuItem
      ? {
          id: menuItem.id as number,
          name: menuItem.name as string,
          slug: menuItem.slug as string,
        }
      : null,
    weekly_limit: toNumber(raw.weekly_limit),
    // `null` means "not computed", which is different from "commits none".
    default_count:
      raw.default_count === null || raw.default_count === undefined
        ? null
        : toNumber(raw.default_count),
  };
}

/**
 * `slots` / `schedule` / `quotas` are `whenLoaded` on the resource: absent
 * means "the API wasn't asked", not "empty". They stay `undefined` rather than
 * defaulting to `[]` so the UI can tell the two apart.
 */
function normalizePlanBoxDay(raw: Raw): PlanBoxDay {
  const dayNumber = toNumber(raw.day_number) || 1;
  return {
    day_number: dayNumber,
    day_name: (raw.day_name as string) ?? dayNameFallback(dayNumber),
    slots: ((raw.slots as Raw[] | null) ?? []).map((slot) => ({
      slot_id: slot.slot_id as number,
      slot: slot.slot ? normalizePlanSlot(slot.slot as Raw) : undefined,
      boxes: ((slot.boxes as Raw[] | null) ?? []).map(normalizeMealBox),
    })),
  };
}

/** A string with something in it, else null — never "" or "   ". */
function nonBlank(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

export function normalizePlan(raw: Raw): Plan {
  const slots = raw.slots as Raw[] | undefined;
  const schedule = raw.schedule as Raw[] | undefined;
  const quotas = raw.quotas as Raw[] | undefined;

  return {
    id: raw.id as number,
    name: raw.name as string,
    slug: raw.slug as string,
    description: (raw.description as string | null) ?? null,
    short_description: nonBlank(raw.short_description),
    image_url: (raw.image_url as string | null) ?? null,
    duration_days: raw.duration_days as number,
    price: toNumber(raw.price),
    currency: (raw.currency as string) ?? FALLBACK_CURRENCY,
    subscription_type: (raw.subscription_type as string | null) ?? null,
    is_custom: raw.is_custom === true,
    coming_soon: raw.coming_soon === true,
    // An API that does not say is taken as available.
    available: typeof raw.available === 'boolean' ? raw.available : undefined,
    box_menu: Array.isArray(raw.box_menu) ? (raw.box_menu as Raw[]).map(normalizePlanBoxDay) : undefined,
    slots: Array.isArray(slots) ? slots.map(normalizePlanSlot) : undefined,
    schedule: Array.isArray(schedule) ? schedule.map(normalizeScheduleDay) : undefined,
    quotas: Array.isArray(quotas) ? quotas.map(normalizePlanQuota) : undefined,
  };
}

/**
 * `gallery` is only sent when there is at least one picture, so an absent or
 * empty list stays `undefined` — the detail screen then renders exactly what it
 * did before galleries existed. An entry without a usable URL is dropped
 * rather than rendered as a blank slide.
 */
export function normalizeGallery(raw: unknown): MediaImage[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const images = (raw as (Raw | null)[])
    .filter((entry): entry is Raw => typeof entry?.url === 'string' && entry.url.length > 0)
    .map((entry) => ({ url: entry.url as string, alt: nullableText(entry.alt) }));

  return images.length > 0 ? images : undefined;
}

/** The same rule for the video: no URL, no video — never an empty player. */
export function normalizeCatalogVideo(raw: unknown): CatalogVideo | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;

  const video = raw as Raw;
  if (typeof video.url !== 'string' || video.url.length === 0) return undefined;

  return {
    url: video.url,
    mime_type: nullableText(video.mime_type),
    poster_url: nullableText(video.poster_url),
    duration_seconds: toSeconds(video.duration_seconds),
  };
}

/** A length the UI can print, or `null` — 0 and garbage both mean "unknown". */
function toSeconds(value: unknown): number | null {
  const seconds = toNumber(value);
  return seconds > 0 ? Math.round(seconds) : null;
}

export function normalizeMenuItem(raw: Raw): MenuItem {
  const category = raw.category as Raw | undefined;
  return {
    gallery: normalizeGallery(raw.gallery),
    video: normalizeCatalogVideo(raw.video),
    id: raw.id as number,
    name: raw.name as string,
    slug: raw.slug as string,
    category: category
      ? {
          id: category.id as number,
          name: category.name as string,
          slug: category.slug as string,
          ...(category.sort_order != null ? { sort_order: toNumber(category.sort_order) } : {}),
        }
      : undefined,
    description: (raw.description as string | null) ?? null,
    image_url: (raw.image_url as string | null) ?? null,
    base_price: toNumber(raw.base_price),
    dietary_tags: (raw.dietary_tags as string[] | null) ?? [],
    allergens: (raw.allergens as string[] | null) ?? [],
    // Absent on an older backend, which reads as "we don't know".
    allergens_declared: raw.allergens_declared === true,
    is_addon: Boolean(raw.is_addon),
    // Left undefined when absent so "free" / "paid" / "unknown" stay distinct.
    // The API does not send this yet â€” see types/addons.ts.
    is_free: raw.is_free === undefined ? undefined : Boolean(raw.is_free),
  };
}

export function normalizeCategory(raw: Raw): Category {
  return {
    id: raw.id as number,
    name: raw.name as string,
    slug: raw.slug as string,
    is_swappable: Boolean(raw.is_swappable),
    sort_order: (raw.sort_order as number) ?? 0,
  };
}

export function normalizeDeliverySlot(raw: Raw): DeliverySlot {
  return {
    id: raw.id as number,
    name: raw.name as string,
    slug: raw.slug as string,
    start_time: raw.start_time as string,
    end_time: raw.end_time as string,
    cutoff_hours: toNumber(raw.cutoff_hours),
  };
}

/** The fields a saved address and a frozen order address share. */
function addressFields(raw: Raw) {
  const fields = {
    label: (raw.label as string | null) ?? null,
    line1: (raw.line1 as string | null) ?? '',
    line2: (raw.line2 as string | null) ?? null,
    area: (raw.area as string | null) ?? null,
    postal_code: (raw.postal_code as string | null) ?? null,
    city: (raw.city as string | null) ?? null,
    country: (raw.country as string | null) ?? null,
    // Saudi National Address codes — absent from an API that predates them.
    building_number: (raw.building_number as string | null) ?? null,
    additional_number: (raw.additional_number as string | null) ?? null,
    short_address: (raw.short_address as string | null) ?? null,
    region: (raw.region as string | null) ?? null,
    location_source: (raw.location_source as Address['location_source']) ?? null,
    lat: toNullableNumber(raw.lat),
    lng: toNullableNumber(raw.lng),
    instructions: (raw.instructions as string | null) ?? null,
  };

  return {
    ...fields,
    // Composed locally when an older backend doesn't send it, so every screen
    // can print `formatted` without a fallback of its own.
    formatted: (raw.formatted as string | null) || composeAddress(fields),
  };
}

export function normalizeAddress(raw: Raw): Address {
  return {
    id: raw.id as number,
    ...addressFields(raw),
    district_id: toNullableNumber(raw.district_id),
    unavailable_reason: (raw.unavailable_reason as string | null) ?? null,
    is_default: Boolean(raw.is_default),
    used_by_plan: raw.used_by_plan === true,
  };
}

/** `delivery_address` on an order, subscription or delivery — null when absent. */
export function normalizeDeliveryAddress(raw: unknown): DeliveryAddress | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Raw;
  return {
    address_id: (value.address_id as number | null) ?? null,
    ...addressFields(value),
  };
}

// â”€â”€ Payments & orders â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export function normalizePayment(raw: Raw): Payment {
  return {
    id: raw.id as number,
    amount: toNumber(raw.amount),
    currency: (raw.currency as string) ?? FALLBACK_CURRENCY,
    status: raw.status as Payment['status'],
    gateway: raw.gateway as string,
    checkout_url: (raw.checkout_url as string | null) ?? null,
    paid_at: (raw.paid_at as string | null) ?? null,
    created_at: (raw.created_at as string) ?? '',
    manual: (raw.manual as Payment['manual']) ?? null,
    can_retry: raw.can_retry === true,
    last_attempt: (raw.last_attempt as string | null) ?? null,
    cancelled: raw.cancelled === true,
    refund_pending: raw.refund_pending === true,
  };
}

export function normalizeOrderItem(raw: Raw): OrderItem {
  const menuItem = raw.menu_item as Raw | undefined;
  const pkg = raw.package as Raw | undefined;
  const packageId = (raw.package_id as number | null) ?? null;

  // A line is either a dish or a bundle. The fallbacks keep an older payload
  // (no `kind`, no `name`) reading as a dish rather than as a blank row.
  const kind = (raw.kind as OrderItem['kind']) ?? (packageId !== null ? 'package' : 'item');

  return {
    id: raw.id as number,
    kind,
    name:
      (raw.name as string) ??
      (menuItem?.name as string) ??
      (pkg?.name as string) ??
      '',
    menu_item_id: (raw.menu_item_id as number | null) ?? null,
    menu_item: menuItem
      ? {
          id: menuItem.id as number,
          name: menuItem.name as string,
          slug: menuItem.slug as string,
          image_url: (menuItem.image_url as string | null) ?? null,
        }
      : undefined,
    package_id: packageId,
    package: pkg
      ? {
          id: pkg.id as number,
          name: pkg.name as string,
          slug: pkg.slug as string,
          image_url: (pkg.image_url as string | null) ?? null,
        }
      : undefined,
    quantity: raw.quantity as number,
    unit_price: toNumber(raw.unit_price),
    tax_rate: toNumber(raw.tax_rate),
    subtotal: toNumber(raw.subtotal),
  };
}

export function normalizeOrder(raw: Raw): Order {
  const payment = raw.payment as Raw | undefined;
  const items = raw.items as Raw[] | undefined;
  return {
    id: raw.id as number,
    order_number: (raw.order_number as string | null | undefined) ?? null,
    type: raw.type as Order['type'],
    subscription_id: (raw.subscription_id as number | null) ?? null,
    daily_delivery_id: (raw.daily_delivery_id as number | null) ?? null,
    delivery_date: raw.delivery_date as string,
    slot_id: raw.slot_id as number,
    address_id: (raw.address_id as number | null) ?? null,
    delivery_address: normalizeDeliveryAddress(raw.delivery_address),
    subtotal: toNumber(raw.subtotal),
    delivery_fee: toNumber(raw.delivery_fee),
    payment_fee: toNumber(raw.payment_fee ?? 0),
    tax_rate: raw.tax_rate != null ? toNumber(raw.tax_rate) : null,
    tax_included: raw.tax_included !== false,
    notes: typeof raw.notes === 'string' && raw.notes.trim() !== '' ? raw.notes : null,
    tax_amount: toNumber(raw.tax_amount),
    total_amount: toNumber(raw.total_amount),
    currency: (raw.currency as string) ?? FALLBACK_CURRENCY,
    status: raw.status as Order['status'],
    delivery_status: (raw.delivery_status as Order['delivery_status']) ?? null,
    is_trackable: Boolean(raw.is_trackable),
    // An older API without the field: fall back to the old client rule, so the
    // button doesn't vanish from every cancellable order.
    can_cancel:
      raw.can_cancel === undefined
        ? raw.status === 'pending' || raw.status === 'confirmed'
        : Boolean(raw.can_cancel),
    guests_count: (raw.guests_count as number | null) ?? null,
    confirmed_at: (raw.confirmed_at as string | null) ?? null,
    picked_up_at: (raw.picked_up_at as string | null) ?? null,
    arrived_at: (raw.arrived_at as string | null) ?? null,
    cash_due: raw.cash_due != null ? toNumber(raw.cash_due) : null,
    delivered_at: (raw.delivered_at as string | null) ?? null,
    cancelled_at: (raw.cancelled_at as string | null) ?? null,
    cancellation_reason: (raw.cancellation_reason as string | null) ?? null,
    items: items?.map(normalizeOrderItem),
    payment: payment ? normalizePayment(payment) : undefined,
    created_at: (raw.created_at as string) ?? '',
  };
}

// â”€â”€ Subscriptions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export function normalizeSubscription(raw: Raw): Subscription {
  const plan = raw.plan as Raw | undefined;
  const payment = raw.payment as Raw | undefined;
  const slots = raw.slots as Raw[] | undefined;
  return {
    id: raw.id as number,
    order_number: (raw.order_number as string | null | undefined) ?? null,
    plan: plan ? normalizePlan(plan) : undefined,
    address_id: (raw.address_id as number | null) ?? null,
    delivery_address: normalizeDeliveryAddress(raw.delivery_address),
    // Every meal the plan serves, not one. Defaults to [] rather than staying
    // undefined: a subscription always covers at least one meal, so an empty
    // list means "the API didn't send them", which reads the same to the UI as
    // "none" and is safer than a crash on `.map`.
    slots: (slots ?? []).map((slot) => ({
      ...normalizeDeliverySlot(slot),
      address_id: (slot.address_id as number | null) ?? null,
      delivery_address: normalizeDeliveryAddress(slot.delivery_address),
    })),
    subscription_type: (raw.subscription_type as string | null) ?? null,
    delivery_dates: Array.isArray(raw.delivery_dates) ? (raw.delivery_dates as string[]) : null,
    avoid_allergens: (raw.avoid_allergens as string[] | null) ?? [],
    status: raw.status as Subscription['status'],
    start_date: (raw.start_date as string) ?? '',
    end_date: (raw.end_date as string) ?? '',
    original_end_date: (raw.original_end_date as string) ?? '',
    price_paid: toNumber(raw.price_paid),
    payment_fee: toNumber(raw.payment_fee ?? 0),
    delivery_fee: toNumber(raw.delivery_fee ?? 0),
    tax_amount: toNumber(raw.tax_amount ?? 0),
    tax_rate: raw.tax_rate != null ? toNumber(raw.tax_rate) : null,
    tax_included: raw.tax_included !== false,
    total_amount: raw.total_amount != null ? toNumber(raw.total_amount) : null,
    activated_at: (raw.activated_at as string | null) ?? null,
    cancelled_at: (raw.cancelled_at as string | null) ?? null,
    cancellation_reason: (raw.cancellation_reason as string | null) ?? null,
    payment: payment ? normalizePayment(payment) : undefined,
    awaiting_acceptance: raw.awaiting_acceptance === true,
    cash_to_collect: raw.cash_to_collect != null ? toNumber(raw.cash_to_collect) : null,
    renewed_from_id: (raw.renewed_from_id as number | null | undefined) ?? null,
    next_cycle: raw.next_cycle ? normalizeNextCycle(raw.next_cycle as Raw) : null,
    renewal: raw.renewal ? normalizeRenewalSummary(raw.renewal as Raw) : null,
  };
}

export function normalizeExtraOptions(raw: Raw): ExtraOptions {
  return {
    can_add: raw.can_add === true,
    deliveries: ((raw.deliveries as Raw[] | null) ?? []).map((d) => ({
      delivery_id: d.delivery_id as number,
      date: (d.date as string) ?? '',
      slot_id: d.slot_id as number,
      slot_name: (d.slot_name as string) ?? '',
      box_name: (d.box_name as string | null) ?? null,
      cutoff_at: (d.cutoff_at as string | null) ?? null,
      address: (d.address as string | null) ?? null,
      extras: ((d.extras as Raw[] | null) ?? []).map((x) => ({
        order_id: x.order_id as number,
        order_number: (x.order_number as string | null) ?? null,
        type: x.type === 'guest' ? ('guest' as const) : ('extra' as const),
        status: (x.status as string) ?? '',
        payment_state: (x.payment_state as string) ?? 'unpaid',
        total_amount: toNumber(x.total_amount),
        cash_to_collect: x.cash_to_collect != null ? toNumber(x.cash_to_collect) : null,
        can_cancel: x.can_cancel === true,
        items: ((x.items as Raw[] | null) ?? []).map((i) => ({
          name: (i.name as string) ?? '',
          quantity: toNumber(i.quantity),
          unit_price: toNumber(i.unit_price),
          kind: i.kind === 'package' ? ('package' as const) : ('item' as const),
        })),
      })),
    })),
  };
}

export function normalizeRenewalSummary(raw: Raw): RenewalSummary {
  return {
    opens_on: (raw.opens_on as string | null) ?? null,
    proposed_start: (raw.proposed_start as string | null) ?? null,
    deadline_at: (raw.deadline_at as string | null) ?? null,
    can_renew: raw.can_renew === true,
    blocked_reason: (raw.blocked_reason as string | null) ?? null,
  };
}

export function normalizeNextCycle(raw: Raw): NextCycle {
  const plan = raw.plan as Raw | null | undefined;
  const payment = raw.payment as Raw | null | undefined;
  return {
    id: raw.id as number,
    order_number: (raw.order_number as string | null | undefined) ?? null,
    status: raw.status as NextCycle['status'],
    plan: plan
      ? { id: plan.id as number, name: (plan.name as string) ?? '', duration_days: toNumber(plan.duration_days) }
      : null,
    start_date: (raw.start_date as string) ?? '',
    end_date: (raw.end_date as string) ?? '',
    price_paid: toNumber(raw.price_paid),
    payment: payment ? normalizePayment(payment) : undefined,
    awaiting_acceptance: raw.awaiting_acceptance === true,
    cash_to_collect: raw.cash_to_collect != null ? toNumber(raw.cash_to_collect) : null,
  };
}

export function normalizeRenewalContext(raw: Raw): RenewalContext {
  const plans = (raw.plans as Raw[] | undefined) ?? [];
  return {
    subscription_id: raw.subscription_id as number,
    can_renew: raw.can_renew === true,
    blocked_reason: (raw.blocked_reason as string | null) ?? null,
    restart: raw.restart === true,
    current_plan_id: raw.current_plan_id as number,
    current_plan_available: raw.current_plan_available !== false,
    selected_plan_id: (raw.selected_plan_id as number | null) ?? null,
    price: toNumber(raw.price),
    ...pricingField(raw),
    plans: plans.map((p) => ({
      id: p.id as number,
      name: (p.name as string) ?? '',
      duration_days: toNumber(p.duration_days),
      price: toNumber(p.price),
      is_current: p.is_current === true,
      is_custom: p.is_custom === true,
    })),
    address_id: (raw.address_id as number | null) ?? null,
    meals: ((raw.meals as Raw[] | undefined) ?? []).map((m) => ({
      id: m.id as number,
      name: (m.name as string) ?? '',
      start_time: (m.start_time as string | null) ?? null,
      end_time: (m.end_time as string | null) ?? null,
      address_id: (m.address_id as number | null) ?? null,
    })),
    proposed_start: (raw.proposed_start as string | null) ?? null,
    proposed_end: (raw.proposed_end as string | null) ?? null,
    deadline_at: (raw.deadline_at as string | null) ?? null,
    opens_on: (raw.opens_on as string | null) ?? null,
    renewal: raw.renewal ? normalizeSubscription(raw.renewal as Raw) : null,
  };
}

export function normalizeDeliveryItem(raw: Raw): DeliveryItem {
  const menuItem = raw.menu_item as Raw | undefined;
  const category = raw.category as Raw | undefined;
  const pkg = raw.package as Raw | null | undefined;

  return {
    id: raw.id as number,
    menu_item_id: (raw.menu_item_id as number | null) ?? null,
    menu_item: menuItem
      ? {
          id: menuItem.id as number,
          name: menuItem.name as string,
          slug: menuItem.slug as string,
          image_url: (menuItem.image_url as string | null) ?? null,
        }
      : undefined,
    category_id: raw.category_id as number,
    category: category
      ? {
          id: category.id as number,
          name: category.name as string,
          is_swappable: Boolean(category.is_swappable),
        }
      : undefined,
    quantity: raw.quantity as number,
    is_addon: Boolean(raw.is_addon),
    is_free_addon: Boolean(raw.is_free_addon),
    is_default: Boolean(raw.is_default),
    source: raw.source as DeliveryItem['source'],
    package: pkg ? { id: pkg.id as number, name: pkg.name as string } : null,
  };
}

/** The box on a scheduled meal; null on an older dish-by-dish one. */
function normalizeServedBox(raw: unknown): ServedBox | null {
  if (!raw || typeof raw !== 'object') return null;
  const box = raw as Raw;
  return {
    id: box.id as number,
    name: (box.name as string | null) ?? '',
    image_url: (box.image_url as string | null) ?? null,
    items: ((box.items as Raw[] | null) ?? []).map((item) => ({
      menu_item_id: (item.menu_item_id as number | null) ?? null,
      name: (item.name as string | null) ?? '',
      image_url: (item.image_url as string | null) ?? null,
      quantity: toNumber(item.quantity) || 1,
    })),
  };
}

/**
 * `can_swap` is the server's whole answer (cutoff, lock and partners folded into
 * one boolean), so it is read, never recomputed. A payload without it reads as
 * "not swappable" rather than as permission.
 */
function normalizeMealSwapState(raw: Raw): MealSwapState {
  return {
    box: normalizeServedBox(raw.box),
    can_swap: raw.can_swap === true,
    swap_blocked_reason: (raw.swap_blocked_reason as SwapBlockedReason | null) ?? null,
    swap_blocked_message: (raw.swap_blocked_message as string | null) ?? null,
    was_swapped: raw.was_swapped === true,
    swapped_from: (raw.swapped_from as string | null) ?? null,
    can_change: raw.can_change === true,
    was_changed: raw.was_changed === true,
  };
}

export function normalizeBoxChangeOptions(raw: Raw): BoxChangeOptions {
  return {
    delivery_id: raw.delivery_id as number,
    delivery_date: (raw.delivery_date as string) ?? '',
    slot_name: (raw.slot_name as string | null) ?? null,
    box_id: ((raw.box as Raw | null)?.id as number | undefined) ?? null,
    cutoff_at: (raw.cutoff_at as string | null) ?? null,
    can_change: raw.can_change === true,
    blocked_message: (raw.blocked_message as string | null) ?? null,
    boxes: ((raw.boxes as Raw[] | null) ?? []).map(normalizeMealBox),
    hidden_count: toNumber(raw.hidden_count),
  };
}

export function normalizeDelivery(raw: Raw): Delivery {
  const items = raw.items as Raw[] | undefined;
  const slot = raw.slot as Raw | undefined;
  return {
    id: raw.id as number,
    subscription_id: raw.subscription_id as number,
    delivery_date: (raw.delivery_date as string) ?? '',
    slot_id: raw.slot_id as number,
    slot: slot ? normalizeDeliverySlot(slot) : undefined,
    delivery_address: normalizeDeliveryAddress(raw.delivery_address),
    status: raw.status as Delivery['status'],
    is_customized: Boolean(raw.is_customized),
    cutoff_at: (raw.cutoff_at as string) ?? '',
    before_cutoff: Boolean(raw.before_cutoff),
    is_trackable: Boolean(raw.is_trackable),
    delivered_at: (raw.delivered_at as string | null) ?? null,
    ...normalizeMealSwapState(raw),
    items: items?.map(normalizeDeliveryItem),
  };
}

export function normalizeQuota(raw: Raw): SubscriptionQuota {
  const menuItem = raw.menu_item as Raw | undefined;
  const allowed = toNumber(raw.allowed);
  const consumed = toNumber(raw.consumed);
  return {
    menu_item_id: raw.menu_item_id as number,
    menu_item: menuItem
      ? {
          id: menuItem.id as number,
          name: menuItem.name as string,
          slug: menuItem.slug as string,
        }
      : undefined,
    week_number: raw.week_number as number,
    allowed,
    consumed,
    // Server sends this, but derive as a fallback so the meter never shows NaN.
    remaining:
      raw.remaining === undefined
        ? Math.max(0, allowed - consumed)
        : toNumber(raw.remaining),
  };
}

// â”€â”€ Swap options â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function normalizeSwapMeal(raw: Raw): SwapMeal {
  return {
    delivery_id: raw.delivery_id as number,
    delivery_date: (raw.delivery_date as string) ?? '',
    slot_id: (raw.slot_id as number | null) ?? null,
    slot_name: (raw.slot_name as string | null) ?? null,
    box: normalizeServedBox(raw.box),
    dishes: ((raw.dishes as Raw[] | null) ?? []).map((dish) => ({
      name: (dish.name as string | null) ?? '',
      quantity: toNumber(dish.quantity) || 1,
    })),
  };
}

export function normalizeSwapOptions(raw: Raw): DeliverySwapOptions {
  return {
    ...normalizeSwapMeal(raw),
    cutoff_at: (raw.cutoff_at as string | null) ?? null,
    can_swap: raw.can_swap === true,
    blocked_reason: (raw.blocked_reason as SwapBlockedReason | null) ?? null,
    blocked_message: (raw.blocked_message as string | null) ?? null,
    targets: ((raw.targets as Raw[] | null) ?? []).map(
      (target): SwapTarget => ({
        ...normalizeSwapMeal(target),
        eligible: target.eligible === true,
        reason: (target.reason as SwapBlockedReason | null) ?? null,
        message: (target.message as string | null) ?? null,
      }),
    ),
  };
}

// â”€â”€ The plan schedule â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function normalizeSchedulePlate(raw: Raw): SchedulePlate {
  const pkg = raw.package as Raw | null | undefined;
  return {
    id: raw.id as number,
    menu_item_id: raw.menu_item_id as number,
    name: (raw.name as string | null) ?? null,
    slug: (raw.slug as string | null) ?? null,
    image_url: (raw.image_url as string | null) ?? null,
    category_id: raw.category_id as number,
    category_name: (raw.category_name as string | null) ?? null,
    quantity: toNumber(raw.quantity),
    is_addon: Boolean(raw.is_addon),
    is_free_addon: Boolean(raw.is_free_addon),
    source: (raw.source as string) ?? 'plan',
    package: pkg ? { id: pkg.id as number, name: pkg.name as string } : null,
  };
}

function normalizeScheduleMeal(raw: Raw): ScheduleMeal {
  const slot = (raw.slot as Raw | undefined) ?? {};
  const items = (raw.items as Raw[] | undefined) ?? [];
  return {
    delivery_id: raw.delivery_id as number,
    slot: {
      id: slot.id as number,
      name: (slot.name as string) ?? '',
      slug: (slot.slug as string) ?? '',
      start_time: (slot.start_time as string | null) ?? null,
      end_time: (slot.end_time as string | null) ?? null,
    },
    status: (raw.status as string) ?? 'scheduled',
    cutoff_at: (raw.cutoff_at as string | null) ?? null,
    before_cutoff: Boolean(raw.before_cutoff),
    is_customized: Boolean(raw.is_customized),
    delivery_address: normalizeDeliveryAddress(raw.delivery_address),
    ...normalizeMealSwapState(raw),
    items: items.map(normalizeSchedulePlate),
  };
}

function normalizeScheduleDayEntry(raw: Raw): ScheduleDay {
  const meals = (raw.meals as Raw[] | undefined) ?? [];
  const dayNumber = toNumber(raw.day_number) || 1;
  return {
    date: (raw.date as string) ?? '',
    day_number: dayNumber,
    day_name: (raw.day_name as string) ?? dayNameFallback(dayNumber),
    week_number: toNumber(raw.week_number) || 1,
    meals: meals.map(normalizeScheduleMeal),
  };
}

export function normalizeSubscriptionSchedule(raw: Raw): SubscriptionSchedule {
  const weeks = (raw.weeks as Raw[] | undefined) ?? [];
  return {
    subscription_id: raw.subscription_id as number,
    start_date: (raw.start_date as string) ?? '',
    end_date: (raw.end_date as string) ?? '',
    weeks: weeks.map((week) => ({
      week_number: toNumber(week.week_number) || 1,
      starts_on: (week.starts_on as string) ?? '',
      ends_on: (week.ends_on as string) ?? '',
      days: ((week.days as Raw[] | undefined) ?? []).map(normalizeScheduleDayEntry),
    })),
  };
}

export function normalizeMealSwapEntry(raw: Raw): MealSwapEntry {
  const side = (value: unknown) => {
    const s = (value as Raw | undefined) ?? {};
    return {
      dish: (s.dish as string | null) ?? null,
      from: (s.from as string | null) ?? null,
      to: (s.to as string | null) ?? null,
    };
  };

  return {
    id: raw.id as number,
    week_number: toNumber(raw.week_number),
    category: (raw.category as string | null) ?? null,
    swapped_at: (raw.swapped_at as string) ?? '',
    moved: side(raw.moved),
    in_exchange_for: side(raw.in_exchange_for),
  };
}

// â”€â”€ Packages â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export function normalizePackage(raw: Raw): FoodPackage {
  const items = raw.items as Raw[] | undefined;
  return {
    id: raw.id as number,
    name: raw.name as string,
    slug: raw.slug as string,
    description: (raw.description as string | null) ?? null,
    image_url: (raw.image_url as string | null) ?? null,
    price: toNumber(raw.price),
    sort_order: toNumber(raw.sort_order),
    coming_soon: raw.coming_soon === true,
    // Only sent when the API loaded the contents; `null` keeps "no comparison
    // available" distinct from "costs nothing extra".
    a_la_carte_price:
      raw.a_la_carte_price === undefined || raw.a_la_carte_price === null
        ? null
        : toNumber(raw.a_la_carte_price),
    slot_ids: (raw.slot_ids as number[] | null) ?? [],
    allergens: (raw.allergens as string[] | null) ?? [],
    allergens_declared: raw.allergens_declared === true,
    gallery: normalizeGallery(raw.gallery),
    video: normalizeCatalogVideo(raw.video),
    items: (items ?? []).map((item) => ({
      menu_item_id: item.menu_item_id as number,
      name: (item.name as string | null) ?? null,
      slug: (item.slug as string | null) ?? null,
      image_url: (item.image_url as string | null) ?? null,
      quantity: toNumber(item.quantity) || 1,
      allergens: (item.allergens as string[] | null) ?? [],
    })),
  };
}

// â”€â”€ List helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const SINGLE_PAGE = (total: number): PaginationMeta => ({
  current_page: 1,
  per_page: total,
  total,
  last_page: 1,
});

/**
 * Normalise a paginated body. Several endpoints (`/plans`, `/delivery-slots`)
 * return a bare `{ data: [...] }` with no `meta`; those get a synthetic
 * single-page meta so callers can treat every list identically.
 */
export function normalizePaginated<T>(
  body: { data?: unknown[]; meta?: PaginationMeta } | unknown[],
  map: (raw: Raw) => T,
): Paginated<T> {
  const list = Array.isArray(body) ? body : (body?.data ?? []);
  const data = (list as Raw[]).map(map);
  const meta = (!Array.isArray(body) && body?.meta) || SINGLE_PAGE(data.length);
  return { data, meta };
}

/** Unwrap a list that may be a bare array or `{ data: [...] }`. */
export function normalizeList<T>(
  body: { data?: unknown[] } | unknown[],
  map: (raw: Raw) => T,
): T[] {
  const list = Array.isArray(body) ? body : (body?.data ?? []);
  return (list as Raw[]).map(map);
}

// ── Homepage CMS ─────────────────────────────────────────────────────────────

/**
 * A section type this build has no renderer for is dropped rather than passed
 * through. An admin can add a section to the backend before this app ships
 * support for it, and a blank gap on Home is worse than the section being
 * absent until the next release.
 */
function isAppSectionType(value: unknown): value is AppSectionType {
  return (
    typeof value === 'string' &&
    (APP_SECTION_TYPES as readonly string[]).includes(value)
  );
}

/** Empty string → null, so a blank CMS field reads as "use the default". */
function nullableText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function normalizeHomeBanner(raw: Raw): HomeBanner {
  // A video without a playable URL is just its poster.
  const videoUrl = raw.media_type === 'video' ? nullableText(raw.video_url) : null;

  return {
    id: raw.id as number,
    media_type: videoUrl ? 'video' : 'image',
    image_path: (raw.image_path as string) ?? '',
    image_url: nullableText(raw.image_url),
    video_url: videoUrl,
    duration_seconds: videoUrl ? toSeconds(raw.duration_seconds) : null,
    alt_text: nullableText(raw.alt_text),
    title: nullableText(raw.title),
    subtitle: nullableText(raw.subtitle),
    cta_label: nullableText(raw.cta_label),
    cta_url: nullableText(raw.cta_url),
  };
}

/**
 * `content` is handed through once confirmed to be an object. The backend
 * validates it per section type, so re-checking each field here would duplicate
 * that contract — the components read every field defensively instead.
 */
function normalizeSectionContent(raw: unknown): HomeSectionContent | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as HomeSectionContent)
    : null;
}

/**
 * Promo codes, from wherever the section carries them. A code with no text is
 * unusable and one past its expiry would only disappoint at checkout, so both
 * are dropped here rather than rendered.
 */
export function normalizePromoCodes(raw: unknown, now: Date = new Date()): PromoCode[] {
  if (!Array.isArray(raw)) return [];

  return (raw as (Raw | null)[])
    .filter((entry): entry is Raw => typeof entry?.code === 'string' && entry.code.trim() !== '')
    .map((entry) => ({
      code: (entry.code as string).trim(),
      title: nullableText(entry.title),
      description: nullableText(entry.description),
      discount_label: nullableText(entry.discount_label),
      expires_at: nullableText(entry.expires_at),
    }))
    .filter((code) => {
      if (!code.expires_at) return true;
      const expiry = new Date(code.expires_at).getTime();
      return Number.isNaN(expiry) || expiry > now.getTime();
    });
}

export function normalizeHomeContent(raw: Raw): HomeContent {
  const sections = Array.isArray(raw.sections) ? (raw.sections as Raw[]) : [];

  return {
    layoutVersion: typeof raw.layout_version === 'number' ? raw.layout_version : 1,
    sections: sections
      .filter((s) => isAppSectionType(s.type))
      .map((s) => ({
        type: s.type as AppSectionType,
        sort_order: (s.sort_order as number) ?? 0,
        content: normalizeSectionContent(s.content),
        banners: Array.isArray(s.banners)
          ? (s.banners as Raw[]).map(normalizeHomeBanner)
          : [],
        codes:
          s.type === 'promo_codes'
            ? normalizePromoCodes(s.codes ?? (s.content as Raw | null)?.codes)
            : [],
      }))
      // The API already sorts; Home's layout depends on this order, so it is
      // cheap insurance rather than trust.
      .sort((a, b) => a.sort_order - b.sort_order),
  };
}

// ── Media ────────────────────────────────────────────────────────────────────

export function normalizeMediaVideo(raw: Raw): MediaVideo {
  return {
    id: raw.id as number,
    title: (raw.title as string) ?? '',
    description: nullableText(raw.description),
    video_url: (raw.video_url as string) ?? '',
    mime_type: nullableText(raw.mime_type),
    // Both are omitted from the payload when unknown, not sent as null.
    poster_url: nullableText(raw.poster_url),
    duration_seconds: toSeconds(raw.duration_seconds),
    comments_count: Math.max(0, Math.trunc(toNumber(raw.comments_count))),
    published_at: nullableText(raw.published_at),
  };
}

export function normalizeMediaComment(raw: Raw): MediaComment {
  const author = (raw.author as Raw | null | undefined) ?? {};
  return {
    id: raw.id as number,
    body: (raw.body as string) ?? '',
    created_at: (raw.created_at as string) ?? '',
    author: {
      id: (author.id as number | null) ?? null,
      name: nullableText(author.name) ?? i18n.t('auth.api.anonymousCustomer'),
    },
    // Only an explicit `true` — a missing flag must never offer "Delete".
    is_mine: raw.is_mine === true,
  };
}

/** What `PATCH /subscriptions/{id}/address` did; `kept` lists the meals it could not move. */
export function normalizeAddressChange(raw: unknown): AddressChange {
  const change = (raw as Raw | null | undefined) ?? {};
  return {
    updated: toNumber(change.updated),
    kept: Array.isArray(change.kept) ? change.kept.length : 0,
  };
}

// ── Subscription builder ─────────────────────────────────────────────────────

export function normalizeMealBox(raw: Raw): MealBox {
  return {
    id: raw.id as number,
    name: (raw.name as string | null) ?? '',
    description: nonBlank(raw.description),
    image_url: (raw.image_url as string | null) ?? null,
    subscription_type: (raw.subscription_type as string | null) ?? null,
    allergens: (raw.allergens as string[] | null) ?? [],
    allergens_declared: raw.allergens_declared === true,
    items: ((raw.items as Raw[] | null) ?? []).map((item) => ({
      menu_item_id: item.menu_item_id as number,
      name: (item.name as string | null) ?? '',
      image_url: (item.image_url as string | null) ?? null,
      quantity: toNumber(item.quantity) || 1,
      allergens: (item.allergens as string[] | null) ?? [],
    })),
  };
}

function normalizeBuilderType(raw: Raw): BuilderType {
  const prices = (raw.price_per_day as Record<string, unknown> | null) ?? {};
  return {
    slug: raw.slug as string,
    name: (raw.name as string | null) ?? (raw.slug as string),
    description: nonBlank(raw.description),
    min_items: toNullableNumber(raw.min_items),
    max_items: toNullableNumber(raw.max_items),
    price_per_day: Object.fromEntries(
      Object.entries(prices).map(([meals, price]) => [meals, toNullableNumber(price)]),
    ),
    available: raw.available === true,
  };
}

export function normalizeBuilderOptions(raw: Raw): BuilderOptions {
  const days = (raw.days as Raw | null) ?? {};
  return {
    allergens: (raw.allergens as string[] | null) ?? [],
    meals: normalizeList((raw.meals as Raw[] | null) ?? [], normalizeDeliverySlot),
    types: ((raw.types as Raw[] | null) ?? []).map(normalizeBuilderType),
    days: {
      presets: ((days.presets as unknown[] | null) ?? []).map(toNumber),
      min: toNumber(days.min) || 1,
      max: toNumber(days.max) || 60,
    },
  };
}

export function normalizeBuilderMatches(raw: Raw): BuilderMatches {
  const custom = raw.custom as Raw | null | undefined;
  return {
    plans: ((raw.plans as Raw[] | null) ?? []).map((plan) => {
      const matches = (plan.matches as Raw | null) ?? {};
      return {
        ...normalizePlan(plan),
        matches: {
          type: matches.type === true,
          meals: matches.meals === true,
          days: matches.days === true,
        },
        is_match: plan.is_match === true,
      };
    }),
    custom: custom
      ? {
          available: custom.available === true,
          price: toNullableNumber(custom.price),
          price_per_day: toNullableNumber(custom.price_per_day),
          meals: ((custom.meals as Raw[] | null) ?? []).map((meal) => ({
            slot_id: meal.slot_id as number,
            boxes: toNumber(meal.boxes),
          })),
        }
      : null,
  };
}

export function normalizeBuilderBoxes(raw: Raw): BuilderBoxes {
  return {
    meals: normalizeList((raw.meals as Raw[] | null) ?? [], normalizeDeliverySlot),
    boxes: ((raw.boxes as Raw[] | null) ?? []).map(normalizeMealBox),
    options: ((raw.options as Raw[] | null) ?? []).map(
      (option): BoxOption => ({
        day_number: (option.day_number as number | null) ?? null,
        slot_id: option.slot_id as number,
        box_ids: (option.box_ids as number[] | null) ?? [],
        hidden_count: toNumber(option.hidden_count),
      }),
    ),
    open_weekdays: Array.isArray(raw.open_weekdays) ? (raw.open_weekdays as number[]) : undefined,
    first_date: (raw.first_date as string | null) ?? null,
    last_date: (raw.last_date as string | null) ?? null,
  };
}

export function normalizeQuote(raw: Raw): SubscriptionQuote {
  return {
    plan_id: (raw.plan_id as number | null) ?? null,
    plan_name: (raw.plan_name as string | null) ?? null,
    subscription_type: (raw.subscription_type as string | null) ?? null,
    days: toNumber(raw.days),
    meals: normalizeList((raw.meals as Raw[] | null) ?? [], normalizeDeliverySlot),
    start_date: (raw.start_date as string) ?? '',
    end_date: (raw.end_date as string) ?? '',
    price: toNumber(raw.price),
    price_per_day: toNumber(raw.price_per_day),
    // Left out by an older API: "unknown" is not "free".
    ...(raw.card_fee != null ? { card_fee: toNumber(raw.card_fee) } : {}),
    ...(raw.card_total != null ? { card_total: toNumber(raw.card_total) } : {}),
    ...pricingField(raw),
    boxes: ((raw.boxes as Raw[] | null) ?? []).map(normalizeMealBox),
    schedule: ((raw.schedule as Raw[] | null) ?? []).map((day) => ({
      date: (day.date as string) ?? '',
      pattern_day: toNumber(day.pattern_day) || 1,
      is_repeat: day.is_repeat === true,
      meals: ((day.meals as Raw[] | null) ?? []).map((meal) => ({
        slot_id: meal.slot_id as number,
        package_id: (meal.package_id as number | null) ?? null,
      })),
    })),
  };
}

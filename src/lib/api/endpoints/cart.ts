/**
 * The customer's server cart — shared with the website (`/cart`).
 *
 * The app keeps its basket on the device (`useInstantOrderStore`: instant UI,
 * survives being offline) and uses the server cart for what only the server
 * can do: price it, say what is no longer on sale, and check it out as ONE
 * order. `replaceCart` sends the basket and gets the priced cart back;
 * `checkoutCart` then buys exactly that, refusing (409) if a price moved.
 */
import { apiClient, unwrap } from '../client';
import { parsePlacement, type Placement } from '../placement';
import { pricingField } from '../pricing';
import type { Pricing } from '../types/pricing';
import type { ApiEnvelope } from '../types/common';

type Raw = Record<string, unknown>;

export interface ServerCartLine {
  id: number;
  kind: 'item' | 'package';
  menu_item_id: number | null;
  package_id: number | null;
  name: string;
  image_url: string | null;
  /** A box's dish count; null for a dish. */
  dish_count: number | null;
  unit_price: number;
  quantity: number;
  line_total: number;
  is_available: boolean;
}

export interface ServerCart {
  items: ServerCartLine[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  /** What cash on delivery and bKash / Nagad pay. */
  total: number;
  /** The flat card processing fee, added once when paying by card (server-priced). */
  card_fee?: number;
  /** total + card_fee: what a card payment charges. */
  card_total?: number;
  /** The full breakdown of each way to pay; null where we do not deliver. */
  pricing?: Pricing | null;
  /** We do not deliver to the address this was priced for. */
  delivery_unavailable?: boolean;
  /** Why, as the server words it. */
  unavailable_message?: string | null;
  /** Set by the app: the `address_id` this was priced for (null = the server's default). */
  priced_for?: number | null;
  has_unavailable: boolean;
  /** COD is the only payment; a rider carries at most this. null = no ceiling. */
  cash_limit: number | null;
  /** Too big for one cash-on-delivery order — checkout would refuse it. */
  exceeds_cash_limit: boolean;
  /** Cash on delivery is paused for this customer (an open due from a returned cash order). */
  cash_restricted: boolean;
}

export interface CartLinesBody {
  items: { menu_item_id: number; quantity: number }[];
  packages: { package_id: number; quantity: number }[];
}

/** Delivered ASAP: no day or meal time (the server ignores any it's sent). */
export interface CheckoutCartPayload {
  address_id: number | null;
  phone?: string;
  notes?: string;
  /** The total the customer was shown; a moved price answers 409. */
  expected_total: number;
  gateway?: string;
}

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? '0'));
  return Number.isFinite(n) ? n : 0;
};

export function normalizeCart(raw: Raw | undefined | null): ServerCart {
  const items = ((raw?.items as Raw[] | undefined) ?? []).map((l) => ({
    id: Number(l.id),
    kind: l.kind === 'package' ? ('package' as const) : ('item' as const),
    menu_item_id: (l.menu_item_id as number | null) ?? null,
    package_id: (l.package_id as number | null) ?? null,
    name: String(l.name ?? ''),
    image_url: (l.image_url as string | null) ?? null,
    dish_count: l.dish_count != null ? Number(l.dish_count) : null,
    unit_price: num(l.unit_price),
    quantity: Number(l.quantity ?? 0),
    line_total: num(l.line_total),
    is_available: Boolean(l.is_available),
  }));
  return {
    items,
    item_count: Number(raw?.item_count ?? 0),
    subtotal: num(raw?.subtotal),
    delivery_fee: num(raw?.delivery_fee),
    total: num(raw?.total),
    ...(raw?.card_fee != null ? { card_fee: num(raw.card_fee), card_total: num(raw.card_total) } : {}),
    ...pricingField(raw ?? {}),
    delivery_unavailable: Boolean(raw?.delivery_unavailable),
    ...(raw?.unavailable_message ? { unavailable_message: String(raw.unavailable_message) } : {}),
    has_unavailable: Boolean(raw?.has_unavailable),
    cash_limit: raw?.cash_limit != null ? num(raw.cash_limit) : null,
    exceeds_cash_limit: Boolean(raw?.exceeds_cash_limit),
    cash_restricted: Boolean(raw?.cash_restricted),
  };
}

/** `?address_id=`: price delivery for that address. */
const priceFor = (addressId: number | undefined) =>
  addressId === undefined ? undefined : { params: { address_id: addressId } };

/** GET /cart — the account cart as the server has it (maybe edited on the website). */
export async function getCart(addressId?: number): Promise<ServerCart> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>('/cart', priceFor(addressId));
  return normalizeCart(unwrap(data));
}

/** PUT /cart — make the server cart exactly this basket; returns it priced. */
export async function replaceCart(body: CartLinesBody, addressId?: number): Promise<ServerCart> {
  const { data } = await apiClient.put<ApiEnvelope<Raw>>('/cart', body, priceFor(addressId));
  return normalizeCart(unwrap(data));
}

/** POST /cart/merge — fold the device basket into the account cart (sign-in). */
export async function mergeCart(body: CartLinesBody, addressId?: number): Promise<ServerCart> {
  const { data } = await apiClient.post<ApiEnvelope<Raw>>('/cart/merge', body, priceFor(addressId));
  return normalizeCart(unwrap(data));
}

/** POST /cart/checkout — the whole cart as ONE order (nested like every create). */
export async function checkoutCart(payload: CheckoutCartPayload, idempotencyKey: string): Promise<Placement> {
  const { data } = await apiClient.post<ApiEnvelope<Raw>>('/cart/checkout', payload, {
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return parsePlacement(unwrap(data));
}

/**
 * Packages — the "Meal Boxes": several dishes sold as one at one price.
 *
 * This is the box as a product, bought on the day: alongside a subscription
 * delivery (an *extra*) or on its own (an *instant* order). Only boxes on
 * public sale, and those announced as coming soon, are listed. The same boxes are what subscriptions are made of,
 * where they are read as `MealBox` (see `./builder`).
 *
 * Mirrors `App\Http\Resources\Customer\PackageResource`.
 */
import type { CatalogVideo, MediaImage } from './catalog';

export interface PackageContent {
  menu_item_id: number;
  name: string | null;
  slug: string | null;
  image_url: string | null;
  quantity: number;
  allergens: string[];
}

export interface FoodPackage {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  image_url: string | null;
  /** The bundle's own price — what is actually charged. */
  price: number;
  sort_order: number;
  /** Announced, not for sale yet: shown without any way to order it. */
  coming_soon: boolean;
  /**
   * What the same dishes would cost bought separately. **Display only** — the
   * gap between this and `price` is the offer. `null` when the API returned the
   * bundle without its contents.
   */
  a_la_carte_price: number | null;
  /** The meals it suits; empty when the kitchen set none. */
  slot_ids: number[];
  allergens: string[];
  /** False: not every dish has its allergens filled in yet. */
  allergens_declared: boolean;
  items: PackageContent[];
  /** Cover first, then the extra pictures. Detail only; absent when none. */
  gallery?: MediaImage[];
  /** Detail only; absent when no video was uploaded. */
  video?: CatalogVideo;
}

/** A bundle line on an order payload. */
export interface PackageLineInput {
  package_id: number;
  /** 1-20, enforced server-side. */
  quantity: number;
}

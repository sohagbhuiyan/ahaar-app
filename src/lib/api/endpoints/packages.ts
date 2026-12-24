/**
 * Packages — bundles sold at one price, e.g. "Rice + Egg + Dal, 50 SAR".
 *
 * A public read, like the menu: the storefront shows bundles before anyone
 * signs in. They sit outside the subscription entirely — never part of a plan's
 * weekly menu, never swappable, never counted against the weekly entitlement.
 */
import { apiClient, unwrap } from '../client';
import { normalizeList, normalizePackage } from '../normalize';
import type { ApiEnvelope } from '../types/common';
import type { FoodPackage } from '../types/package';

type Raw = Record<string, unknown>;

/**
 * GET /packages — the shop's boxes in display order: those on sale first, then
 * the ones announced as coming soon.
 */
export async function getPackages(): Promise<FoodPackage[]> {
  const { data } = await apiClient.get<{ data?: Raw[] } | Raw[]>('/packages', {
    params: { include_coming_soon: 1 },
  });
  const boxes = normalizeList(data, normalizePackage);
  return [...boxes.filter((box) => !box.coming_soon), ...boxes.filter((box) => box.coming_soon)];
}

/** GET /packages/{id} — one bundle with its contents. */
export async function getPackage(id: number | string): Promise<FoodPackage> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>(`/packages/${id}`);
  return normalizePackage(unwrap(data));
}

/**
 * Meal swapping — two whole meals of one subscription trade places.
 *
 * Monday's lunch box goes to Thursday and Thursday's comes to Monday. Both ends
 * are deliveries (one meal on one day), so the call takes two delivery ids.
 *
 * Every rule is server-side and must not be re-derived on the client:
 *   - `can_swap` decides whether this meal may move at all
 *   - only a target with `eligible: true` is a legal partner
 *   - each meal gets exactly one exchange, then it is settled for good
 */
import { apiClient, unwrap } from '../client';
import {
  normalizeBoxChangeOptions,
  normalizeDelivery,
  normalizeMealSwapEntry,
  normalizeSubscriptionSchedule,
  normalizeSwapOptions,
} from '../normalize';
import type { ApiEnvelope } from '../types/common';
import type { Delivery } from '../types/subscription';
import type {
  ApplySwapPayload,
  BoxChangeOptions,
  DeliverySwapOptions,
  MealSwapEntry,
  SubscriptionSchedule,
} from '../types/swap';

type Raw = Record<string, unknown>;

/**
 * GET /subscriptions/{id}/schedule
 *
 * The whole plan as bought: every day, every meal with its box and dishes, and
 * whether the meal can still be moved. `week` narrows it to one plan week.
 *
 * This reads the customer's *deliveries*, not the plan's weekly template. After
 * a swap the two differ, and the deliveries are what the kitchen will cook.
 */
export async function getSubscriptionSchedule(
  subscriptionId: number | string,
  week?: number,
): Promise<SubscriptionSchedule> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>(
    `/subscriptions/${subscriptionId}/schedule`,
    week ? { params: { week } } : undefined,
  );
  return normalizeSubscriptionSchedule(unwrap(data));
}

/** GET /deliveries/{id}/swap-options — the days this meal could trade with. */
export async function getSwapOptions(
  deliveryId: number | string,
): Promise<DeliverySwapOptions> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>(
    `/deliveries/${deliveryId}/swap-options`,
  );
  return normalizeSwapOptions(unwrap(data));
}


/**
 * POST /subscriptions/{id}/swaps
 *
 * Returns **both** affected deliveries, already updated, so the caller can seed
 * the cache for each end of the exchange rather than refetching twice. A 422
 * carries a machine-readable `reason` alongside the sentence — see
 * `SwapBlockedReason`.
 */
export async function applyMealSwap(
  subscriptionId: number | string,
  payload: ApplySwapPayload,
): Promise<{ swap_id: number; deliveries: Delivery[] }> {
  const { data } = await apiClient.post<ApiEnvelope<Raw>>(
    `/subscriptions/${subscriptionId}/swaps`,
    payload,
  );
  const body = unwrap(data);
  return {
    swap_id: body.swap_id as number,
    deliveries: ((body.deliveries as Raw[] | undefined) ?? []).map(normalizeDelivery),
  };
}

/** GET /deliveries/{id}/box-options — the other boxes of that day's menu. */
export async function getBoxChangeOptions(deliveryId: number | string): Promise<BoxChangeOptions> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>(`/deliveries/${deliveryId}/box-options`);
  return normalizeBoxChangeOptions(unwrap(data));
}

/** PUT /deliveries/{id}/box — take another box of the same day's menu, until the cutoff. */
export async function changeBox(deliveryId: number | string, packageId: number): Promise<void> {
  await apiClient.put(`/deliveries/${deliveryId}/box`, { package_id: packageId });
}

/** GET /subscriptions/{id}/swaps — the customer's own exchange history. */
export async function getSwapHistory(
  subscriptionId: number | string,
): Promise<MealSwapEntry[]> {
  const { data } = await apiClient.get<ApiEnvelope<Raw[]>>(
    `/subscriptions/${subscriptionId}/swaps`,
  );
  return unwrap(data).map(normalizeMealSwapEntry);
}

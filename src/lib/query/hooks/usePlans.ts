/**
 * Subscription plans — public catalogue.
 *
 * Plans change rarely, so these get a long `staleTime`: re-fetching the plan
 * list on every mount would spend a request to almost always get the same
 * bytes back. A foreground refetch (via `focusManager`) still catches an
 * admin's price change within one app switch.
 */
import { planUnavailable } from '@/lib/plans';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import * as plansApi from '../../api/endpoints/plans';
import type { DeliverySlot, Plan } from '../../api/types/catalog';
import { isNotFound } from '../../api/types/common';
import { queryKeys } from '../keys';

/** Ten minutes — catalogue data, not order state. */
const CATALOGUE_STALE_MS = 10 * 60 * 1000;

export function usePlans() {
  return useQuery({
    queryKey: queryKeys.plans.list(),
    queryFn: plansApi.getPlans,
    staleTime: CATALOGUE_STALE_MS,
  });
}

/**
 * One plan. A 404 means it was unpublished after the list was cached, so the
 * list is refreshed too — otherwise its card lingers for the whole stale window
 * and keeps leading back here. Only the list: invalidating this detail from
 * inside its own fetch would restart the fetch forever.
 */
export function usePlan(id: string | number | undefined) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: queryKeys.plans.detail(id ?? ''),
    queryFn: async () => {
      try {
        return await plansApi.getPlan(id!);
      } catch (error) {
        if (isNotFound(error)) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.plans.list() });
        }
        throw error;
      }
    },
    enabled: id !== undefined && id !== '',
    staleTime: CATALOGUE_STALE_MS,
  });
}

/**
 * The plan to promote on Home and in the plans list.
 *
 * The API has no `is_popular` flag, so this picks the 7-day plan when one
 * exists and otherwise the middle card — matching the web app's
 * `getFeaturedPlanId`. Kept as a `select` so the choice lives in one place
 * rather than being re-derived in each screen.
 */
export function useFeaturedPlanId() {
  return useQuery({
    queryKey: queryKeys.plans.list(),
    queryFn: plansApi.getPlans,
    staleTime: CATALOGUE_STALE_MS,
    select: (all: Plan[]): number | null => {
      // Never promote a plan nobody can subscribe to.
      const plans = all.filter((p) => !planUnavailable(p));
      if (plans.length === 0) return null;
      const weekly = plans.find((p) => p.duration_days === 7);
      if (weekly) return weekly.id;
      return plans[Math.floor(plans.length / 2)].id;
    },
  });
}

/**
 * Delivery slots. Needed by checkout to pick a slot and to floor the earliest
 * possible start date from `cutoff_hours`.
 */
export function useDeliverySlots() {
  return useQuery({
    queryKey: queryKeys.deliverySlots.list(),
    queryFn: plansApi.getDeliverySlots,
    staleTime: CATALOGUE_STALE_MS,
  });
}

/** Slots keyed by id, for rendering a slot name next to a delivery. */
export function useDeliverySlotMap() {
  return useQuery({
    queryKey: queryKeys.deliverySlots.list(),
    queryFn: plansApi.getDeliverySlots,
    staleTime: CATALOGUE_STALE_MS,
    select: (slots: DeliverySlot[]) => new Map(slots.map((s) => [s.id, s])),
  });
}

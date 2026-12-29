/**
 * Meal swapping — two meal boxes of one subscription trade days.
 *
 * Deliberately **not** optimistic: a swap changes two days at once and the
 * second one is off-screen. The server hands back both updated deliveries, so
 * the truth arrives in the same round-trip.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import * as swapApi from '../../api/endpoints/swap';
import { isApiError } from '../../api/types/common';
import type { ApplySwapPayload, SwapBlockedReason } from '../../api/types/swap';
import i18n from '../../i18n';
import { queryKeys } from '../keys';
import { useIsSignedIn } from './useIsSignedIn';

/** The whole plan, day by day and meal by meal. Pass a week to fetch just that one. */
export function useSubscriptionSchedule(
  subscriptionId: string | number | undefined,
  week?: number,
) {
  const signedIn = useIsSignedIn();

  return useQuery({
    queryKey: queryKeys.schedule.bySubscription(subscriptionId ?? '', week),
    queryFn: () => swapApi.getSubscriptionSchedule(subscriptionId!, week),
    enabled: signedIn && subscriptionId !== undefined && subscriptionId !== '',
    staleTime: 30 * 1000,
  });
}

/**
 * Whether this meal may be swapped, and with which days.
 *
 * `refetchOnMount: 'always'` because the answer goes stale with the clock:
 * `before_cutoff` on either end can lapse between screens, and offering a
 * target the server will refuse is worse than a brief spinner.
 */
export function useSwapOptions(deliveryId: string | number | undefined) {
  const signedIn = useIsSignedIn();

  return useQuery({
    queryKey: queryKeys.swap.options(deliveryId ?? ''),
    queryFn: () => swapApi.getSwapOptions(deliveryId!),
    enabled: signedIn && deliveryId !== undefined && deliveryId !== '',
    staleTime: 15 * 1000,
    refetchOnMount: 'always',
  });
}


/** The customer's own exchange history for a subscription. */
export function useSwapHistory(subscriptionId: string | number | undefined) {
  const signedIn = useIsSignedIn();

  return useQuery({
    queryKey: queryKeys.swap.history(subscriptionId ?? ''),
    queryFn: () => swapApi.getSwapHistory(subscriptionId!),
    enabled: signedIn && subscriptionId !== undefined && subscriptionId !== '',
    staleTime: 60 * 1000,
  });
}

/**
 * Exchange two meals.
 *
 * Both settle afterwards — neither can be swapped again — so everything that
 * could be showing either of them is refreshed. The response carries both
 * deliveries, so each is seeded straight into its own cache entry before the
 * broader invalidation lands; the screen the customer is on updates without
 * waiting for a refetch.
 *
 * Quota is refreshed too: the two days may sit in different plan weeks.
 */
export function useApplyMealSwap(subscriptionId: number | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: ApplySwapPayload) =>
      swapApi.applyMealSwap(subscriptionId!, payload),

    onSuccess: ({ deliveries }) => {
      for (const delivery of deliveries) {
        queryClient.setQueryData(queryKeys.menu.detail(delivery.id), delivery);
      }
    },

    onSettled: () => refreshMeals(queryClient),
  });
}

/** Everything that could be showing a meal whose box changed. */
function refreshMeals(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: queryKeys.menu.all() });
  queryClient.invalidateQueries({ queryKey: queryKeys.swap.all() });
  queryClient.invalidateQueries({ queryKey: queryKeys.schedule.all() });
  queryClient.invalidateQueries({ queryKey: queryKeys.quota.all() });
}

/** The boxes cooked for this meal on its own day. Goes stale with the cutoff, like the swap options. */
export function useBoxChangeOptions(deliveryId: string | number | undefined) {
  const signedIn = useIsSignedIn();

  return useQuery({
    queryKey: queryKeys.swap.boxes(deliveryId ?? ''),
    queryFn: () => swapApi.getBoxChangeOptions(deliveryId!),
    enabled: signedIn && deliveryId !== undefined && deliveryId !== '',
    staleTime: 15 * 1000,
    refetchOnMount: 'always',
  });
}

/** Take another box of the same day's menu. Only that one day changes. */
export function useChangeBox() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ deliveryId, packageId }: { deliveryId: number; packageId: number }) =>
      swapApi.changeBox(deliveryId, packageId),
    onSettled: () => refreshMeals(queryClient),
  });
}

/**
 * The server's refusal, as something renderable.
 *
 * A 422 from the swap endpoint carries both a sentence and a stable `reason`
 * code. Anything else is a transport failure and gets a generic line rather
 * than leaking an axios message into the UI.
 */
export function swapError(error: unknown): {
  message: string;
  reason: SwapBlockedReason | null;
} {
  if (isApiError(error)) {
    const reason = (error as { reason?: SwapBlockedReason }).reason ?? null;
    return { message: error.message, reason };
  }

  return { message: i18n.t('account.swap.failed'), reason: null };
}

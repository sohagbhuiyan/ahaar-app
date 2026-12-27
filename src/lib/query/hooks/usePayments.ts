/**
 * Payment history.
 *
 * Short `staleTime` and an always-on remount refetch: a payment's `status`
 * flips server-side when the gateway settles or a webhook lands, and this is
 * the screen a customer opens precisely to find out whether that has happened
 * yet. A cached "pending" would answer the question wrong.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as paymentsApi from '../../api/endpoints/payments';
import type { Paginated } from '../../api/types/common';
import type { Payment } from '../../api/types/order';
import * as WebBrowser from 'expo-web-browser';
import { toast } from 'sonner-native';

import { useChooseCard } from '../../../components/shared/CardChoiceSheet';
import type { CardOutcome } from '../../savedCards';
import { nextAfterChoice } from '../../savedCards';
import {
  openCheckout,
  PAYMENT_POLL_WINDOW_MS,
  PAYMENT_RETURN_URL,
  paymentIdFromCheckout,
  paymentPollInterval,
} from '../../payments';
import { queryKeys } from '../keys';
import { useIsSignedIn } from './useIsSignedIn';
import { ORDERING_STATUS_KEY } from './useOrdering';

function nextPage(last: Paginated<Payment>): number | undefined {
  const { current_page, last_page } = last.meta;
  return current_page < last_page ? current_page + 1 : undefined;
}

export function usePayments() {
  const signedIn = useIsSignedIn();

  return useInfiniteQuery({
    queryKey: queryKeys.payments.list(),
    queryFn: ({ pageParam }) => paymentsApi.getPayments({ page: pageParam }),
    enabled: signedIn,
    initialPageParam: 1,
    getNextPageParam: nextPage,
    staleTime: 15 * 1000,
    refetchOnMount: 'always',
    select: (data) => data.pages.flatMap((page) => page.data),
  });
}

/**
 * Which ways to pay are offered (card / cash / bKash-Nagad). Public, so it
 * works before sign-in; five minutes fresh — it changes only when ops flip a
 * switch on the server.
 */
export function usePaymentMethods() {
  return useQuery({
    queryKey: queryKeys.payments.methods(),
    queryFn: paymentsApi.getPaymentMethods,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * The payments that a returned checkout can change, so every screen showing
 * one of them is refetched when the browser comes back.
 */
function invalidatePaymentRoots(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.payments.all() });
  void queryClient.invalidateQueries({ queryKey: queryKeys.orders.all() });
  void queryClient.invalidateQueries({ queryKey: queryKeys.subscription.all() });
  void queryClient.invalidateQueries({ queryKey: queryKeys.menu.all() });
}

/**
 * Pay a checkout, then refresh everything it can change. Resolves with the
 * payment id to show on the result screen, or null when the customer backed out.
 *
 * Asks the saved-card picker first when it is mounted:
 *  - a saved card is charged by the API; if the bank needs to confirm, its page
 *    opens in an auth session and the return lands on the result screen;
 *  - a new card opens the hosted page, with "save this card" if the customer ticked it.
 */
export function useOpenCheckout() {
  const queryClient = useQueryClient();
  const chooseCard = useChooseCard();

  return useCallback(
    async (url: string) => {
      const paymentId = paymentIdFromCheckout(url);
      if (paymentId === null) {
        // Not a payment link: nothing to choose; openCheckout decides (it returns null for these).
        const result = await openCheckout(url, { save: false });
        invalidatePaymentRoots(queryClient);
        return result;
      }

      // No picker mounted: the hosted page, as before, with no save.
      const outcome: CardOutcome | null = chooseCard
        ? await chooseCard(paymentId)
        : { kind: 'new', save: false };
      if (outcome === null) return null;

      const next = nextAfterChoice(outcome);
      let result: number | null;
      if (next.action === 'challenge') {
        // The bank's page; the redirect (or the customer closing it) both lead to the result screen.
        await WebBrowser.openAuthSessionAsync(next.url, PAYMENT_RETURN_URL);
        result = paymentId;
      } else if (next.action === 'done') {
        result = paymentId;
      } else {
        result = await openCheckout(url, {
          save: next.save,
          onRefused: (error) => {
            toast.error(error.message);
            void queryClient.invalidateQueries({ queryKey: ORDERING_STATUS_KEY });
          },
        });
      }

      invalidatePaymentRoots(queryClient);
      return result;
    },
    [queryClient, chooseCard],
  );
}

/**
 * One payment, read until it settles.
 *
 * Only the webhook marks a card payment succeeded, so after returning from the
 * gateway the screen must keep reading while it is `pending`. Reading stops
 * after `PAYMENT_POLL_WINDOW_MS` and `timedOut` turns true; `restartPolling`
 * starts a fresh window ("Check again").
 */
export function usePaymentStatus(paymentId: number | undefined) {
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The payment whose window has run out; compared with the current one, so a
  // new payment never inherits an expired window.
  const [expiredFor, setExpiredFor] = useState<number | null>(null);

  const query = useQuery({
    queryKey: queryKeys.payments.detail(paymentId ?? ''),
    queryFn: () => paymentsApi.getPayment(paymentId!),
    enabled: paymentId !== undefined,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: (q) =>
      paymentPollInterval(q.state.data?.status, Date.now() - startedAt.current),
    refetchIntervalInBackground: false,
  });

  const { refetch } = query;
  // Opens a fresh window for a payment; the timer flags when it runs out.
  const armWindow = useCallback((id: number) => {
    clearTimeout(timer.current);
    startedAt.current = Date.now();
    timer.current = setTimeout(() => setExpiredFor(id), PAYMENT_POLL_WINDOW_MS);
  }, []);

  useEffect(() => {
    if (paymentId === undefined) return;
    armWindow(paymentId);
    return () => clearTimeout(timer.current);
  }, [paymentId, armWindow]);

  const restartPolling = useCallback(() => {
    if (paymentId !== undefined) armWindow(paymentId);
    setExpiredFor(null);
    return refetch();
  }, [paymentId, armWindow, refetch]);

  const timedOut = paymentId !== undefined && expiredFor === paymentId;
  return { ...query, timedOut, restartPolling };
}

/**
 * Start a new attempt at a failed card payment. The order or plan now points
 * at the new payment, so the records that show it are refetched.
 */
export function useRetryPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (paymentId: number) => paymentsApi.retryPayment(paymentId),
    onSuccess: () => invalidatePaymentRoots(queryClient),
  });
}

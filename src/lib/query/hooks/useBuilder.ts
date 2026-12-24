/**
 * The subscription builder's reads. All public, so none waits for a session.
 *
 * Everything that carries the customer's allergies stays in memory only
 * (`persist: false`): the on-disk cache is unencrypted.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import * as builderApi from '../../api/endpoints/builder';
import type { BoxesQuery, MatchesQuery } from '../../api/endpoints/builder';
import type { QuotePayload } from '../../api/types/builder';
import { queryKeys } from '../keys';

const OPTIONS_STALE_MS = 10 * 60 * 1000;
/** Boxes and prices can change while the customer chooses. */
const OFFER_STALE_MS = 60 * 1000;

/** The questions and their possible answers. */
export function useBuilderOptions() {
  return useQuery({
    queryKey: queryKeys.builder.options(),
    queryFn: builderApi.getBuilderOptions,
    staleTime: OPTIONS_STALE_MS,
  });
}

/** Plans that fit, and the price of building your own. Null until all is answered. */
export function useBuilderMatches(answers: MatchesQuery | null) {
  return useQuery({
    queryKey: queryKeys.builder.matches(answers),
    queryFn: () => builderApi.getBuilderMatches(answers!),
    enabled: answers !== null,
    staleTime: OFFER_STALE_MS,
    meta: { persist: false },
  });
}

/** The boxes to choose from, without the ones the customer must avoid. */
export function useBuilderBoxes(params: BoxesQuery | null) {
  return useQuery({
    queryKey: queryKeys.builder.boxes(params),
    queryFn: () => builderApi.getBuilderBoxes(params!),
    enabled: params !== null,
    staleTime: OFFER_STALE_MS,
    meta: { persist: false },
  });
}

/**
 * The authoritative price and schedule. The previous one stays on screen while
 * a changed choice is priced. A refusal (422) is an answer, so never retried.
 */
export function useSubscriptionQuote(payload: QuotePayload | null) {
  return useQuery({
    queryKey: queryKeys.builder.quote(payload),
    queryFn: () => builderApi.getSubscriptionQuote(payload!),
    enabled: payload !== null,
    staleTime: OFFER_STALE_MS,
    placeholderData: keepPreviousData,
    meta: { persist: false },
  });
}

/**
 * The subscription builder: questions, matching plans, boxes and the price.
 * Public: a visitor can answer everything and see the price before signing in.
 */
import { apiClient, unwrap } from '../client';
import {
  normalizeBuilderBoxes,
  normalizeBuilderMatches,
  normalizeBuilderOptions,
  normalizeQuote,
} from '../normalize';
import type {
  BuilderBoxes,
  BuilderMatches,
  BuilderOptions,
  CustomPlanInput,
  QuotePayload,
  SubscriptionQuote,
} from '../types/builder';
import type { ApiEnvelope } from '../types/common';

type Raw = Record<string, unknown>;

/** GET /subscription-builder */
export async function getBuilderOptions(): Promise<BuilderOptions> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>('/subscription-builder');
  return normalizeBuilderOptions(unwrap(data));
}

/** Before the last question only the food to avoid is known. */
export type MatchesQuery = Partial<CustomPlanInput> & { avoid_allergens: string[] };

/** GET /subscription-builder/matches: best match first, unsafe plans left out. */
export async function getBuilderMatches(
  answers: MatchesQuery,
): Promise<BuilderMatches> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>('/subscription-builder/matches', {
    params: answers,
  });
  return normalizeBuilderMatches(unwrap(data));
}

export type BoxesQuery = ({ plan_id: number } | CustomPlanInput) & { avoid_allergens: string[] };

/**
 * GET /subscription-builder/boxes. The customer's own subscription sends its
 * `days` too, so `last_date` is the last day the purchase accepts.
 */
export async function getBuilderBoxes(params: BoxesQuery): Promise<BuilderBoxes> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>('/subscription-builder/boxes', { params });
  return normalizeBuilderBoxes(unwrap(data));
}

/** POST /subscription-builder/quote. A read: nothing is created. */
export async function getSubscriptionQuote(payload: QuotePayload): Promise<SubscriptionQuote> {
  const { data } = await apiClient.post<ApiEnvelope<Raw>>('/subscription-builder/quote', payload);
  return normalizeQuote(unwrap(data));
}

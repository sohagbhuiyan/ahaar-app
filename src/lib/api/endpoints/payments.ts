/**
 * Payments — the customer's own charge history.
 *
 * A `Payment` is attached to whatever it paid for (a subscription or an order)
 * via a polymorphic `payable`, but the API does not expose that relation on the
 * customer resource: `PaymentResource` returns the amount, gateway, status and
 * `checkout_url` only. So this list answers "what have I been charged?" and the
 * order/subscription screens answer "what did I buy?" — the two are joined by
 * the customer reading them, not by an id.
 *
 * Both endpoints sit behind `auth:sanctum` + `role:customer`.
 */
import { apiClient, unwrap } from '../client';
import { normalizePaginated, normalizePayment } from '../normalize';
import type { ApiEnvelope, PageParams, Paginated } from '../types/common';
import type { Payment } from '../types/order';

type Raw = Record<string, unknown>;
type PaginatedBody = { data?: Raw[]; meta?: Paginated<Payment>['meta'] };

/** GET /payments — newest first, 20 per page. */
export async function getPayments(
  params: PageParams = {},
): Promise<Paginated<Payment>> {
  const { data } = await apiClient.get<PaginatedBody>('/payments', {
    params: { page: params.page },
  });
  return normalizePaginated(data, normalizePayment);
}

/** GET /payments/{id} */
export async function getPayment(id: number | string): Promise<Payment> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>(`/payments/${id}`);
  return normalizePayment(unwrap(data));
}

/**
 * GET /payment-methods (public) — which ways to pay are offered right now.
 * `card` is the default online gateway (send no `gateway`), `cash` is menu
 * orders only, `manual` is "bKash / Nagad" arranged on WhatsApp.
 */
export interface PaymentMethods {
  /** Moyasar hosted card page. Only offered while `enabled`. */
  moyasar: {
    enabled: boolean;
    gateway: string;
    label: string;
    mode: 'test' | 'live';
    /** The flat fee an ORDER paid by card adds, e.g. "1.00" (display only; the server prices it). */
    order_fee?: string;
    /** The same for a plan or a renewal paid by card. */
    subscription_fee?: string;
  };
  card: { enabled: boolean };
  cash: { enabled: boolean; max_amount: string | null; subscriptions: boolean };
  manual: {
    enabled: boolean;
    gateway: string;
    label: string;
    whatsapp_number: string | null;
    subscriptions: boolean;
  };
  currency: string;
}

export async function getPaymentMethods(): Promise<PaymentMethods> {
  const { data } = await apiClient.get<ApiEnvelope<PaymentMethods>>('/payment-methods');
  return unwrap(data);
}

/**
 * POST /payments/{id}/retry — a new attempt at a failed card payment. Returns
 * the NEW payment with its own `checkout_url`; the order or plan now points at
 * it, so callers refetch that record afterwards.
 */
export async function retryPayment(id: number | string): Promise<Payment> {
  const { data } = await apiClient.post<ApiEnvelope<Raw>>(`/payments/${id}/retry`);
  return normalizePayment(unwrap(data));
}

/**
 * POST /payments/{id}/pay-link — a short-lived link to the hosted card page. The
 * in-app browser has no website session, so the link carries a ticket instead; it
 * is good for one payment for 15 minutes.
 */
export async function createPayLink(id: number | string): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<{ url: string }>>(`/payments/${id}/pay-link`);
  return unwrap(data).url;
}

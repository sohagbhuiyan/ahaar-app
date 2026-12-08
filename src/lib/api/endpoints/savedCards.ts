/**
 * Saved cards: the customer's kept Moyasar cards.
 *
 * The API never sends a card token, only brand, last four, expiry and holder
 * name, so nothing on the phone can charge a card except through these calls,
 * for the signed-in owner. Paying with a card is done by the API itself.
 *
 * All endpoints sit behind `auth:sanctum` + `role:customer`.
 */
import { apiClient, unwrap } from '../client';
import type { ApiEnvelope } from '../types/common';

export interface SavedCard {
  id: number;
  brand: string | null;
  last_four: string;
  expiry_month: number;
  expiry_year: number;
  holder_name: string | null;
  is_default: boolean;
  /** The API's own answer: the expiry month has passed. Such a card cannot be charged. */
  expired: boolean;
}

/**
 * What paying with a saved card reports. `transactionUrl` is set when the bank
 * needs the customer to confirm (3-D Secure); the app opens it and waits for
 * the return. Otherwise the payment is already settled by the webhook path and
 * the result screen reads its status.
 */
export interface SavedCardCharge {
  status: 'succeeded' | 'pending' | 'failed';
  transactionUrl: string | null;
}

type Raw = Record<string, unknown>;

function normalizeCard(raw: Raw): SavedCard {
  return {
    id: Number(raw.id),
    brand: typeof raw.brand === 'string' && raw.brand !== '' ? raw.brand : null,
    last_four: String(raw.last_four ?? ''),
    expiry_month: Number(raw.expiry_month ?? 0),
    expiry_year: Number(raw.expiry_year ?? 0),
    holder_name: typeof raw.holder_name === 'string' && raw.holder_name !== '' ? raw.holder_name : null,
    is_default: Boolean(raw.is_default),
    expired: Boolean(raw.expired),
  };
}

/** GET /saved-cards — default first. */
export async function getSavedCards(): Promise<SavedCard[]> {
  const { data } = await apiClient.get<ApiEnvelope<Raw[]>>('/saved-cards');
  return unwrap(data).map(normalizeCard);
}

/** POST /saved-cards/{id}/default */
export async function setDefaultSavedCard(id: number): Promise<SavedCard> {
  const { data } = await apiClient.post<ApiEnvelope<Raw>>(`/saved-cards/${id}/default`);
  return normalizeCard(unwrap(data));
}

/** DELETE /saved-cards/{id} — removes the card and its token at the gateway. */
export async function deleteSavedCard(id: number): Promise<void> {
  await apiClient.delete(`/saved-cards/${id}`);
}

/**
 * POST /payments/{id}/pay-with-saved-card. The CVC, when the bank asks for it,
 * goes straight to the gateway and is not kept.
 */
export async function payWithSavedCard(
  paymentId: number,
  savedCardId: number,
  cvc?: string,
): Promise<SavedCardCharge> {
  const { data } = await apiClient.post<ApiEnvelope<{ status: SavedCardCharge['status']; transaction_url: string | null }>>(
    `/payments/${paymentId}/pay-with-saved-card`,
    { saved_card_id: savedCardId, ...(cvc ? { cvc } : {}) },
  );
  const body = unwrap(data);
  return { status: body.status, transactionUrl: body.transaction_url ?? null };
}

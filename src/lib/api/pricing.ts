/**
 * Reading the server's `pricing` objects, and picking the figures for a method.
 * Nothing here adds anything up: the app only displays what the server priced.
 */
import type { PayMethod } from '../payments';
import type { Breakdown, Pricing } from './types/pricing';

type Raw = Record<string, unknown>;

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? '0'));
  return Number.isFinite(n) ? n : 0;
};

export function normalizeBreakdown(raw: Raw): Breakdown {
  return {
    subtotal: num(raw.subtotal),
    delivery_fee: num(raw.delivery_fee),
    card_fee: num(raw.card_fee),
    vat_rate: num(raw.vat_rate),
    vat_included: raw.vat_included !== false,
    vat_amount: num(raw.vat_amount),
    vat_added: num(raw.vat_added),
    total: num(raw.total),
  };
}

/** `null` when the server could not price it (we do not deliver there). */
export function normalizePricing(raw: unknown): Pricing | null {
  const p = raw as { standard?: Raw; card?: Raw } | null | undefined;
  if (!p?.standard || !p.card) return null;
  return { standard: normalizeBreakdown(p.standard), card: normalizeBreakdown(p.card) };
}

/**
 * A `pricing` field as it goes onto a normalized record: left out when the API
 * did not send it (an older one), which is not the same as `null`.
 */
export const pricingField = (raw: Raw): { pricing?: Pricing | null } =>
  raw.pricing === undefined ? {} : { pricing: normalizePricing(raw.pricing) };

export function breakdownFor(pricing: Pricing, method: PayMethod | null): Breakdown {
  return method === 'card' ? pricing.card : pricing.standard;
}

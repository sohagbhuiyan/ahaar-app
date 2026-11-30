/**
 * Can customers order menu items right now?
 *
 *   GET /ordering/status   public
 *
 * Menu-item orders are ASAP: there is no date or meal time to pick, they go
 * to a rider as soon as they're placed. So they're only taken inside the
 * kitchen's ordering hours (set in the admin, Asia/Riyadh), and staff can
 * pause them. Checkout outside those answers 409 `ordering_closed` with this
 * same status under `ordering`.
 */
import { apiClient, unwrap } from '../client';
import type { ApiEnvelope, ApiError } from '../types/common';

export interface OrderingStatus {
  open: boolean;
  /** Why it's closed: outside the hours, or paused by staff. */
  reason: 'closed' | 'paused' | null;
  accepting: boolean;
  /** "HH:MM", business time. */
  open_time: string;
  close_time: string;
  all_day: boolean;
  opens_at: string | null;
  closes_at: string | null;
  timezone: string;
}

export async function getOrderingStatus(): Promise<OrderingStatus> {
  const res = await apiClient.get<ApiEnvelope<OrderingStatus>>('/ordering/status');
  return unwrap(res.data);
}

/** The fresh status a 409 `ordering_closed` carries, or null for any other error. */
export function orderingClosedStatus(error: unknown): OrderingStatus | null | undefined {
  const e = error as ApiError | undefined;
  if (!e || e.reason !== 'ordering_closed') return null;
  return (e.details?.ordering as OrderingStatus | undefined) ?? undefined;
}

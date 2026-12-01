/**
 * Customer dues — the rules the screens read, in one pure module so the
 * checkout, the subscription flow, the account notice and tracking agree
 * (and are unit-tested). The server decides; this only reads its answers.
 *
 * Backend: `App\Services\Cod\CustomerDues`, `EnsureNoDuesHold` (403
 * `code: dues_outstanding`), `OrderController::assertCashAllowed` (422
 * `reason: cash_restricted`). Kept in step with the website's `src/lib/dues.ts`.
 */
import type { AccountStanding, CustomerDueSummary, DueStatus } from './api/types/dues';
import { isApiError } from './api/types/common';

type Raw = Record<string, unknown> | null | undefined;

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number.parseFloat(v) : typeof v === 'number' ? v : Number.NaN;
  return Number.isFinite(n) ? n : 0;
};

const currencyOf = (v: unknown) => (typeof v === 'string' && v ? v : 'SAR');

export function normalizeDueSummary(raw: Raw): CustomerDueSummary {
  const r = raw ?? {};
  return {
    id: num(r.id),
    order_id: num(r.order_id),
    order_number: (typeof r.order_number === 'string' && r.order_number ? r.order_number : undefined),
    amount: num(r.amount),
    currency: currencyOf(r.currency),
    status: r.status === 'confirmed' ? 'confirmed' : ('pending_review' as DueStatus),
    reason_code: (r.reason_code as string | null) ?? null,
    failed_at: (r.failed_at as string | null) ?? null,
  };
}

/** `GET /me` → `account_standing`; null when the server sent none (older API). */
export function normalizeAccountStanding(raw: unknown): AccountStanding | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return {
    hold: Boolean(r.hold),
    cash_blocked: Boolean(r.cash_blocked),
    outstanding: num(r.outstanding),
    currency: currencyOf(r.currency),
    dues: Array.isArray(r.dues) ? r.dues.map((d) => normalizeDueSummary(d as Raw)) : [],
  };
}

// ── Which notice the account shows ──────────────────────────────────────────

export type AccountNotice =
  | { kind: 'hold'; orderId: number | null; orderNumber?: string; amount: number; currency: string }
  | { kind: 'cash_paused'; orderId: number | null; orderNumber?: string };

/** Hold (a confirmed due) beats paused cash (a due under review); nothing open → null. */
export function accountNotice(standing: AccountStanding | null | undefined): AccountNotice | null {
  if (!standing) return null;
  if (standing.hold) {
    const confirmed = standing.dues.filter((d) => d.status === 'confirmed');
    return {
      kind: 'hold',
      orderId: confirmed[0]?.order_id ?? standing.dues[0]?.order_id ?? null,
      orderNumber: (confirmed[0] ?? standing.dues[0])?.order_number ?? undefined,
      amount: standing.outstanding > 0 ? standing.outstanding : confirmed.reduce((s, d) => s + d.amount, 0),
      currency: standing.currency,
    };
  }
  if (standing.cash_blocked) {
    const pending = standing.dues.find((d) => d.status === 'pending_review') ?? standing.dues[0];
    return { kind: 'cash_paused', orderId: pending?.order_id ?? null, orderNumber: pending?.order_number ?? undefined };
  }
  return null;
}

// ── Purchase refusals ────────────────────────────────────────────────────────

export interface DuesRefusal {
  kind: 'dues_outstanding' | 'cash_restricted';
  message: string | null;
  outstanding: number;
  currency: string;
  orderId: number | null;
  orderNumber?: string;
}

/**
 * 403 `code: dues_outstanding` (account on hold) or 422 `reason:
 * cash_restricted` (cash paused) → what to show; anything else → null.
 */
export function duesRefusal(error: unknown): DuesRefusal | null {
  if (!isApiError(error)) return null;
  const details = (error.details ?? {}) as Record<string, unknown>;
  if (details.code === 'dues_outstanding') {
    const dues = Array.isArray(details.dues) ? details.dues.map((d) => normalizeDueSummary(d as Raw)) : [];
    const first = dues.find((d) => d.status === 'confirmed') ?? dues[0];
    return {
      kind: 'dues_outstanding',
      message: error.message || null,
      outstanding: num(details.outstanding),
      currency: currencyOf(details.currency),
      orderId: first?.order_id ?? null,
      orderNumber: first?.order_number ?? undefined,
    };
  }
  if (error.reason === 'cash_restricted' || details.reason === 'cash_restricted') {
    return { kind: 'cash_restricted', message: error.message || null, outstanding: 0, currency: 'SAR', orderId: null };
  }
  return null;
}

// ── Tracking: the moment at the door ─────────────────────────────────────────

export interface DoorHandoff {
  /** The rider pressed "I've arrived" and the delivery is still going. */
  atDoor: boolean;
  /** Cash to have ready; null when paid online, collected, or over. */
  cashDue: number | null;
}

const OVER = new Set(['delivered', 'failed', 'cancelled', 'failed_attempt', 'returned']);

export function doorHandoff(t: {
  arrived_at?: string | null;
  cash_due?: number | string | null;
  is_final?: boolean;
  status?: string | null;
}): DoorHandoff {
  const over = Boolean(t.is_final) || (!!t.status && OVER.has(t.status));
  const cash = t.cash_due == null ? null : num(t.cash_due);
  return {
    atDoor: !over && !!t.arrived_at,
    cashDue: !over && cash != null && cash > 0 ? cash : null,
  };
}

/**
 * Customer dues — money owed for a cash order that came back because the
 * customer was unreachable or refused it at the door.
 *
 * Mirrors `ahaar-backend` `App\Services\Cod\CustomerDues`:
 *  - a due under review (`pending_review`) pauses cash on delivery;
 *  - a confirmed one puts the account on hold: every new purchase is refused
 *    (403 `dues_outstanding`) until an admin settles or waives it.
 */
export type DueStatus = 'pending_review' | 'confirmed';

export interface CustomerDueSummary {
  id: number;
  order_id: number;
  /** 261201-001; absent on older payloads. */
  order_number?: string | null;
  amount: number;
  currency: string;
  status: DueStatus;
  reason_code: string | null;
  failed_at: string | null;
}

/** `GET /me` → `account_standing`. */
export interface AccountStanding {
  /** A confirmed due: no new orders, cart checkouts or subscriptions. */
  hold: boolean;
  /** Any open due: cash on delivery is off (paying online still works). */
  cash_blocked: boolean;
  /** Sum of confirmed dues. */
  outstanding: number;
  currency: string;
  dues: CustomerDueSummary[];
}

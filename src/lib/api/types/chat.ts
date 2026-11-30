/**
 * Customer ↔ rider delivery chat on an instant (bike) order.
 *
 *   GET  /orders/{order}/chat?after_id=   messages + thread meta
 *   POST /orders/{order}/chat             send text or a quick reply
 *   POST /orders/{order}/chat/read        move the read position
 *
 * Mirrors `App\Services\Chat\OrderChat` (backend `docs/chat-api.md`). The
 * server does every rule: who may read and write, the 500-character cap, the
 * rate limit, and translating quick replies into the request's language.
 */

/**
 * `unavailable` — no rider has accepted yet; `open` — read and write;
 * `read_only` — delivered/failed/cancelled, readable until `closes_at`;
 * `closed` — gone (410).
 */
export type ChatState = 'unavailable' | 'open' | 'read_only' | 'closed';

/** `data.chat` on `GET /orders/{id}/tracking`: drives the entry button and its badge. */
export interface ChatSummary {
  state: ChatState;
  can_send: boolean;
  unread: number;
  /** ISO-8601; set once the thread is read-only. */
  closes_at: string | null;
  poll_seconds: number | null;
}

export interface ChatMessage {
  id: number;
  /** Sent by this customer. */
  mine: boolean;
  sender_role: 'customer' | 'rider' | (string & {});
  kind: 'text' | 'template' | (string & {});
  /** Ready to show; a quick reply arrives translated into this app's language. */
  text: string;
  template_code: string | null;
  /** Echo of the id this app sent with it, for reconciling optimistic bubbles. */
  client_id: string | null;
  created_at: string | null;
}

/** One of the customer's own quick replies, already translated. */
export interface ChatTemplate {
  code: string;
  text: string;
}

export interface ChatMeta {
  state: ChatState;
  can_send: boolean;
  closes_at: string | null;
  poll_seconds: number | null;
  max_length: number;
  my_role: 'customer' | 'rider' | (string & {});
  /** Every message of mine with `id <= other_last_read_id` has been seen. */
  other_last_read_id: number | null;
  /** First name only — never a phone number. */
  counterpart: { role: string; name: string | null };
  templates: ChatTemplate[];
}

export interface ChatThread {
  /** Oldest first, unique by id. */
  messages: ChatMessage[];
  meta: ChatMeta;
}

/** What one send carries: free text or a quick reply, plus the idempotency key. */
export type ChatSendPayload =
  | { body: string; client_id: string }
  | { template_code: string; client_id: string };

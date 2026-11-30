/**
 * Delivery chat with the rider (instant orders).
 *
 *   GET  /orders/{order}/chat?after_id=   messages after `after_id`, oldest first (≤ 100)
 *   POST /orders/{order}/chat             `{ body | template_code, client_id }` → 201 message
 *   POST /orders/{order}/chat/read        `{ last_read_id }`
 *
 * Shape: the backend's `docs/chat-api.md`. Quick-reply text comes translated
 * into the `Accept-Language` the API client sends (the app's language).
 */
import { apiClient, unwrap } from '../client';
import type { ApiEnvelope } from '../types/common';
import type {
  ChatMessage,
  ChatMeta,
  ChatSendPayload,
  ChatState,
  ChatSummary,
  ChatTemplate,
  ChatThread,
} from '../types/chat';

type Raw = Record<string, unknown>;

/** The server's page size: a full page means there may be more right behind it. */
export const CHAT_PAGE_SIZE = 100;
/** The contract's cap; the server's `meta.max_length` wins when present. */
export const CHAT_MAX_LENGTH = 500;

const STATES: readonly ChatState[] = ['unavailable', 'open', 'read_only', 'closed'];

const str = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** An unknown state reads as `unavailable`: no writing until the server says otherwise. */
function state(value: unknown): ChatState {
  return STATES.includes(value as ChatState) ? (value as ChatState) : 'unavailable';
}

/** A zero or negative interval would be a hot loop, not a poll. */
function pollSeconds(value: unknown): number | null {
  const n = num(value);
  return n !== null && n > 0 ? n : null;
}

/** `data.chat` of the tracking payload; null (or junk) → no chat. */
export function normalizeChatSummary(raw: unknown): ChatSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Raw;
  const s = state(r.state);
  const unread = num(r.unread);
  return {
    state: s,
    can_send: r.can_send === true && s === 'open',
    unread: unread !== null && unread > 0 ? Math.floor(unread) : 0,
    closes_at: str(r.closes_at),
    poll_seconds: pollSeconds(r.poll_seconds),
  };
}

/** A message, or null when it has no usable id (it could never be deduped). */
export function normalizeChatMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Raw;
  const id = num(r.id);
  if (id === null || id <= 0) return null;
  return {
    id,
    mine: r.mine === true,
    sender_role: (str(r.sender_role) ?? 'rider') as ChatMessage['sender_role'],
    kind: (str(r.kind) ?? 'text') as ChatMessage['kind'],
    text: typeof r.text === 'string' ? r.text : '',
    template_code: str(r.template_code),
    client_id: str(r.client_id),
    created_at: str(r.created_at),
  };
}

function templates(raw: unknown): ChatTemplate[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const r = (item ?? {}) as Raw;
    const code = str(r.code);
    const text = str(r.text);
    return code && text ? [{ code, text }] : [];
  });
}

export function normalizeChatMeta(raw: unknown): ChatMeta {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Raw;
  const s = state(r.state);
  const max = num(r.max_length);
  const counterpart = (r.counterpart && typeof r.counterpart === 'object' ? r.counterpart : {}) as Raw;
  return {
    state: s,
    can_send: r.can_send === true && s === 'open',
    closes_at: str(r.closes_at),
    poll_seconds: pollSeconds(r.poll_seconds),
    max_length: max !== null && max > 0 ? max : CHAT_MAX_LENGTH,
    my_role: (str(r.my_role) ?? 'customer') as ChatMeta['my_role'],
    other_last_read_id: num(r.other_last_read_id),
    counterpart: { role: str(counterpart.role) ?? 'rider', name: str(counterpart.name) },
    templates: templates(r.templates),
  };
}

export function normalizeChatThread(raw: Raw): ChatThread {
  const messages = Array.isArray(raw.messages) ? raw.messages : [];
  return {
    messages: messages.map(normalizeChatMessage).filter((m): m is ChatMessage => m !== null),
    meta: normalizeChatMeta(raw.meta),
  };
}

/** `GET /orders/{order}/chat` — the whole thread, or only what came after `afterId`. */
export async function getOrderChat(
  orderId: number | string,
  afterId?: number | null,
): Promise<ChatThread> {
  const { data } = await apiClient.get<ApiEnvelope<Raw>>(`/orders/${orderId}/chat`, {
    params: afterId ? { after_id: afterId } : undefined,
  });
  return normalizeChatThread(unwrap(data));
}

/** `POST /orders/{order}/chat` — idempotent per `client_id`. */
export async function sendOrderChatMessage(
  orderId: number | string,
  payload: ChatSendPayload,
): Promise<ChatMessage> {
  const { data } = await apiClient.post<ApiEnvelope<Raw>>(`/orders/${orderId}/chat`, payload);
  const message = normalizeChatMessage(unwrap(data));
  if (!message) throw new Error('chat: malformed message in send response');
  return message;
}

/** `POST /orders/{order}/chat/read` — never moves the read position backwards. */
export async function markOrderChatRead(orderId: number | string, lastReadId: number): Promise<void> {
  await apiClient.post(`/orders/${orderId}/chat/read`, { last_read_id: lastReadId });
}

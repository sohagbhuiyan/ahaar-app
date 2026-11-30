/**
 * The chat thread as the screen draws it: server messages merged by id, the
 * optimistic outbox reconciled by `client_id`, and "seen" ticks from the
 * rider's read position. Pure, so every rule is unit-tested.
 */
import type { ChatMessage, ChatMeta, ChatSendPayload } from '../api/types/chat';
import type { Tracking } from '../api/types/tracking';
import type { ChatFailure } from './errors';

/** A message this device is sending, or failed to send. */
export interface OutboxEntry {
  client_id: string;
  /** Re-sent as is on retry, so the server can dedupe it. */
  payload: ChatSendPayload;
  /** What the bubble shows (a quick reply's translated text). */
  text: string;
  /** Local ISO time, for the bubble until the server's arrives. */
  created_at: string;
  status: 'sending' | 'failed';
  failure: ChatFailure | null;
}

export type BubbleStatus = 'sending' | 'sent' | 'seen' | 'failed';

export interface ChatBubble {
  /** Stable across the optimistic → server hand-over (the `client_id` when there is one). */
  key: string;
  id: number | null;
  client_id: string | null;
  mine: boolean;
  text: string;
  created_at: string | null;
  /** The rider's messages are always `sent`. */
  status: BubbleStatus;
  failure: ChatFailure | null;
}

/** Union by id (the newer copy wins), oldest first. */
export function mergeMessages(existing: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return existing as ChatMessage[];
  const byId = new Map<number, ChatMessage>();
  for (const message of existing) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** The `after_id` for the next poll; null before the first message. */
export function lastMessageId(messages: readonly ChatMessage[]): number | null {
  let last: number | null = null;
  for (const message of messages) if (last === null || message.id > last) last = message.id;
  return last;
}

/** A message of mine the rider has read. */
export function isSeen(message: Pick<ChatMessage, 'id' | 'mine'>, otherLastReadId: number | null): boolean {
  return message.mine && otherLastReadId !== null && message.id <= otherLastReadId;
}

/** Outbox entries the server doesn't hold yet (a poll can deliver one before its POST answers). */
export function pendingOutbox(outbox: readonly OutboxEntry[], messages: readonly ChatMessage[]): OutboxEntry[] {
  if (outbox.length === 0) return [];
  const delivered = new Set(messages.map((m) => m.client_id).filter((id): id is string => id !== null));
  return outbox.filter((entry) => !delivered.has(entry.client_id));
}

/** Oldest first: the thread, then what is still on its way. */
export function buildBubbles(
  messages: readonly ChatMessage[],
  outbox: readonly OutboxEntry[],
  otherLastReadId: number | null,
): ChatBubble[] {
  const sent: ChatBubble[] = messages.map((message) => ({
    key: message.client_id ? `c:${message.client_id}` : `m:${message.id}`,
    id: message.id,
    client_id: message.client_id,
    mine: message.mine,
    text: message.text,
    created_at: message.created_at,
    status: isSeen(message, otherLastReadId) ? 'seen' : 'sent',
    failure: null,
  }));
  const pending: ChatBubble[] = pendingOutbox(outbox, messages).map((entry) => ({
    key: `c:${entry.client_id}`,
    id: null,
    client_id: entry.client_id,
    mine: true,
    text: entry.text,
    created_at: entry.created_at,
    status: entry.status,
    failure: entry.failure,
  }));
  return [...sent, ...pending];
}

export function markOutbox(
  outbox: readonly OutboxEntry[],
  clientId: string,
  patch: Pick<OutboxEntry, 'status' | 'failure'>,
): OutboxEntry[] {
  return outbox.map((entry) => (entry.client_id === clientId ? { ...entry, ...patch } : entry));
}

/** Trimmed text that fits, or null when there is nothing (or too much) to send. */
export function sendableText(text: string, maxLength: number): string | null {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

/** Show the counter once the draft is this close to the limit. */
export const COUNTER_THRESHOLD = 50;

export function shouldShowCounter(length: number, maxLength: number): boolean {
  return length >= maxLength - COUNTER_THRESHOLD;
}

/**
 * The tracking payload's `chat` after this device read the thread: nothing
 * unread any more (reading marks it read), and the freshest state. A payload
 * without a chat stays as it is.
 */
export function syncTrackingChat(tracking: Tracking | undefined, meta: ChatMeta): Tracking | undefined {
  if (!tracking?.chat) return tracking;
  const next = {
    ...tracking.chat,
    unread: 0,
    state: meta.state,
    can_send: meta.can_send,
    closes_at: meta.closes_at,
    poll_seconds: meta.poll_seconds,
  };
  const same = (Object.keys(next) as (keyof typeof next)[]).every((k) => next[k] === tracking.chat![k]);
  return same ? tracking : { ...tracking, chat: next };
}

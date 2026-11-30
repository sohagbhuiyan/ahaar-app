/**
 * When the chat screen polls, and what it should show. Pure.
 *
 * Contract (`docs/chat-api.md`, "Client transport guidance"): poll
 * `after_id` every `poll_seconds` while the chat screen is open and the app is
 * in the foreground; stop when blurred or backgrounded, and after `closes_at`.
 */
import type { ChatMeta, ChatState } from '../api/types/chat';
import { stateForFailure, type ChatFailure } from './errors';

/** What the server sends today; used when a payload carries none. */
export const DEFAULT_CHAT_POLL_MS = 4 * 1000;
/** Never faster than this, whatever the payload says. */
export const MIN_CHAT_POLL_MS = 2 * 1000;

/** `closes_at` has passed (an unparsable stamp never closes the thread on its own). */
export function isPastClose(closesAt: string | null | undefined, now: number): boolean {
  if (!closesAt) return false;
  const at = Date.parse(closesAt);
  return Number.isFinite(at) && now >= at;
}

/**
 * Where the thread stands for the screen. A failure the server answered with
 * (410, 409, 403) outranks the last good meta; `closes_at` passing closes a
 * read-only thread without asking.
 */
export type ChatAvailability = ChatState | 'not_participant' | 'loading' | 'error';

export function chatAvailability(
  meta: ChatMeta | undefined,
  failure: ChatFailure | null,
  now: number,
): ChatAvailability {
  const proven = stateForFailure(failure);
  if (proven) return proven;
  if (!meta) return failure ? 'error' : 'loading';
  if (isPastClose(meta.closes_at, now)) return 'closed';
  return meta.state;
}

/** The refetch interval in ms, or `false` to stop polling. */
export function chatPollInterval(
  meta: ChatMeta | undefined,
  { visible, failure, now }: { visible: boolean; failure: ChatFailure | null; now: number },
): number | false {
  if (!visible || !meta) return false;
  const availability = chatAvailability(meta, failure, now);
  if (availability !== 'open' && availability !== 'read_only') return false;
  const ms = meta.poll_seconds ? meta.poll_seconds * 1000 : DEFAULT_CHAT_POLL_MS;
  return Math.max(MIN_CHAT_POLL_MS, ms);
}

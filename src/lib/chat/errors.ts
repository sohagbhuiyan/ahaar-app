/**
 * What a failed chat request means for the screen. Pure.
 *
 * The server's `reason` wins (see `ChatException` in the backend); the HTTP
 * status is the fallback, for a refusal without one (Laravel's own throttle
 * answers a bare 429).
 */
import { isApiError } from '../api/types/common';
import type { ChatState } from '../api/types/chat';

export type ChatFailure =
  | 'read_only'
  | 'closed'
  | 'unavailable'
  | 'not_participant'
  | 'rate_limited'
  | 'invalid_message'
  | 'network'
  | 'unknown';

const BY_REASON: Record<string, ChatFailure> = {
  chat_read_only: 'read_only',
  chat_closed: 'closed',
  chat_unavailable: 'unavailable',
  not_participant: 'not_participant',
  rate_limited: 'rate_limited',
  invalid_message: 'invalid_message',
};

export function chatFailure(error: unknown): ChatFailure {
  if (!isApiError(error)) return 'unknown';
  const byReason = error.reason ? BY_REASON[error.reason] : undefined;
  if (byReason) return byReason;
  if (error.code === 'network' || error.code === 'timeout') return 'network';
  switch (error.status) {
    case 410:
      return 'closed';
    case 403:
      return 'not_participant';
    case 429:
      return 'rate_limited';
    case 422:
      return 'invalid_message';
    default:
      return 'unknown';
  }
}

/** Worth trying again as it is: the same `client_id`, a moment later. */
export function isRetryableFailure(failure: ChatFailure): boolean {
  return failure === 'network' || failure === 'rate_limited' || failure === 'unknown';
}

/**
 * The thread itself has moved on (finished, closed, handed to another rider):
 * re-read it and stop offering the composer, instead of retrying.
 */
export function endsThread(failure: ChatFailure): boolean {
  return (
    failure === 'read_only' ||
    failure === 'closed' ||
    failure === 'unavailable' ||
    failure === 'not_participant'
  );
}

/** The thread state a failure proves, if any. */
export function stateForFailure(failure: ChatFailure | null): ChatState | 'not_participant' | null {
  switch (failure) {
    case 'read_only':
    case 'closed':
    case 'unavailable':
    case 'not_participant':
      return failure;
    default:
      return null;
  }
}

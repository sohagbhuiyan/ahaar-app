/**
 * The rider chat of one instant order — the one place that owns its transport.
 *
 * Phase 1 is polling: a full read when the screen mounts, then `after_id`
 * reads every `meta.poll_seconds`, only while the chat screen is focused (the
 * caller passes `focused`; hooks stay router-free) and the app is in front,
 * and never once the thread is closed or past `closes_at`. A realtime channel
 * can replace the query later without the screen noticing: it only reads the
 * values returned below.
 *
 * Sending is optimistic: each message gets a `client_id`, shows at once as
 * `sending`, and is reconciled by that id whether the POST or a poll brings
 * the server's copy first. A failed send stays as `failed`; retry re-sends
 * the same `client_id`, so the server never stores it twice.
 *
 * Every successful read marks the thread read on the server, so the tracking
 * payload's `chat.unread` (the entry button's badge) is zeroed in the cache
 * right away instead of waiting for the next tracking poll.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import * as chatApi from '../../api/endpoints/chat';
import type { ChatMeta, ChatTemplate, ChatThread } from '../../api/types/chat';
import type { Tracking } from '../../api/types/tracking';
import { clearActiveChat, setActiveChat } from '../../chat/activeChat';
import { chatFailure, endsThread, isRetryableFailure, type ChatFailure } from '../../chat/errors';
import { chatAvailability, chatPollInterval, type ChatAvailability } from '../../chat/polling';
import {
  buildBubbles,
  lastMessageId,
  markOutbox,
  mergeMessages,
  sendableText,
  syncTrackingChat,
  type ChatBubble,
  type OutboxEntry,
} from '../../chat/thread';
import { uuidV4 } from '../../id';
import { queryKeys } from '../keys';
import { useAppActive } from './useTracking';
import { useIsSignedIn } from './useIsSignedIn';

/** A full page may hide more right behind it; read on, up to this many pages in one go. */
const MAX_PAGES_PER_READ = 5;

export type ChatDraft = { text: string } | { template: ChatTemplate };

export interface UseOrderChatOptions {
  /** The chat screen is focused. Default true. */
  focused?: boolean;
  /** A send failed: the screen decides how to say so (a toast). */
  onSendError?: (failure: ChatFailure) => void;
}

export interface OrderChat {
  bubbles: ChatBubble[];
  meta: ChatMeta | undefined;
  availability: ChatAvailability;
  /** Open, and the server says this side may write. */
  canSend: boolean;
  /** The last read failed (thread state failures are in `availability`). */
  failure: ChatFailure | null;
  isLoading: boolean;
  refetch: () => void;
  /** False when there is nothing to send (empty, too long, or the chat isn't open). */
  send: (draft: ChatDraft) => boolean;
  retry: (clientId: string) => void;
  discard: (clientId: string) => void;
}

/** Messages after `afterId`, following full pages so a long gap lands in one read. */
async function readSince(orderId: string | number, afterId: number | null): Promise<ChatThread> {
  let page = await chatApi.getOrderChat(orderId, afterId);
  let messages = page.messages;
  for (let n = 1; n < MAX_PAGES_PER_READ && page.messages.length >= chatApi.CHAT_PAGE_SIZE; n++) {
    page = await chatApi.getOrderChat(orderId, lastMessageId(messages));
    messages = mergeMessages(messages, page.messages);
  }
  return { messages, meta: page.meta };
}

export function useOrderChat(
  orderId: string | number | undefined,
  { focused = true, onSendError }: UseOrderChatOptions = {},
): OrderChat {
  const queryClient = useQueryClient();
  const signedIn = useIsSignedIn();
  const appActive = useAppActive();
  const valid = orderId !== undefined && orderId !== '';
  const id = valid ? String(orderId) : '';
  const visible = focused && appActive && valid;
  const chatKey = useMemo(() => queryKeys.orders.chat(id), [id]);

  // The first read of each visit is a full one: a thread belongs to its rider,
  // and a re-dispatched order starts an empty one the cache knows nothing of.
  const fullReadDone = useRef(false);

  const query = useQuery({
    queryKey: chatKey,
    enabled: signedIn && valid,
    // A private conversation, short-lived by design: never written to disk.
    meta: { persist: false },
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async (): Promise<ChatThread> => {
      const previous = fullReadDone.current ? queryClient.getQueryData<ChatThread>(chatKey) : undefined;
      const fresh = await readSince(id, previous ? lastMessageId(previous.messages) : null);
      fullReadDone.current = true;
      queryClient.setQueryData<Tracking>(queryKeys.orders.tracking(id), (tracking) =>
        syncTrackingChat(tracking, fresh.meta),
      );
      return {
        messages: mergeMessages(previous?.messages ?? [], fresh.messages),
        meta: fresh.meta,
      };
    },
    refetchInterval: (q) =>
      chatPollInterval(q.state.data?.meta, {
        visible,
        failure: q.state.error ? chatFailure(q.state.error) : null,
        now: Date.now(),
      }),
    refetchIntervalInBackground: false,
    retry: (count, error) => count < 1 && isRetryableFailure(chatFailure(error)),
  });

  // Tell the push handler this conversation is on screen.
  useEffect(() => {
    if (!visible) return;
    setActiveChat(id);
    return () => clearActiveChat(id);
  }, [visible, id]);

  // `closes_at` passing needs a re-render even when nothing else changes.
  const closesAt = query.data?.meta.closes_at ?? null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!closesAt) return;
    const wait = Date.parse(closesAt) - Date.now();
    if (!Number.isFinite(wait)) return;
    // Already past: tick on the next turn, so a clock read never happens during render.
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(wait, 0) + 500, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [closesAt]);

  const [outbox, setOutbox] = useState<OutboxEntry[]>([]);
  const onSendErrorRef = useRef(onSendError);
  useEffect(() => {
    onSendErrorRef.current = onSendError;
  }, [onSendError]);

  const deliver = useCallback(
    async (entry: OutboxEntry) => {
      try {
        const message = await chatApi.sendOrderChatMessage(id, entry.payload);
        queryClient.setQueryData<ChatThread>(chatKey, (thread) =>
          thread ? { ...thread, messages: mergeMessages(thread.messages, [message]) } : thread,
        );
        setOutbox((current) => current.filter((e) => e.client_id !== entry.client_id));
      } catch (error) {
        const failure = chatFailure(error);
        setOutbox((current) => markOutbox(current, entry.client_id, { status: 'failed', failure }));
        onSendErrorRef.current?.(failure);
        // The thread moved on under us: re-read it so the banner and composer follow.
        if (endsThread(failure)) void queryClient.invalidateQueries({ queryKey: chatKey });
      }
    },
    [id, chatKey, queryClient],
  );

  const meta = query.data?.meta;
  const failure = query.error ? chatFailure(query.error) : null;
  const availability = chatAvailability(meta, failure, now);
  const canSend = availability === 'open' && Boolean(meta?.can_send);
  const maxLength = meta?.max_length ?? chatApi.CHAT_MAX_LENGTH;

  const send = useCallback(
    (draft: ChatDraft): boolean => {
      if (!canSend) return false;
      const clientId = uuidV4();
      let entry: OutboxEntry;
      if ('template' in draft) {
        entry = {
          client_id: clientId,
          payload: { template_code: draft.template.code, client_id: clientId },
          text: draft.template.text,
          created_at: new Date().toISOString(),
          status: 'sending',
          failure: null,
        };
      } else {
        const body = sendableText(draft.text, maxLength);
        if (!body) return false;
        entry = {
          client_id: clientId,
          payload: { body, client_id: clientId },
          text: body,
          created_at: new Date().toISOString(),
          status: 'sending',
          failure: null,
        };
      }
      setOutbox((current) => [...current, entry]);
      void deliver(entry);
      return true;
    },
    [canSend, maxLength, deliver],
  );

  const retry = useCallback(
    (clientId: string) => {
      const entry = outbox.find((e) => e.client_id === clientId);
      if (!entry || entry.status !== 'failed' || !canSend) return;
      setOutbox((current) => markOutbox(current, clientId, { status: 'sending', failure: null }));
      void deliver({ ...entry, status: 'sending', failure: null });
    },
    [outbox, canSend, deliver],
  );

  const discard = useCallback((clientId: string) => {
    setOutbox((current) => current.filter((e) => e.client_id !== clientId));
  }, []);

  const messages = query.data?.messages;
  const otherLastReadId = meta?.other_last_read_id ?? null;
  const bubbles = useMemo(
    () => buildBubbles(messages ?? [], outbox, otherLastReadId),
    [messages, outbox, otherLastReadId],
  );

  const { refetch: refetchQuery } = query;
  const refetch = useCallback(() => {
    void refetchQuery();
  }, [refetchQuery]);

  return {
    bubbles,
    meta,
    availability,
    canSend,
    failure,
    isLoading: query.isLoading,
    refetch,
    send,
    retry,
    discard,
  };
}

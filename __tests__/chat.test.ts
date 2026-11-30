import { QueryClient } from '@tanstack/react-query';

import {
  normalizeChatMeta,
  normalizeChatSummary,
  normalizeChatThread,
} from '@/lib/api/endpoints/chat';
import { normalizeTracking } from '@/lib/api/endpoints/tracking';
import type { ChatMessage, ChatMeta } from '@/lib/api/types/chat';
import type { ApiError } from '@/lib/api/types/common';
import { clearActiveChat, getActiveChat, setActiveChat } from '@/lib/chat/activeChat';
import { chatFailure, endsThread, isRetryableFailure } from '@/lib/chat/errors';
import { chatAvailability, chatPollInterval, MIN_CHAT_POLL_MS } from '@/lib/chat/polling';
import {
  buildBubbles,
  isSeen,
  lastMessageId,
  markOutbox,
  mergeMessages,
  pendingOutbox,
  sendableText,
  shouldShowCounter,
  syncTrackingChat,
  type OutboxEntry,
} from '@/lib/chat/thread';
import { uuidV4 } from '@/lib/id';
import {
  invalidateForPush,
  parsePushData,
  pushAddsInboxRow,
  routeForPush,
  shouldPresentPush,
} from '@/lib/notifications/routing';
import { queryKeys } from '@/lib/query/keys';

const msg = (id: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  mine: false,
  sender_role: 'rider',
  kind: 'text',
  text: `m${id}`,
  template_code: null,
  client_id: null,
  created_at: '2026-12-01T18:00:00+03:00',
  ...over,
});

const meta = (over: Partial<ChatMeta> = {}): ChatMeta => ({
  ...normalizeChatMeta({ state: 'open', can_send: true, poll_seconds: 4, max_length: 500 }),
  ...over,
});

const outboxEntry = (clientId: string, over: Partial<OutboxEntry> = {}): OutboxEntry => ({
  client_id: clientId,
  payload: { body: 'hi', client_id: clientId },
  text: 'hi',
  created_at: '2026-12-01T18:05:00+03:00',
  status: 'sending',
  failure: null,
  ...over,
});

const apiError = (status: number, reason?: string, code: ApiError['code'] = 'unknown'): ApiError => ({
  message: 'x',
  status,
  code,
  reason,
});

describe('chat normalizers', () => {
  it('reads the contract thread and drops messages without an id', () => {
    const thread = normalizeChatThread({
      messages: [
        { id: 12, mine: false, sender_role: 'rider', kind: 'template', text: 'أنا أمام عنوانك.', template_code: 'outside', client_id: null, created_at: '2026-12-01T18:02:11+03:00' },
        { mine: true, text: 'no id' },
      ],
      meta: {
        state: 'open', can_send: true, closes_at: null, poll_seconds: 4, max_length: 500,
        my_role: 'customer', other_last_read_id: 11,
        counterpart: { role: 'rider', name: 'Tariq' },
        templates: [{ code: 'coming_down', text: 'I am coming down now.' }, { code: '' }],
      },
    });
    expect(thread.messages).toHaveLength(1);
    expect(thread.messages[0]).toMatchObject({ id: 12, kind: 'template', template_code: 'outside' });
    expect(thread.meta).toMatchObject({
      state: 'open',
      can_send: true,
      other_last_read_id: 11,
      counterpart: { role: 'rider', name: 'Tariq' },
      templates: [{ code: 'coming_down', text: 'I am coming down now.' }],
    });
  });

  it('never lets a non-open thread send, and treats an unknown state as unavailable', () => {
    expect(normalizeChatMeta({ state: 'read_only', can_send: true }).can_send).toBe(false);
    expect(normalizeChatMeta({ state: 'weird' }).state).toBe('unavailable');
    expect(normalizeChatMeta({}).max_length).toBe(500);
  });

  it('reads the tracking badge, null when absent', () => {
    expect(normalizeChatSummary(null)).toBeNull();
    expect(normalizeChatSummary({ state: 'open', can_send: true, unread: '2', poll_seconds: 0 })).toEqual({
      state: 'open', can_send: true, unread: 2, closes_at: null, poll_seconds: null,
    });
    expect(normalizeTracking({ id: 1, status: 'on_the_way' }).chat).toBeNull();
    expect(normalizeTracking({ id: 1, chat: { state: 'open', unread: 1 } }).chat?.unread).toBe(1);
  });
});

describe('merge, dedupe and order', () => {
  it('unions by id, the newer copy wins, oldest first', () => {
    const merged = mergeMessages([msg(3), msg(1)], [msg(2), msg(3, { text: 'edited' })]);
    expect(merged.map((m) => m.id)).toEqual([1, 2, 3]);
    expect(merged[2].text).toBe('edited');
  });

  it('keeps the same array when nothing came in', () => {
    const existing = [msg(1)];
    expect(mergeMessages(existing, [])).toBe(existing);
  });

  it('finds the after_id for the next poll', () => {
    expect(lastMessageId([])).toBeNull();
    expect(lastMessageId([msg(4), msg(9), msg(2)])).toBe(9);
  });
});

describe('optimistic reconcile by client_id', () => {
  it('hides an outbox entry once the server holds its client_id, whichever arrives first', () => {
    const outbox = [outboxEntry('a'), outboxEntry('b')];
    const messages = [msg(5, { mine: true, client_id: 'a' })];
    expect(pendingOutbox(outbox, messages).map((e) => e.client_id)).toEqual(['b']);
  });

  it('keeps the bubble key stable across the hand-over', () => {
    const before = buildBubbles([], [outboxEntry('a')], null);
    const after = buildBubbles([msg(5, { mine: true, client_id: 'a' })], [outboxEntry('a')], null);
    expect(before.map((b) => b.key)).toEqual(['c:a']);
    expect(after.map((b) => b.key)).toEqual(['c:a']);
    expect(after[0]).toMatchObject({ id: 5, status: 'sent' });
  });

  it('draws the thread first, then what is still sending or failed', () => {
    const bubbles = buildBubbles(
      [msg(1), msg(2, { mine: true })],
      [outboxEntry('x', { status: 'failed', failure: 'network' })],
      null,
    );
    expect(bubbles.map((b) => [b.key, b.status])).toEqual([
      ['m:1', 'sent'],
      ['m:2', 'sent'],
      ['c:x', 'failed'],
    ]);
  });

  it('marks one entry without touching the rest', () => {
    const next = markOutbox([outboxEntry('a'), outboxEntry('b')], 'b', { status: 'failed', failure: 'rate_limited' });
    expect(next.map((e) => e.status)).toEqual(['sending', 'failed']);
    expect(next[1].failure).toBe('rate_limited');
  });

  it('trims, refuses empty or over-long text, and shows a counter near the limit', () => {
    expect(sendableText('  hi  ', 500)).toBe('hi');
    expect(sendableText('   ', 500)).toBeNull();
    expect(sendableText('x'.repeat(501), 500)).toBeNull();
    expect(shouldShowCounter(449, 500)).toBe(false);
    expect(shouldShowCounter(450, 500)).toBe(true);
  });

  it('makes unique v4 ids', () => {
    const ids = new Set(Array.from({ length: 200 }, uuidV4));
    expect(ids.size).toBe(200);
    expect([...ids][0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('seen ticks', () => {
  it('ticks my messages up to other_last_read_id, never the rider’s', () => {
    expect(isSeen({ id: 4, mine: true }, 4)).toBe(true);
    expect(isSeen({ id: 5, mine: true }, 4)).toBe(false);
    expect(isSeen({ id: 3, mine: false }, 4)).toBe(false);
    expect(isSeen({ id: 3, mine: true }, null)).toBe(false);
    const bubbles = buildBubbles([msg(3, { mine: true }), msg(4), msg(5, { mine: true })], [], 4);
    expect(bubbles.map((b) => b.status)).toEqual(['seen', 'sent', 'sent']);
  });
});

describe('polling predicate', () => {
  const now = Date.parse('2026-12-01T18:00:00Z');

  it('polls at poll_seconds while visible and open or read-only', () => {
    expect(chatPollInterval(meta(), { visible: true, failure: null, now })).toBe(4000);
    expect(chatPollInterval(meta({ state: 'read_only', can_send: false, closes_at: '2026-12-01T18:10:00Z' }), { visible: true, failure: null, now })).toBe(4000);
  });

  it('stops when hidden, before the first read, once closed or past closes_at', () => {
    expect(chatPollInterval(meta(), { visible: false, failure: null, now })).toBe(false);
    expect(chatPollInterval(undefined, { visible: true, failure: null, now })).toBe(false);
    expect(chatPollInterval(meta({ state: 'closed' }), { visible: true, failure: null, now })).toBe(false);
    expect(chatPollInterval(meta({ state: 'read_only', closes_at: '2026-12-01T17:59:59Z' }), { visible: true, failure: null, now })).toBe(false);
  });

  it('stops on a failure that ends the thread, keeps going through a network blip', () => {
    expect(chatPollInterval(meta(), { visible: true, failure: 'closed', now })).toBe(false);
    expect(chatPollInterval(meta(), { visible: true, failure: 'not_participant', now })).toBe(false);
    expect(chatPollInterval(meta(), { visible: true, failure: 'network', now })).toBe(4000);
  });

  it('never hot-loops', () => {
    expect(chatPollInterval(meta({ poll_seconds: 0.1 }), { visible: true, failure: null, now })).toBe(MIN_CHAT_POLL_MS);
  });

  it('derives what the screen shows', () => {
    expect(chatAvailability(undefined, null, now)).toBe('loading');
    expect(chatAvailability(undefined, 'network', now)).toBe('error');
    expect(chatAvailability(meta(), 'closed', now)).toBe('closed');
    expect(chatAvailability(meta({ state: 'read_only', closes_at: '2026-12-01T17:00:00Z' }), null, now)).toBe('closed');
    expect(chatAvailability(meta(), null, now)).toBe('open');
  });
});

describe('error mapping', () => {
  it('maps every contract reason', () => {
    expect(chatFailure(apiError(409, 'chat_read_only'))).toBe('read_only');
    expect(chatFailure(apiError(410, 'chat_closed'))).toBe('closed');
    expect(chatFailure(apiError(409, 'chat_unavailable'))).toBe('unavailable');
    expect(chatFailure(apiError(403, 'not_participant', 'forbidden'))).toBe('not_participant');
    expect(chatFailure(apiError(429, 'rate_limited', 'rate_limited'))).toBe('rate_limited');
    expect(chatFailure(apiError(422, 'invalid_message', 'validation'))).toBe('invalid_message');
  });

  it('falls back to the status, then the transport', () => {
    expect(chatFailure(apiError(429, undefined, 'rate_limited'))).toBe('rate_limited');
    expect(chatFailure(apiError(410))).toBe('closed');
    expect(chatFailure(apiError(0, undefined, 'network'))).toBe('network');
    expect(chatFailure(apiError(0, undefined, 'timeout'))).toBe('network');
    expect(chatFailure(apiError(500, undefined, 'server'))).toBe('unknown');
    expect(chatFailure(new Error('boom'))).toBe('unknown');
  });

  it('retries transient failures only, and re-reads when the thread moved on', () => {
    expect(['network', 'rate_limited', 'unknown'].every((f) => isRetryableFailure(f as never))).toBe(true);
    expect(isRetryableFailure('invalid_message')).toBe(false);
    expect(isRetryableFailure('read_only')).toBe(false);
    expect(['read_only', 'closed', 'unavailable', 'not_participant'].every((f) => endsThread(f as never))).toBe(true);
    expect(endsThread('network')).toBe(false);
  });
});

describe('tracking badge sync', () => {
  const tracking = normalizeTracking({ id: 7, status: 'on_the_way', chat: { state: 'open', can_send: true, unread: 3, poll_seconds: 4 } });

  it('zeroes unread and takes the fresh state after a read', () => {
    const next = syncTrackingChat(tracking, meta({ state: 'read_only', can_send: false, closes_at: '2026-12-01T18:15:00Z' }));
    expect(next?.chat).toEqual({ state: 'read_only', can_send: false, unread: 0, closes_at: '2026-12-01T18:15:00Z', poll_seconds: 4 });
  });

  it('keeps the same object when nothing changed, and leaves a chat-less payload alone', () => {
    const read = syncTrackingChat(tracking, meta())!;
    expect(syncTrackingChat(read, meta())).toBe(read);
    const none = normalizeTracking({ id: 7, status: 'on_the_way' });
    expect(syncTrackingChat(none, meta())).toBe(none);
    expect(syncTrackingChat(undefined, meta())).toBeUndefined();
  });
});

describe('chat push', () => {
  it('parses chat.message and opens that order’s chat', () => {
    const data = parsePushData({ type: 'chat.message', order_id: '42', message_id: '12' });
    expect(data).toEqual({ type: 'chat.message', order_id: '42', message_id: '12' });
    expect(parsePushData({ type: 'chat.message', order_id: 'x' })).toBeNull();
    expect(routeForPush(data!)).toEqual({ pathname: '/orders/[id]/chat', params: { id: '42' } });
  });

  it('refetches the chat and the tracking badge, not the order or the inbox', () => {
    const client = new QueryClient();
    const spy = jest.spyOn(client, 'invalidateQueries');
    invalidateForPush(client, { type: 'chat.message', order_id: '42' });
    expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([queryKeys.orders.chat('42'), queryKeys.orders.tracking('42')]);
    const content = { title: 'Message from your rider', body: 'Outside' };
    expect(pushAddsInboxRow(content, { type: 'chat.message', order_id: '42' })).toBe(false);
    expect(pushAddsInboxRow(content, { type: 'order.status', order_id: '42' })).toBe(true);
  });

  it('shows no banner for the chat already on screen, and the usual one otherwise', () => {
    const content = { title: 'Message from your rider', body: 'Outside', data: { type: 'chat.message', order_id: '42' } };
    expect(shouldPresentPush(content, '42')).toBe(false);
    expect(shouldPresentPush(content, '7')).toBe(true);
    expect(shouldPresentPush(content, null)).toBe(true);
    expect(shouldPresentPush({ title: '', body: '', data: {} }, null)).toBe(false);
    expect(shouldPresentPush({ title: 'Order', body: 'Picked up', data: { type: 'order.status', order_id: '42' } }, '42')).toBe(true);
  });

  it('tracks only one open chat, and only clears its own entry', () => {
    setActiveChat(42);
    setActiveChat('7');
    clearActiveChat('42');
    expect(getActiveChat()).toBe('7');
    clearActiveChat(7);
    expect(getActiveChat()).toBeNull();
  });
});

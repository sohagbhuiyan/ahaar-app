/**
 * What a customer push means for the app: which caches go stale, and which
 * screen a tap opens. Pure, so it's tested without a device.
 *
 *   order.status    { order_id, status }     → order + list + tracking; tap → orders/[id]
 *   delivery.status { delivery_id, status }  → delivery + list + tracking; tap → deliveries/[id]
 *   payment.expired { order_id | subscription_id } → unpaid bKash / Nagad cancelled; tap → order / plan
 *   support.message { thread_id, status }    → my support conversations; tap → support/[id]
 *   chat.message    { order_id, message_id } → chat + tracking (badge); tap → orders/[id]/chat;
 *                                              no banner while that chat is on screen
 *   subscription.renewal   { subscription_id, kind } → plans; tap → subscriptions/[id]/renew
 *   subscription.renewed   { subscription_id, kind } → plans; tap → subscriptions/[id]
 *   subscription.cancelled { subscription_id, kind } → plans; tap → subscriptions/[id]
 *
 * `status` is informational only and never changes the routing: for orders a
 * delivery_status or the kitchen's `preparing` / `ready_for_pickup`; for
 * deliveries `rider_assigned`, `out_for_delivery`, `next_stop`, `delivered`,
 * `failed_attempt`. An unknown status is still a valid push.
 *
 * Any other `type` (or a malformed one) is ignored: the API may add types
 * this build doesn't know.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { AppNotification } from '../api/types/notification';
import type { PushData } from '../api/types/tracking';
import { queryKeys } from '../query/keys';

const isId = (value: unknown): value is string | number =>
  (typeof value === 'string' && /^\d+$/.test(value)) ||
  (typeof value === 'number' && Number.isInteger(value) && value > 0);

/** FCM data values arrive as strings; tolerate numbers too. */
export function parsePushData(data: unknown): PushData | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const status = typeof d.status === 'string' ? d.status : undefined;

  if (d.type === 'order.status' && isId(d.order_id)) {
    return { type: 'order.status', order_id: String(d.order_id), status };
  }
  if (d.type === 'delivery.status' && isId(d.delivery_id)) {
    return { type: 'delivery.status', delivery_id: String(d.delivery_id), status };
  }
  // An unpaid bKash / Nagad order or plan was cancelled: open what it was.
  if (d.type === 'payment.expired') {
    if (isId(d.subscription_id)) {
      return { type: 'subscription.payment', subscription_id: String(d.subscription_id), status: 'expired' };
    }
    if (isId(d.order_id)) return { type: 'order.status', order_id: String(d.order_id), status: 'cancelled' };
  }
  // A plan's lifetime: reminders / win-back open the renew screen, the rest the plan.
  if (
    (d.type === 'subscription.renewal' || d.type === 'subscription.renewed' || d.type === 'subscription.cancelled') &&
    isId(d.subscription_id)
  ) {
    return {
      type: d.type,
      subscription_id: String(d.subscription_id),
      kind: typeof d.kind === 'string' ? d.kind : undefined,
    };
  }
  // The team answered a support conversation: open it, never the order it is about.
  if (d.type === 'support.message' && isId(d.thread_id)) {
    return { type: 'support.message', thread_id: String(d.thread_id), status };
  }
  if (d.type === 'chat.message' && isId(d.order_id)) {
    return {
      type: 'chat.message',
      order_id: String(d.order_id),
      message_id: isId(d.message_id) ? String(d.message_id) : undefined,
    };
  }
  return null;
}

/**
 * Whether a push arriving in the foreground shows its banner. A silent push
 * never does; a `chat.message` for the conversation already on screen
 * doesn't either (the open chat refetches instead).
 */
export function shouldPresentPush(
  content: { title?: string | null; body?: string | null; data?: unknown },
  activeChatOrderId: string | null,
): boolean {
  if (isSilentPush(content)) return false;
  const data = parsePushData(content.data);
  return !(data?.type === 'chat.message' && activeChatOrderId !== null && data.order_id === activeChatOrderId);
}

/** Chat pushes are never stored in the inbox, so they don't touch the bell. */
export function pushAddsInboxRow(
  content: { title?: string | null; body?: string | null },
  data: PushData | null,
): boolean {
  return !isSilentPush(content) && data?.type !== 'chat.message';
}

/**
 * A push that carries no title or body is a silent sync signal (the API never
 * stores those in the inbox either): refresh, but don't ring or show it.
 */
export function isSilentPush(content: { title?: string | null; body?: string | null }): boolean {
  return !content.title && !content.body;
}

/** The inbox and the bell's count — every visible push adds a row. */
export function invalidateInbox(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all() });
}

/**
 * An inbox row as the push it was, so a tap on it does what a tap on the push
 * did. Keyed on the ids rather than only `type`: an older row, or a type this
 * build doesn't know, still opens the order or meal it names.
 */
export function pushDataForNotification(notification: AppNotification): PushData | null {
  const status = notification.status ?? undefined;
  if (notification.type === 'support.message' && notification.thread_id) {
    return { type: 'support.message', thread_id: String(notification.thread_id), status };
  }
  if (
    (notification.type === 'subscription.renewal' ||
      notification.type === 'subscription.renewed' ||
      notification.type === 'subscription.cancelled') &&
    notification.subscription_id
  ) {
    return { type: notification.type, subscription_id: String(notification.subscription_id), kind: status };
  }
  if (notification.type === 'delivery.status' && notification.delivery_id) {
    return { type: 'delivery.status', delivery_id: String(notification.delivery_id), status };
  }
  if (notification.order_id) {
    return { type: 'order.status', order_id: String(notification.order_id), status };
  }
  if (notification.delivery_id) {
    return { type: 'delivery.status', delivery_id: String(notification.delivery_id), status };
  }
  return null;
}

/** "Refetch now" — the push is the server telling us something moved. */
export function invalidateForPush(queryClient: QueryClient, data: PushData): void {
  if (data.type === 'chat.message') {
    // The thread, if it is open; the tracking payload carries the unread badge.
    void queryClient.invalidateQueries({ queryKey: queryKeys.orders.chat(data.order_id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.orders.tracking(data.order_id) });
    return;
  }
  if (data.type === 'support.message') {
    void queryClient.invalidateQueries({ queryKey: queryKeys.support.all() });
    return;
  }
  if (
    data.type === 'subscription.payment' ||
    data.type === 'subscription.renewal' ||
    data.type === 'subscription.renewed' ||
    data.type === 'subscription.cancelled'
  ) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.subscription.all() });
    // A renewal that just started (or was cancelled) changes the days ahead.
    if (data.type !== 'subscription.renewal') void queryClient.invalidateQueries({ queryKey: queryKeys.menu.all() });
    return;
  }
  if (data.type === 'order.status') {
    void queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(data.order_id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.orders.list() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.orders.tracking(data.order_id) });
    return;
  }
  void queryClient.invalidateQueries({ queryKey: queryKeys.menu.detail(data.delivery_id) });
  // The day-by-day list (`['menu', 'deliveries', filters]`) — every filter.
  void queryClient.invalidateQueries({ queryKey: ['menu', 'deliveries'] });
  void queryClient.invalidateQueries({ queryKey: queryKeys.menu.tracking(data.delivery_id) });
}

export type PushRoute =
  | { pathname: '/orders/[id]'; params: { id: string } }
  | { pathname: '/orders/[id]/chat'; params: { id: string } }
  | { pathname: '/deliveries/[id]'; params: { id: string } }
  | { pathname: '/subscriptions/[id]'; params: { id: string } }
  | { pathname: '/subscriptions/[id]/renew'; params: { id: string } }
  | { pathname: '/support/[id]'; params: { id: string } };

export function routeForPush(data: PushData): PushRoute {
  switch (data.type) {
    case 'order.status':
      return { pathname: '/orders/[id]', params: { id: data.order_id } };
    case 'subscription.payment':
    case 'subscription.renewed':
    case 'subscription.cancelled':
      return { pathname: '/subscriptions/[id]', params: { id: data.subscription_id } };
    case 'subscription.renewal':
      return { pathname: '/subscriptions/[id]/renew', params: { id: data.subscription_id } };
    case 'support.message':
      return { pathname: '/support/[id]', params: { id: data.thread_id } };
    case 'chat.message':
      return { pathname: '/orders/[id]/chat', params: { id: data.order_id } };
    default:
      return { pathname: '/deliveries/[id]', params: { id: data.delivery_id } };
  }
}

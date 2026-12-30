/**
 * Centralised query-key factory.
 *
 * Every `useQuery` and every `invalidateQueries` call must build its key from
 * here — never a hand-rolled array. Keys are hierarchical so a broad
 * invalidation (`queryKeys.menu.all()`) sweeps every narrower key beneath it.
 *
 * Shape mirrors the web app's `ahaar/src/lib/queryKeys.ts`, minus everything
 * under `admin` — this app is user-facing only.
 */
import type { BoxesQuery, MatchesQuery } from '../api/endpoints/builder';
import type { QuotePayload } from '../api/types/builder';
import type { MenuItemFilters } from '../api/types/catalog';
import type { DeliveryFilters } from '../api/types/subscription';
import type { PageParams } from '../api/types/common';

export const queryKeys = {
  /**
   * Homepage CMS content — the sections and banners an admin configured for
   * this app. A public read, so it deliberately stays out of
   * PRIVATE_QUERY_ROOTS and survives a sign-out.
   */
  home: {
    all: () => ['home'] as const,
    content: () => ['home', 'content'] as const,
  },

  /** Public catalogue — subscription plans. */
  plans: {
    all: () => ['plans'] as const,
    list: () => ['plans', 'list'] as const,
    detail: (id: string | number) => ['plans', 'detail', String(id)] as const,
  },

  /** Public catalogue — delivery slots (lunch, dinner…). */
  deliverySlots: {
    all: () => ['delivery-slots'] as const,
    list: () => ['delivery-slots', 'list'] as const,
  },

  /** Public catalogue — menu items, behind the Foods tab. */
  foods: {
    all: () => ['foods'] as const,
    /** Every filter combination's list at once, for invalidation. */
    lists: () => ['foods', 'list'] as const,
    list: (filters?: MenuItemFilters) => ['foods', 'list', filters ?? {}] as const,
    /** Every page of the menu, for search and categories. */
    menu: () => ['foods', 'list', 'menu'] as const,
    detail: (id: string | number) => ['foods', 'detail', String(id)] as const,
    addons: () => ['foods', 'addons'] as const,
  },

  /**
   * The subscriber's day-by-day deliveries — the Menu tab. Not a catalogue:
   * these are the customer's own scheduled days.
   */
  menu: {
    all: () => ['menu'] as const,
    deliveries: (filters?: DeliveryFilters) =>
      ['menu', 'deliveries', filters ?? {}] as const,
    detail: (deliveryId: string | number) =>
      ['menu', 'deliveries', 'detail', String(deliveryId)] as const,
    /** Live tracking of one meal on a car route. */
    tracking: (deliveryId: string | number) =>
      ['menu', 'tracking', String(deliveryId)] as const,
  },

  subscription: {
    all: () => ['subscription'] as const,
    list: (params?: PageParams) => ['subscription', 'list', params ?? {}] as const,
    detail: (id: string | number) =>
      ['subscription', 'detail', String(id)] as const,
    /** The single most relevant subscription, derived from the list. */
    current: () => ['subscription', 'current'] as const,
    /** Upcoming meals that take extra food, with what is already on them. */
    extraOptions: (id: string | number) => ['subscription', 'extra-options', String(id)] as const,
    /** The renew / restart screen, priced for one plan (0 = the server's pick). */
    renewal: (id: string | number, planId?: number, addressId?: number, addresses?: { slot_id: number; address_id: number }[]) =>
      ['subscription', 'renewal', String(id), planId ?? 0, addressId ?? 0, addresses ?? []] as const,
  },

  /** Entitlement quota (per item, per week). Not kitchen capacity. */
  quota: {
    all: () => ['quota'] as const,
    bySubscription: (subscriptionId: string | number) =>
      ['quota', 'subscription', String(subscriptionId)] as const,
  },

  /**
   * The subscription builder: public, usable before signing in. Answers include
   * allergies, so nothing below `options` is written to disk (see `useBuilder`).
   */
  builder: {
    all: () => ['builder'] as const,
    options: () => ['builder', 'options'] as const,
    matches: (answers: MatchesQuery | null) =>
      ['builder', 'matches', answers] as const,
    boxes: (params: BoxesQuery | null) => ['builder', 'boxes', params] as const,
    quote: (payload: QuotePayload | null) => ['builder', 'quote', payload] as const,
  },

  /**
   * Meal swapping.
   *
   * A swap changes two meals on two days, so anything it can touch is
   * invalidated together — refreshing only the delivery the customer was
   * looking at would leave the other end of the exchange stale.
   */
  swap: {
    all: () => ['swap'] as const,
    options: (deliveryId: string | number) =>
      ['swap', 'options', String(deliveryId)] as const,
    boxes: (deliveryId: string | number) => ['swap', 'boxes', String(deliveryId)] as const,

    history: (subscriptionId: string | number) =>
      ['swap', 'history', String(subscriptionId)] as const,
  },

  /** The whole plan, day by day and meal by meal. */
  schedule: {
    all: () => ['schedule'] as const,
    bySubscription: (subscriptionId: string | number, week?: number) =>
      ['schedule', String(subscriptionId), week ?? 'all'] as const,
  },

  /** Bundles sold outside the subscription. A public catalogue read. */
  packages: {
    all: () => ['packages'] as const,
    list: () => ['packages', 'list'] as const,
    detail: (id: string | number) => ['packages', 'detail', String(id)] as const,
  },

  /**
   * Kitchen videos and their comments. Public reads, so not private — but a
   * comments page carries `is_mine`, which depends on who asked, so its key
   * includes the viewer. Signing in or out reads a fresh page rather than
   * showing somebody else's Delete buttons.
   */
  media: {
    all: () => ['media'] as const,
    list: () => ['media', 'list'] as const,
    detail: (id: string | number) => ['media', 'detail', String(id)] as const,
    /** Every video's comments, for a pull-to-refresh on the Media tab. */
    allComments: () => ['media', 'comments'] as const,
    /** Every viewer's copy of one video's comments. */
    comments: (videoId: string | number) =>
      ['media', 'comments', String(videoId)] as const,
    commentsFor: (videoId: string | number, viewerId: number | null) =>
      ['media', 'comments', String(videoId), viewerId ?? 'guest'] as const,
  },

  orders: {
    all: () => ['orders'] as const,
    /**
     * One key for the whole history — `GET /orders` takes no filter params, so
     * a per-filter key would just duplicate the same bytes under new names.
     */
    list: () => ['orders', 'list'] as const,
    detail: (id: string | number) => ['orders', 'detail', String(id)] as const,
    /** What a basket of extras would cost on one meal. */
    quote: (payload: unknown) => ['orders', 'quote', payload] as const,
    /** Live tracking of one instant order. Under `orders`, so sign-out sweeps it. */
    tracking: (id: string | number) => ['orders', 'tracking', String(id)] as const,
    /** The rider chat of one instant order. Under `orders`, so sign-out sweeps it. */
    chat: (id: string | number) => ['orders', 'chat', String(id)] as const,
  },

  /**
   * The inbox behind the Home bell. One customer's own messages, so private:
   * sign-out sweeps it.
   */
  notifications: {
    all: () => ['notifications'] as const,
    list: () => ['notifications', 'list'] as const,
    unreadCount: () => ['notifications', 'unread-count'] as const,
  },

  /** The customer's own charge history. */
  payments: {
    all: () => ['payments'] as const,
    list: () => ['payments', 'list'] as const,
    detail: (id: string | number) => ['payments', 'detail', String(id)] as const,
    methods: () => ['payment-methods'] as const,
  },

  /** The customer's kept cards (no tokens; see api/endpoints/savedCards). */
  savedCards: {
    all: () => ['saved-cards'] as const,
    list: () => ['saved-cards', 'list'] as const,
  },

  profile: {
    all: () => ['profile'] as const,
    me: () => ['profile', 'me'] as const,
    addresses: () => ['profile', 'addresses'] as const,
  },

  /** Conversations with the AHAAR team. Private: sign-out sweeps them. */
  support: {
    all: () => ['support'] as const,
    list: () => ['support', 'list'] as const,
    thread: (id: string | number) => ['support', 'thread', String(id)] as const,
  },

  /** Add-ons per delivery. Stubbed until the backend ships them. */
  addons: {
    all: () => ['addons'] as const,
    byDelivery: (deliveryId: string | number) =>
      ['addons', 'delivery', String(deliveryId)] as const,
  },
} as const;

export type QueryKeys = typeof queryKeys;

/**
 * Query roots that belong to *one signed-in customer*.
 *
 * Everything listed here sits behind `auth:sanctum` on the API and must be
 * evicted when a session ends — on sign-out, and on the 401 that means a token
 * was revoked. What is *not* listed is just as deliberate: `plans`,
 * `delivery-slots` and `foods` are public reads (see the "Public reads (no
 * auth)" group in `routes/api_customer.php`), so they survive a session change
 * instead of leaving a signed-out visitor staring at an empty catalogue.
 */
export const PRIVATE_QUERY_ROOTS: readonly (readonly string[])[] = [
  queryKeys.profile.all(),
  queryKeys.subscription.all(),
  queryKeys.menu.all(),
  queryKeys.quota.all(),
  queryKeys.swap.all(),
  // The schedule is one customer's own run of deliveries, not a catalogue.
  queryKeys.schedule.all(),
  queryKeys.orders.all(),
  queryKeys.payments.all(),
  queryKeys.notifications.all(),
  queryKeys.addons.all(),
  queryKeys.support.all(),
];

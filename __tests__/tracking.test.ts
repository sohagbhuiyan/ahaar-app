import { QueryClient } from '@tanstack/react-query';

import { normalizeTracking } from '@/lib/api/endpoints/tracking';
import type { Tracking } from '@/lib/api/types/tracking';
import { invalidateForPush, parsePushData, routeForPush } from '@/lib/notifications/routing';
import { ordersRefetchInterval } from '@/lib/query/hooks/useOrders';
import { isMealInFlightToday, mealsRefetchInterval, MEAL_LIST_POLL_MS } from '@/lib/query/hooks/useMenu';
import { IDLE_POLL_MS, trackingRefetchInterval } from '@/lib/query/hooks/useTracking';
import { queryKeys } from '@/lib/query/keys';
import {
  customerTimeline,
  etaLabel,
  etaMinutes,
  fitPoints,
  isLiveStatus,
  isOrderActive,
  isOrderInFlight,
  isTrackingLive,
  kitchenStep,
  KNOWN_TRACKING_STATUSES,
  orderHasTracking,
  routeLine,
  STAFF_ONLY_TIMELINE_STEPS,
  trackingAheadOfOrder,
  trackingStatusLabel,
} from '@/lib/tracking/status';
import ar from '@/lib/i18n/locales/ar/tracking.json';
import bn from '@/lib/i18n/locales/bn/tracking.json';
import en from '@/lib/i18n/locales/en/tracking.json';

function trackingFixture(overrides: Partial<Tracking> = {}): Tracking {
  return normalizeTracking({
    subject: 'order',
    id: 42,
    status: 'on_the_way',
    order_status: 'dispatched',
    is_live: true,
    is_final: false,
    timeline: [
      { status: 'placed', at: '2026-11-22T10:00:00+00:00', note: null },
      { status: 'picked_up', at: '2026-11-22T10:30:00+00:00', note: null },
    ],
    rider: { id: null, name: 'Tariq', phone: '+966500000000', vehicle_type: 'bike', vehicle_model: 'Honda', plate: '•••234' },
    rider_location: { lat: 24.71, lng: 46.67, updated_at: '2026-11-22T10:31:00+00:00', is_stale: false },
    pickup: { lat: 24.7, lng: 46.6, label: 'Olaya kitchen' },
    destination: { lat: 24.72, lng: 46.68, label: 'Home' },
    route: { towards: 'destination', polyline: null, distance_m: 2400, duration_s: 420, eta: null, source: 'estimate' },
    stops_before: null,
    failed_reason: null,
    poll_seconds: 10,
    ...overrides,
  } as Record<string, unknown>);
}

describe('normalizeTracking', () => {
  it('coerces decimal strings and drops junk', () => {
    const t = normalizeTracking({
      subject: 'delivery',
      id: '7',
      status: 'out_for_delivery',
      timeline: [{ status: 'scheduled', at: null }, { nope: true }],
      rider_location: { lat: '24.5', lng: '46.1', is_stale: 1 },
      pickup: { lat: null, lng: 46 },
      poll_seconds: 0,
    });
    expect(t.subject).toBe('delivery');
    expect(t.id).toBe(7);
    expect(t.timeline).toEqual([{ status: 'scheduled', at: null, note: null }]);
    expect(t.rider_location).toEqual({
      lat: 24.5,
      lng: 46.1,
      updated_at: null,
      is_stale: true,
      stale_after_s: null,
      received_at_ms: expect.any(Number),
    });
    expect(t.pickup).toBeNull();
    expect(t.poll_seconds).toBeNull();
    expect(t.rider).toBeNull();
  });
});

describe('trackingRefetchInterval', () => {
  it('polls at poll_seconds only while visible', () => {
    const live = trackingFixture({ poll_seconds: 10 });
    expect(trackingRefetchInterval(live, true)).toBe(10_000);
    expect(trackingRefetchInterval(live, false)).toBe(false);
  });

  it('stops once final, or before the first read', () => {
    expect(trackingRefetchInterval(trackingFixture({ poll_seconds: null, is_final: true }), true)).toBe(false);
    // Final wins even if a stale payload still carries an interval.
    expect(trackingRefetchInterval(trackingFixture({ poll_seconds: 15, is_final: true }), true)).toBe(false);
    expect(trackingRefetchInterval(undefined, true)).toBe(false);
  });

  it('keeps an idle 30 s poll for a non-final payload without poll_seconds', () => {
    // pending/confirmed/searching_rider before a rider: the screen must see the accept.
    const idle = trackingFixture({ status: 'searching_rider', is_live: false, poll_seconds: null });
    expect(trackingRefetchInterval(idle, true)).toBe(IDLE_POLL_MS);
    expect(IDLE_POLL_MS).toBe(30_000);
    expect(trackingRefetchInterval(idle, false)).toBe(false);
  });

  it('follows the server: ~30 s idle, ~15 s live, never a hot loop', () => {
    expect(trackingRefetchInterval(trackingFixture({ status: 'assigned', poll_seconds: 30 }), true)).toBe(30_000);
    expect(trackingRefetchInterval(trackingFixture({ status: 'accepted', poll_seconds: 15 }), true)).toBe(15_000);
    expect(trackingRefetchInterval({ ...trackingFixture(), poll_seconds: 1 }, true)).toBe(5_000);
  });
});

describe('ETA', () => {
  const now = Date.parse('2026-11-22T10:00:00Z');

  it('prefers route.eta, falls back to duration_s', () => {
    const route = trackingFixture().route!;
    expect(etaMinutes({ ...route, eta: '2026-11-22T10:06:30Z' }, now)).toBe(7);
    expect(etaMinutes({ ...route, eta: null, duration_s: 420 }, now)).toBe(7);
    expect(etaMinutes(null, now)).toBeNull();
  });

  it('words it for the customer', () => {
    const route = trackingFixture().route!;
    expect(etaLabel({ ...route, eta: '2026-11-22T10:07:00Z' }, now)).toBe('Arriving in 7 min');
    expect(etaLabel({ ...route, eta: '2026-11-22T10:00:30Z' }, now)).toBe('Arriving any minute');
    expect(etaLabel({ ...route, towards: 'pickup', eta: '2026-11-22T10:03:00Z' }, now)).toBe(
      'Reaches the kitchen in 3 min',
    );
  });
});

describe('routeLine', () => {
  it('decodes the polyline when there is one', () => {
    const t = trackingFixture({
      route: { ...trackingFixture().route!, polyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' },
    });
    expect(routeLine(t)).toHaveLength(3);
  });

  it('draws a straight rider → target line without one', () => {
    const t = trackingFixture();
    expect(routeLine(t)).toEqual([
      { latitude: 24.71, longitude: 46.67 },
      { latitude: 24.72, longitude: 46.68 },
    ]);
    const toKitchen = trackingFixture({ route: { ...t.route!, towards: 'pickup' } });
    expect(routeLine(toKitchen)[1]).toEqual({ latitude: 24.7, longitude: 46.6 });
  });

  it('draws nothing without a rider position', () => {
    expect(routeLine(trackingFixture({ rider_location: null }))).toEqual([]);
  });
});

describe('order helpers', () => {
  it('knows which orders are in flight', () => {
    expect(isOrderInFlight({ status: 'dispatched', delivery_status: 'on_the_way' })).toBe(true);
    expect(isOrderInFlight({ status: 'confirmed', delivery_status: 'searching_rider' })).toBe(true);
    expect(isOrderInFlight({ status: 'delivered', delivery_status: 'delivered' })).toBe(false);
    expect(isOrderInFlight({ status: 'pending', delivery_status: null })).toBe(false);
  });

  it('tracks instant orders only', () => {
    expect(orderHasTracking({ type: 'instant', status: 'confirmed', delivery_status: 'assigned' })).toBe(true);
    expect(orderHasTracking({ type: 'extra', status: 'confirmed', delivery_status: null })).toBe(false);
  });

  it('tracks a non-final instant order before any rider, so the accept shows up', () => {
    expect(orderHasTracking({ type: 'instant', status: 'pending', delivery_status: null })).toBe(true);
    expect(orderHasTracking({ type: 'instant', status: 'confirmed', delivery_status: null })).toBe(true);
    // Finished: only when there was a delivery leg to show.
    expect(orderHasTracking({ type: 'instant', status: 'delivered', delivery_status: 'delivered' })).toBe(true);
    expect(orderHasTracking({ type: 'instant', status: 'cancelled', delivery_status: null })).toBe(false);
  });

  it('knows which orders can still change (list polling)', () => {
    const now = new Date(2026, 10, 29, 12, 0);
    const base = { delivery_date: '2026-11-29' };
    expect(isOrderActive({ ...base, status: 'confirmed', delivery_status: null }, now)).toBe(true);
    expect(isOrderActive({ ...base, status: 'dispatched', delivery_status: 'on_the_way' }, now)).toBe(true);
    expect(isOrderActive({ ...base, status: 'pending', delivery_status: null }, now)).toBe(true);
    expect(isOrderActive({ ...base, status: 'delivered', delivery_status: 'delivered' }, now)).toBe(false);
    expect(isOrderActive({ ...base, status: 'cancelled', delivery_status: null }, now)).toBe(false);
    expect(isOrderActive({ ...base, status: 'confirmed', delivery_status: 'failed' }, now)).toBe(false);
    // An abandoned checkout for a long-gone day doesn't keep the list polling.
    expect(isOrderActive({ delivery_date: '2026-11-01', status: 'pending', delivery_status: null }, now)).toBe(false);
  });

  it('polls the orders list only while something is moving and the app is in front', () => {
    const now = new Date(2026, 10, 29, 12, 0);
    const page = (orders: Record<string, unknown>[]) => ({
      pages: [{ data: orders, meta: { current_page: 1, last_page: 1 } }],
      pageParams: [1],
    });
    const moving = page([
      { status: 'delivered', delivery_status: 'delivered', delivery_date: '2026-11-29' },
      { status: 'confirmed', delivery_status: 'accepted', delivery_date: '2026-11-29' },
    ]);
    const settled = page([{ status: 'delivered', delivery_status: 'delivered', delivery_date: '2026-11-29' }]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(ordersRefetchInterval(moving as any, true, now)).toBe(30_000);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(ordersRefetchInterval(moving as any, false, now)).toBe(false);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(ordersRefetchInterval(settled as any, true, now)).toBe(false);
    expect(ordersRefetchInterval(undefined, true, now)).toBe(false);
  });

  it('spots when tracking is ahead of the cached order', () => {
    const order = { status: 'confirmed' as const, delivery_status: 'searching_rider' as const };
    expect(trackingAheadOfOrder(order, { order_status: 'confirmed', status: 'searching_rider' })).toBe(false);
    // The rider accepted: delivery leg moved, money status didn't.
    expect(trackingAheadOfOrder(order, { order_status: 'confirmed', status: 'accepted' })).toBe(true);
    expect(trackingAheadOfOrder(order, { order_status: 'dispatched', status: 'searching_rider' })).toBe(true);
    // Order-level steps (not a delivery_status) alone never trigger a re-read.
    expect(
      trackingAheadOfOrder({ status: 'confirmed', delivery_status: null }, { order_status: 'confirmed', status: 'confirmed' }),
    ).toBe(false);
  });
});

describe('live status helpers', () => {
  it('treats accepted onwards as live', () => {
    expect(isLiveStatus('accepted')).toBe(true);
    expect(isLiveStatus('heading_to_pickup')).toBe(true);
    expect(isLiveStatus('on_the_way')).toBe(true);
    expect(isLiveStatus('assigned')).toBe(false);
    expect(isLiveStatus('searching_rider')).toBe(false);
    expect(isLiveStatus('delivered')).toBe(false);
  });

  it('shows live for an accepted rider with a position, never once final', () => {
    const accepted = trackingFixture({ status: 'accepted', is_live: false });
    expect(isTrackingLive(accepted)).toBe(true);
    expect(isTrackingLive({ ...accepted, rider_location: null })).toBe(false);
    expect(isTrackingLive(trackingFixture({ status: 'accepted', is_live: true }))).toBe(true);
    expect(isTrackingLive(trackingFixture({ status: 'delivered', is_live: true, is_final: true }))).toBe(false);
  });

  it('frames rider + destination, plus the kitchen while heading there', () => {
    const toCustomer = trackingFixture();
    expect(fitPoints(toCustomer)).toEqual([
      { latitude: 24.71, longitude: 46.67 },
      { latitude: 24.72, longitude: 46.68 },
    ]);
    const toKitchen = trackingFixture({
      status: 'heading_to_pickup',
      route: { towards: 'pickup', polyline: null, distance_m: 900, duration_s: 120, eta: null, source: 'estimate' },
    });
    expect(fitPoints(toKitchen)).toHaveLength(3);
    // Accepted, no route yet: still before pickup → kitchen in frame.
    expect(fitPoints(trackingFixture({ status: 'accepted', route: null }))).toHaveLength(3);
    // No rider yet: every pin.
    expect(fitPoints(trackingFixture({ status: 'searching_rider', rider_location: null }))).toHaveLength(2);
  });
});

describe('status labels', () => {
  it('has a label for every contract status in en, bn and ar', () => {
    for (const locale of [en, bn, ar]) {
      for (const status of KNOWN_TRACKING_STATUSES) {
        expect((locale.status as Record<string, string>)[status]).toEqual(expect.any(String));
      }
    }
  });

  it('falls back to a generic label for an unknown status', () => {
    expect(trackingStatusLabel('on_the_way')).toBe('On the way to you');
    expect(trackingStatusLabel('teleported')).toBe('Update');
  });
});

describe('push routing', () => {
  it('parses customer pushes and ignores everything else', () => {
    expect(parsePushData({ type: 'order.status', order_id: '12', status: 'picked_up' })).toEqual({
      type: 'order.status',
      order_id: '12',
      status: 'picked_up',
    });
    expect(parsePushData({ type: 'delivery.status', delivery_id: 5 })).toEqual({
      type: 'delivery.status',
      delivery_id: '5',
      status: undefined,
    });
    expect(parsePushData({ type: 'offer.new', order_id: '1' })).toBeNull();
    expect(parsePushData({ type: 'order.status', order_id: '../x' })).toBeNull();
    expect(parsePushData(undefined)).toBeNull();
  });

  it('opens the right screen', () => {
    expect(routeForPush({ type: 'order.status', order_id: '12' })).toEqual({
      pathname: '/orders/[id]',
      params: { id: '12' },
    });
    expect(routeForPush({ type: 'delivery.status', delivery_id: '5' })).toEqual({
      pathname: '/deliveries/[id]',
      params: { id: '5' },
    });
  });

  it('invalidates the order, the list and its tracking', () => {
    const client = new QueryClient();
    const spy = jest.spyOn(client, 'invalidateQueries');
    invalidateForPush(client, { type: 'order.status', order_id: '12' });
    const keys = spy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual([
      queryKeys.orders.detail('12'),
      queryKeys.orders.list(),
      queryKeys.orders.tracking('12'),
    ]);
  });

  it('invalidates the delivery, the deliveries list and its tracking', () => {
    const client = new QueryClient();
    const spy = jest.spyOn(client, 'invalidateQueries');
    invalidateForPush(client, { type: 'delivery.status', delivery_id: '5' });
    const keys = spy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual([queryKeys.menu.detail('5'), ['menu', 'deliveries'], queryKeys.menu.tracking('5')]);
  });
});

describe('kitchenStep', () => {
  it('shows the kitchen side of an instant order before pickup', () => {
    for (const status of ['searching_rider', 'assigned', 'accepted', 'heading_to_pickup', 'confirmed']) {
      expect(kitchenStep(trackingFixture({ status, order_status: 'confirmed', prep_status: 'preparing' }))).toBe(
        'preparing',
      );
      expect(kitchenStep(trackingFixture({ status, order_status: 'confirmed', prep_status: 'ready' }))).toBe('ready');
    }
  });

  it('reads order_status confirmed when the delivery leg has not started', () => {
    expect(kitchenStep(trackingFixture({ status: 'placed', order_status: 'confirmed', prep_status: 'ready' }))).toBe(
      'ready',
    );
  });

  it('says nothing after pickup, when final, or before the kitchen starts', () => {
    for (const status of ['picked_up', 'on_the_way', 'delivered']) {
      expect(kitchenStep(trackingFixture({ status, order_status: 'dispatched', prep_status: 'ready' }))).toBeNull();
    }
    expect(
      kitchenStep(trackingFixture({ status: 'accepted', order_status: 'confirmed', prep_status: 'ready', is_final: true })),
    ).toBeNull();
    expect(kitchenStep(trackingFixture({ status: 'accepted', order_status: 'confirmed', prep_status: null }))).toBeNull();
    expect(
      kitchenStep(trackingFixture({ status: 'awaiting_payment', order_status: 'pending', prep_status: 'preparing' })),
    ).toBeNull();
  });

  it('shows "in the car" for a packed box scanned into the car', () => {
    const delivery = { subject: 'delivery' as const, order_status: null, prep_status: null };
    expect(kitchenStep(trackingFixture({ ...delivery, status: 'packed', is_loaded: true }))).toBe('loaded');
    expect(kitchenStep(trackingFixture({ ...delivery, status: 'packed', is_loaded: false }))).toBeNull();
    expect(kitchenStep(trackingFixture({ ...delivery, status: 'out_for_delivery', is_loaded: true }))).toBeNull();
  });

  it('normalizes prep_status and is_loaded from the payload', () => {
    const t = normalizeTracking({ subject: 'order', id: 1, status: 'accepted', prep_status: 'cooking', is_loaded: 'yes' });
    expect(t.prep_status).toBeNull();
    expect(t.is_loaded).toBe(false);
    expect(normalizeTracking({ subject: 'delivery', id: 2, status: 'packed', is_loaded: true }).is_loaded).toBe(true);
    expect(normalizeTracking({ subject: 'order', id: 3, status: 'accepted', prep_status: 'ready' }).prep_status).toBe(
      'ready',
    );
  });

  it('has every kitchen label in en, bn and ar', () => {
    for (const locale of [en, bn, ar]) {
      for (const step of ['preparing', 'ready', 'loaded']) {
        expect((locale as { kitchen: Record<string, string> }).kitchen[step]).toEqual(expect.any(String));
      }
    }
  });
});

describe('customerTimeline', () => {
  it('drops staff-only route housekeeping and keeps the rest in order', () => {
    const steps = [
      'placed',
      'preparing',
      'moved',
      'ready_for_pickup',
      'removed_from_run',
      'rider_assigned',
      'label_reprinted',
      'loaded',
      'reordered',
      'next_stop',
      'rescheduled',
    ].map((status) => ({ status, at: null, note: null }));
    expect(customerTimeline(steps).map((s) => s.status)).toEqual([
      'placed',
      'preparing',
      'ready_for_pickup',
      'rider_assigned',
      'loaded',
      'next_stop',
      'rescheduled',
    ]);
    for (const status of STAFF_ONLY_TIMELINE_STEPS) {
      expect(customerTimeline([{ status, at: null, note: null }])).toEqual([]);
    }
  });

  it('labels the new customer steps', () => {
    expect(trackingStatusLabel('preparing')).toBe('Preparing');
    expect(trackingStatusLabel('ready_for_pickup')).toBe('Ready for pickup');
    expect(trackingStatusLabel('loaded')).toBe('Loaded into the car');
  });
});

describe('push routing for the kitchen and route statuses', () => {
  it.each(['preparing', 'ready_for_pickup', 'picked_up'])('order.status %s opens the order', (status) => {
    const data = parsePushData({ type: 'order.status', order_id: '12', status, notification_id: 'abc' });
    expect(data).toEqual({ type: 'order.status', order_id: '12', status });
    expect(routeForPush(data!)).toEqual({ pathname: '/orders/[id]', params: { id: '12' } });

    const client = new QueryClient();
    const spy = jest.spyOn(client, 'invalidateQueries');
    invalidateForPush(client, data!);
    const keys = spy.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toContainEqual(queryKeys.orders.detail('12'));
    expect(keys).toContainEqual(queryKeys.orders.tracking('12'));
  });

  it.each(['rider_assigned', 'out_for_delivery', 'next_stop', 'delivered', 'failed_attempt'])(
    'delivery.status %s opens the delivery',
    (status) => {
      const data = parsePushData({ type: 'delivery.status', delivery_id: '5', status });
      expect(data).toEqual({ type: 'delivery.status', delivery_id: '5', status });
      expect(routeForPush(data!)).toEqual({ pathname: '/deliveries/[id]', params: { id: '5' } });

      const client = new QueryClient();
      const spy = jest.spyOn(client, 'invalidateQueries');
      invalidateForPush(client, data!);
      const keys = spy.mock.calls.map(([filters]) => filters?.queryKey);
      expect(keys).toContainEqual(queryKeys.menu.detail('5'));
      expect(keys).toContainEqual(queryKeys.menu.tracking('5'));
    },
  );

  it('ignores rider-app and admin pushes', () => {
    for (const type of ['job.updated', 'run.ready', 'order.new', 'dispatch.attention']) {
      expect(parsePushData({ type, order_id: '1', run_id: '2' })).toBeNull();
    }
  });
});

describe('meal plan deliveries', () => {
  const meal = (over: Partial<Tracking>): Tracking =>
    ({ subject: 'delivery', status: 'packed', is_live: false, is_final: false, poll_seconds: null, ...over }) as Tracking;

  it('honours a null poll for a meal (another day), but follows one on the road', () => {
    expect(trackingRefetchInterval(meal({}), true)).toBe(false);
    expect(trackingRefetchInterval(meal({ status: 'out_for_delivery', poll_seconds: 30 }), true)).toBe(30_000);
    expect(trackingRefetchInterval(meal({ subject: 'order', status: 'confirmed' }), true)).toBe(IDLE_POLL_MS);
  });

  it('polls the meal list only while today has a meal on its way and the app is open', () => {
    const today = '2026-11-29';
    const moving = { status: 'out_for_delivery', delivery_date: today } as const;
    const done = { status: 'delivered', delivery_date: today } as const;
    const tomorrow = { status: 'scheduled', delivery_date: '2026-11-30' } as const;
    expect(isMealInFlightToday(moving as never, today)).toBe(true);
    expect(mealsRefetchInterval([moving, done] as never, true, today)).toBe(MEAL_LIST_POLL_MS);
    expect(mealsRefetchInterval([moving] as never, false, today)).toBe(false);
    expect(mealsRefetchInterval([done, tomorrow] as never, true, today)).toBe(false);
  });
});

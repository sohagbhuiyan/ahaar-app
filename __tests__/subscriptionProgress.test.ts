import type { Delivery, DeliveryItem, Subscription } from '@/lib/api/types/subscription';
import { addDays, pickSubscriptionHint, subscriptionProgress } from '@/lib/subscriptionProgress';

const TODAY = '2026-12-10';
const NOW = new Date('2026-12-10T09:00:00Z');

let id = 1;
function delivery(over: Partial<Delivery> = {}): Delivery {
  return {
    id: id++,
    subscription_id: 1,
    delivery_date: TODAY,
    slot_id: 1,
    slot: { id: 1, name: 'Lunch', start_time: '12:00' } as Delivery['slot'],
    delivery_address: null,
    status: 'scheduled',
    is_customized: false,
    cutoff_at: '2026-12-10T20:00:00Z',
    before_cutoff: true,
    is_trackable: false,
    delivered_at: null,
    items: [],
    ...over,
  };
}

const sub = (over: Partial<Subscription> = {}) =>
  ({ status: 'active', start_date: '2026-12-01', end_date: '2026-12-30', ...over }) as Subscription;

describe('subscriptionProgress', () => {
  it('counts the plan day and the days left from the dates', () => {
    const p = subscriptionProgress(sub(), [], TODAY);
    expect(p).toMatchObject({ day: 10, totalDays: 30, daysLeft: 20 });
  });

  it('clamps before the start and after the end', () => {
    expect(subscriptionProgress(sub(), [], '2026-11-20').day).toBe(1);
    expect(subscriptionProgress(sub(), [], '2027-01-15')).toMatchObject({ day: 30, daysLeft: 0 });
  });

  it('counts delivered meals out of the meals that will be served', () => {
    const p = subscriptionProgress(
      sub(),
      [
        delivery({ status: 'delivered', delivery_date: '2026-12-08' }),
        delivery({ status: 'delivered', delivery_date: '2026-12-09' }),
        delivery({ status: 'paused', delivery_date: '2026-12-09' }),
        delivery({ status: 'skipped', delivery_date: '2026-12-09' }),
        delivery({ status: 'scheduled' }),
      ],
      TODAY,
    );
    expect(p).toMatchObject({ mealsDelivered: 2, mealsTotal: 3 });
  });

  it('leaves the meal count out until deliveries are known', () => {
    expect(subscriptionProgress(sub(), undefined, TODAY)).toMatchObject({
      mealsDelivered: null,
      mealsTotal: null,
    });
  });

  it('picks the next delivery by date, then time of day', () => {
    const dinner = delivery({ slot: { id: 3, name: 'Dinner', start_time: '19:00' } as Delivery['slot'] });
    const breakfastTomorrow = delivery({
      delivery_date: addDays(TODAY, 1),
      slot: { id: 2, name: 'Breakfast', start_time: '08:00' } as Delivery['slot'],
    });
    const deliveredLunch = delivery({ status: 'delivered' });

    const p = subscriptionProgress(sub(), [breakfastTomorrow, deliveredLunch, dinner], TODAY);
    expect(p.nextDelivery?.id).toBe(dinner.id);
  });
});

describe('pickSubscriptionHint', () => {
  const pick = (subscription: Subscription, deliveries: Delivery[], today = TODAY) =>
    pickSubscriptionHint({
      subscription,
      progress: subscriptionProgress(subscription, deliveries, today),
      deliveries,
      today,
      now: NOW,
    });

  const swappable = { can_swap: true, is_addon: false } as DeliveryItem;

  it('says a paused plan is paused before anything else', () => {
    expect(pick(sub({ status: 'paused' }), [delivery({ delivery_date: addDays(TODAY, 1) })])).toEqual({
      kind: 'paused',
    });
  });

  it('asks to renew with two days or fewer left', () => {
    expect(pick(sub(), [], '2026-12-28')).toEqual({ kind: 'renewSoon', daysLeft: 2 });
    expect(pick(sub(), [], '2026-12-30')).toEqual({ kind: 'renewSoon', daysLeft: 0 });
    expect(pick(sub(), [], '2026-12-27')).toBeNull();
  });

  it("points at tomorrow's cutoff while the meal can still change", () => {
    const tomorrow = delivery({ delivery_date: addDays(TODAY, 1), cutoff_at: '2026-12-10T20:00:00Z' });
    expect(pick(sub(), [tomorrow])).toEqual({ kind: 'changeTomorrow', cutoffAt: '2026-12-10T20:00:00Z' });
  });

  it('drops the cutoff hint once the cutoff has passed or the server locked it', () => {
    const past = delivery({ delivery_date: addDays(TODAY, 1), cutoff_at: '2026-12-10T08:00:00Z' });
    const locked = delivery({ delivery_date: addDays(TODAY, 1), before_cutoff: false });
    expect(pick(sub(), [past])).toBeNull();
    expect(pick(sub(), [locked])).toBeNull();
  });

  it('offers a swap when an upcoming plate can be swapped', () => {
    const later = delivery({ delivery_date: addDays(TODAY, 3), items: [swappable] });
    expect(pick(sub(), [later])).toEqual({ kind: 'swapAvailable' });
  });

  it('ignores swaps on meals already delivered', () => {
    const done = delivery({ status: 'delivered', items: [swappable] });
    expect(pick(sub(), [done])).toBeNull();
  });

  it('prefers the renewal reminder over a cutoff', () => {
    const tomorrow = delivery({ delivery_date: '2026-12-30' });
    expect(pick(sub(), [tomorrow], '2026-12-29')).toEqual({ kind: 'renewSoon', daysLeft: 1 });
  });
});

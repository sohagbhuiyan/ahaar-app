import { orderingClosedStatus, orderingState, type OrderingStatus } from '@/lib/api/endpoints/ordering';
import en from '@/lib/i18n/locales/en/ordering.json';
import ar from '@/lib/i18n/locales/ar/ordering.json';
import bn from '@/lib/i18n/locales/bn/ordering.json';

const closed: OrderingStatus = {
  open: false,
  reason: 'closed',
  accepting: true,
  open_time: '10:00',
  close_time: '23:00',
  all_day: false,
  opens_at: '2026-12-03T10:00:00+03:00',
  closes_at: null,
  timezone: 'Asia/Riyadh',
};

describe('orderingClosedStatus', () => {
  it('reads the status a 409 ordering_closed carries', () => {
    expect(
      orderingClosedStatus({ message: 'Closed', status: 409, reason: 'ordering_closed', details: { ordering: closed } }),
    ).toEqual(closed);
  });

  it('is undefined for ordering_closed without a status, null for anything else', () => {
    expect(orderingClosedStatus({ message: 'x', status: 409, reason: 'ordering_closed' })).toBeUndefined();
    expect(orderingClosedStatus({ message: 'x', status: 409, reason: 'price_changed' })).toBeNull();
    expect(orderingClosedStatus(undefined)).toBeNull();
  });
});

describe('ASAP ordering copy', () => {
  it('exists in every language with the same keys', () => {
    const keys = Object.keys(en.order.asap).sort();
    expect(Object.keys(ar.order.asap).sort()).toEqual(keys);
    expect(Object.keys(bn.order.asap).sort()).toEqual(keys);
  });
});

describe('orderingState', () => {
  const dishes = { dishes: true, boxes: false };
  const boxes = { dishes: false, boxes: true };
  const on = { open: true, reason: null, accepting: true };

  it('keeps dishes and boxes apart', () => {
    const dishesOff: OrderingStatus = { ...closed, reason: 'paused', accepting: false, boxes: on };
    expect(orderingState(dishesOff, dishes)).toMatchObject({ off: true, closed: true });
    expect(orderingState(dishesOff, boxes)).toMatchObject({ off: false, closed: false });
    expect(orderingState(dishesOff, { dishes: true, boxes: true })).toMatchObject({ dishesOff: true, boxesOff: false, closed: true });
  });

  it('lets the basket be filled outside the hours, and never blocks before the status is known', () => {
    expect(orderingState(closed, dishes)).toMatchObject({ off: false, closed: true });
    expect(orderingState(undefined, dishes)).toMatchObject({ off: false, closed: false });
  });

  it('reads an API without separate boxes as one switch', () => {
    expect(orderingState({ ...closed, reason: 'paused', accepting: false }, boxes)).toMatchObject({ off: true });
  });
});

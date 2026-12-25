import * as WebBrowser from 'expo-web-browser';
import { createPayLink as createPayLinkMock } from '@/lib/api/endpoints/payments';

import type { PaymentMethods } from '@/lib/api/endpoints/payments';
import {
  checkoutGateway,
  destinationForPayment,
  effectiveMethod,
  openCheckout,
  paymentOptions,
  paymentPollInterval,
  paymentResultHref,
  cartLinesForOrder,
  paymentResultState,
  PAYMENT_POLL_INTERVAL_MS,
  PAYMENT_POLL_WINDOW_MS,
  parsePaymentReturn,
  type PaymentOption,
} from '@/lib/payments';

jest.mock('@/lib/api/endpoints/payments', () => ({
  ...jest.requireActual('@/lib/api/endpoints/payments'),
  createPayLink: jest.fn(),
}));

jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: jest.fn(),
  openBrowserAsync: jest.fn(),
}));

const methods = (overrides: Partial<PaymentMethods> = {}): PaymentMethods => ({
  moyasar: { enabled: true, gateway: 'moyasar', label: 'Card', mode: 'test' },
  card: { enabled: true },
  cash: { enabled: true, max_amount: '500.00', subscriptions: true },
  manual: {
    enabled: true,
    gateway: 'manual',
    label: 'bKash / Nagad',
    whatsapp_number: '+966571437119',
    subscriptions: true,
  },
  currency: 'SAR',
  ...overrides,
});

function optionsFor(
  product: 'order' | 'subscription' | 'extra' | 'guest',
  overrides: Partial<PaymentMethods> = {},
  amount = 45,
) {
  return paymentOptions({
    methods: methods(overrides),
    product,
    amount,
    cashOverLimit: amount > 500,
    cashRestricted: false,
  });
}

const methodsOf = (options: PaymentOption[]) => options.map((o) => o.method);

describe('parsePaymentReturn', () => {
  it('reads the payment id from the app return link', () => {
    expect(parsePaymentReturn('ahaarapp://payment-result?payment=42')).toBe(42);
    expect(parsePaymentReturn('ahaarapp://payment-result?status=ok&payment=7')).toBe(7);
  });

  it('returns null for anything that is not a usable return', () => {
    expect(parsePaymentReturn(null)).toBeNull();
    expect(parsePaymentReturn(undefined)).toBeNull();
    expect(parsePaymentReturn('ahaarapp://payment-result')).toBeNull();
    expect(parsePaymentReturn('ahaarapp://payment-result?payment=')).toBeNull();
    expect(parsePaymentReturn('ahaarapp://payment-result?payment=abc')).toBeNull();
    expect(parsePaymentReturn('ahaarapp://payment-result?payment=0')).toBeNull();
    expect(parsePaymentReturn('ahaarapp://payment-result?payment=-3')).toBeNull();
    expect(parsePaymentReturn('ahaarapp://orders?payment=42')).toBeNull();
    expect(parsePaymentReturn('https://evil.example/payment-result?payment=42')).toBeNull();
  });
});

describe('paymentPollInterval', () => {
  it('keeps reading a pending payment every interval inside the window', () => {
    expect(paymentPollInterval('pending', 0)).toBe(PAYMENT_POLL_INTERVAL_MS);
    expect(paymentPollInterval('pending', PAYMENT_POLL_WINDOW_MS - 1)).toBe(PAYMENT_POLL_INTERVAL_MS);
  });

  it('stops once the window has run out', () => {
    expect(paymentPollInterval('pending', PAYMENT_POLL_WINDOW_MS)).toBe(false);
  });

  it('stops at once for any settled payment', () => {
    for (const status of ['succeeded', 'failed', 'refunded', 'partially_refunded'] as const) {
      expect(paymentPollInterval(status, 0)).toBe(false);
    }
  });

  it('keeps reading while nothing has loaded yet', () => {
    expect(paymentPollInterval(undefined, 0)).toBe(PAYMENT_POLL_INTERVAL_MS);
  });
});

describe('paymentResultState', () => {
  it('shows a card closed by cancelling its order as cancelled, not failed', () => {
    expect(paymentResultState({ status: 'failed', cancelled: true }, false)).toBe('cancelled');
    expect(paymentResultState({ status: 'failed', cancelled: false }, false)).toBe('failed');
  });

  it('never shows a late payment on a cancelled order as a success', () => {
    expect(paymentResultState({ status: 'succeeded', refund_pending: true }, false)).toBe('refund');
    expect(paymentResultState({ status: 'succeeded', refund_pending: false }, false)).toBe('success');
  });

  it('shows a declined card at once while the invoice is still open', () => {
    expect(paymentResultState({ status: 'pending', last_attempt: 'failed' }, false)).toBe('declined');
    expect(paymentResultState({ status: 'pending', last_attempt: 'failed' }, true)).toBe('declined');
  });

  it('is processing until a payment is read, and while pending inside the window', () => {
    expect(paymentResultState(undefined, false)).toBe('processing');
    expect(paymentResultState({ status: 'pending' }, false)).toBe('processing');
  });

  it('is "pending" once a pending payment has timed out, not a failure', () => {
    expect(paymentResultState({ status: 'pending' }, true)).toBe('pending');
  });

  it('maps the settled states', () => {
    expect(paymentResultState({ status: 'succeeded' }, false)).toBe('success');
    expect(paymentResultState({ status: 'failed' }, false)).toBe('failed');
    expect(paymentResultState({ status: 'refunded' }, false)).toBe('other');
  });
});

describe('destinationForPayment', () => {
  const records = {
    orders: [{ id: 11, payment: { id: 100 } }, { id: 12, payment: null }],
    subscriptions: [
      { id: 5, payment: { id: 200 }, next_cycle: null },
      { id: 6, payment: { id: 201 }, next_cycle: { payment: { id: 300 } } },
    ],
  };

  it('finds the order that owns the payment', () => {
    expect(destinationForPayment(100, records)).toEqual({
      pathname: '/orders/[id]',
      params: { id: '11' },
      kind: 'order',
    });
  });

  it('finds the plan that owns the payment, and a renewal on its parent plan', () => {
    expect(destinationForPayment(200, records)?.params).toEqual({ id: '5' });
    expect(destinationForPayment(300, records)).toEqual({
      pathname: '/subscriptions/[id]',
      params: { id: '6' },
      kind: 'subscription',
    });
  });

  it('is null for a payment the customer has no order or plan for', () => {
    expect(destinationForPayment(999, records)).toBeNull();
  });
});

describe('paymentResultHref', () => {
  it('routes to the result screen with the payment id', () => {
    expect(paymentResultHref(42)).toEqual({
      pathname: '/payment-result',
      params: { payment: '42' },
    });
  });
});

describe('paymentOptions', () => {
  it('offers card, cash and bKash / Nagad for a menu order, card first', () => {
    expect(methodsOf(optionsFor('order'))).toEqual(['card', 'cash', 'manual']);
  });

  it('offers the same three ways for a plan purchase', () => {
    expect(methodsOf(optionsFor('subscription'))).toEqual(['card', 'cash', 'manual']);
  });

  it('offers cash for extra food but never for a guest order', () => {
    expect(methodsOf(optionsFor('extra'))).toContain('cash');
    expect(methodsOf(optionsFor('guest'))).not.toContain('cash');
  });

  it('leaves card out while Moyasar is switched off', () => {
    expect(methodsOf(optionsFor('order', { moyasar: { enabled: false, gateway: 'moyasar', label: '', mode: 'test' } }))).toEqual([
      'cash',
      'manual',
    ]);
  });

  it('leaves cash out for a plan when the API does not take it for plans', () => {
    const options = optionsFor('subscription', {
      cash: { enabled: true, max_amount: null, subscriptions: false },
    });
    expect(methodsOf(options)).not.toContain('cash');
  });

  it('keeps cash visible but disabled over the ceiling, with the reason', () => {
    const options = paymentOptions({
      methods: methods(),
      product: 'order',
      amount: 600,
      cashOverLimit: true,
      cashRestricted: false,
    });
    const cash = options.find((o) => o.method === 'cash');
    expect(cash?.disabled).toBe(true);
    expect(cash?.description).toContain('500');
  });

  it('disables cash while an open due pauses it', () => {
    const options = paymentOptions({
      methods: methods(),
      product: 'order',
      amount: 45,
      cashOverLimit: false,
      cashRestricted: true,
    });
    expect(options.find((o) => o.method === 'cash')?.disabled).toBe(true);
  });

  it('offers nothing until the payment methods have loaded', () => {
    expect(
      paymentOptions({
        methods: undefined,
        product: 'order',
        amount: 45,
        cashOverLimit: false,
        cashRestricted: false,
      }),
    ).toEqual([]);
  });
});

describe('effectiveMethod', () => {
  const options = optionsFor('order');

  it('uses what the customer picked when it is selectable', () => {
    expect(effectiveMethod('cash', options)).toBe('cash');
    expect(effectiveMethod('manual', options)).toBe('manual');
  });

  it('defaults to card when nothing is picked', () => {
    expect(effectiveMethod(null, options)).toBe('card');
  });

  it('falls back to card when the picked option is disabled', () => {
    const over = paymentOptions({
      methods: methods(),
      product: 'order',
      amount: 600,
      cashOverLimit: true,
      cashRestricted: false,
    });
    expect(effectiveMethod('cash', over)).toBe('card');
  });

  it('never picks cash on the customer behalf when card is not offered', () => {
    const noCard = optionsFor('order', { moyasar: { enabled: false, gateway: 'moyasar', label: '', mode: 'test' } });
    // Cash and bKash are both offered, but neither is the default.
    expect(effectiveMethod(null, noCard)).toBeNull();
  });
});

describe('checkoutGateway', () => {
  it('sends Moyasar for a card payment on an order or plan', () => {
    expect(checkoutGateway('card', 'order')).toBe('moyasar');
    expect(checkoutGateway('card', 'subscription')).toBe('moyasar');
  });

  it('sends cash and bKash / Nagad as their gateway names', () => {
    expect(checkoutGateway('cash', 'order')).toBe('cash');
    expect(checkoutGateway('cash', 'subscription')).toBe('cash');
    expect(checkoutGateway('manual', 'order')).toBe('manual');
  });

  it('sends cash for extra food but never for a guest order', () => {
    expect(checkoutGateway('cash', 'extra')).toBe('cash');
    expect(() => checkoutGateway('cash', 'guest')).toThrow();
  });

  it('sends Moyasar for card on an extra or guest order, and nothing when no method is chosen', () => {
    expect(checkoutGateway('card', 'extra')).toBe('moyasar');
    expect(checkoutGateway('card', 'guest')).toBe('moyasar');
    expect(checkoutGateway(null, 'order')).toBeUndefined();
  });
});

describe('openCheckout', () => {
  const open = WebBrowser.openAuthSessionAsync as jest.Mock;
  const createPayLink = createPayLinkMock as jest.Mock;
  const CHECKOUT = 'https://www.ahaar.store/payments/pay?payment=77';
  const TICKETED = 'https://www.ahaar.store/payments/pay?payment=77&ticket=t1';

  beforeEach(() => {
    open.mockReset();
    createPayLink.mockReset();
    createPayLink.mockResolvedValue(TICKETED);
  });

  it('asks the API for a pay link, then opens it against the app return link', async () => {
    open.mockResolvedValue({ type: 'cancel' });
    await openCheckout(CHECKOUT);
    expect(createPayLink).toHaveBeenCalledWith(77);
    expect(open).toHaveBeenCalledWith(TICKETED, 'ahaarapp://payment-result', expect.any(Object));
  });

  it('resolves with the payment id when the browser returns to the app', async () => {
    open.mockResolvedValue({ type: 'success', url: 'ahaarapp://payment-result?payment=77' });
    await expect(openCheckout(CHECKOUT)).resolves.toBe(77);
  });

  it('resolves null when the customer closed the page without returning', async () => {
    open.mockResolvedValue({ type: 'dismiss' });
    await expect(openCheckout(CHECKOUT)).resolves.toBeNull();
  });

  it('opens nothing when the pay link cannot be issued', async () => {
    createPayLink.mockRejectedValue(new Error('not payable'));
    await expect(openCheckout(CHECKOUT)).resolves.toBeNull();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('cartLinesForOrder', () => {
  it('keeps dishes and bundles with their quantities and counts lines it cannot re-order', () => {
    expect(
      cartLinesForOrder({
        items: [
          { menu_item_id: 3, quantity: 2 },
          { menu_item_id: null, package_id: 9, quantity: 1 },
          { menu_item_id: null, package_id: null, quantity: 1 },
        ],
      }),
    ).toEqual({
      items: [{ menu_item_id: 3, quantity: 2 }],
      packages: [{ package_id: 9, quantity: 1 }],
      skipped: 1,
    });
  });

  it('treats a missing item list as an empty order', () => {
    expect(cartLinesForOrder({})).toEqual({ items: [], packages: [], skipped: 0 });
  });
});

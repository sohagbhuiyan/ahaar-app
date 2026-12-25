import { submitGateway } from '@/lib/payments';

// Regression: a checkout must never be sent without a payment method the customer chose.
// Before this, a null choice sent no gateway and the server's default gateway decided.
describe('submitGateway', () => {
  it('refuses to submit when no method was chosen, for every product', () => {
    for (const product of ['order', 'subscription', 'extra', 'guest'] as const) {
      expect(submitGateway(null, product)).toEqual({ ok: false });
    }
  });

  it('sends the explicit cash gateway for cash', () => {
    expect(submitGateway('cash', 'order')).toEqual({ ok: true, gateway: 'cash' });
    expect(submitGateway('cash', 'subscription')).toEqual({ ok: true, gateway: 'cash' });
  });

  it('sends the explicit manual gateway for bKash / Nagad', () => {
    expect(submitGateway('manual', 'order')).toEqual({ ok: true, gateway: 'manual' });
    expect(submitGateway('manual', 'subscription')).toEqual({ ok: true, gateway: 'manual' });
  });

  it('sends Moyasar for card, never an empty gateway', () => {
    expect(submitGateway('card', 'order')).toEqual({ ok: true, gateway: 'moyasar' });
    expect(submitGateway('card', 'subscription')).toEqual({ ok: true, gateway: 'moyasar' });
  });

  it('takes cash for extra food and still refuses it for guest portions', () => {
    expect(submitGateway('cash', 'extra')).toEqual({ ok: true, gateway: 'cash' });
    expect(() => submitGateway('cash', 'guest')).toThrow(/Cash on delivery/);
  });
});

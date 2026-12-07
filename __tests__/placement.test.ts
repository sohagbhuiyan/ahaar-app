import { parsePlacement } from '../src/lib/api/placement';

describe('parsePlacement', () => {
  it('sends a card order to the gateway, with no order yet', () => {
    const placed = parsePlacement({
      checkout: { id: 7, status: 'pending', amount: 4.5 },
      payment: { id: 53, checkout_url: 'https://www.ahaar.store/en/payments/pay?payment=53' },
    });

    expect(placed).toEqual({
      kind: 'checkout',
      checkoutUrl: 'https://www.ahaar.store/en/payments/pay?payment=53',
    });
  });

  it('refuses a card checkout that came back without a payment link', () => {
    expect(() => parsePlacement({ checkout: { id: 7 }, payment: { id: 53, checkout_url: null } })).toThrow(
      'payment link',
    );
  });

  it('returns a placed order for cash and bKash/Nagad', () => {
    const placed = parsePlacement({ order: { id: 12, status: 'confirmed', total_amount: 4.5, items: [] } });

    expect(placed.kind).toBe('order');
    if (placed.kind === 'order') expect(placed.order.id).toBe(12);
  });
});

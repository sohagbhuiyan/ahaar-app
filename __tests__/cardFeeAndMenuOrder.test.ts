import { normalizeMenuItem } from '@/lib/api/normalize';
import { canonicalCity, serviceCityFor } from '@/lib/location/countries';
import { chargedTotal, orderPaymentFee } from '@/lib/payments';
import { orderCategories } from '@/lib/query/hooks/useFoods';

describe('card processing fee (display)', () => {
  const cart = { card_fee: 1, card_total: 36 };

  it('adds the server fee once for card only', () => {
    expect(orderPaymentFee('card', cart)).toBe(1);
    expect(orderPaymentFee('cash', cart)).toBe(0);
    expect(orderPaymentFee('manual', cart)).toBe(0);
    expect(orderPaymentFee(null, cart)).toBe(0);
  });

  it('falls back to /payment-methods before the cart is priced', () => {
    expect(orderPaymentFee('card', null, '1.00')).toBe(1);
    expect(orderPaymentFee('card', undefined, undefined)).toBe(0);
    expect(orderPaymentFee('card', null, 'nonsense')).toBe(0);
  });

  it('charges 36 by card for a 35 cart, 35 otherwise', () => {
    expect(chargedTotal(35, 1, 36)).toBe(36);
    expect(chargedTotal(35, 1)).toBe(36);
    expect(chargedTotal(35, 0, 36)).toBe(35);
  });
});

describe('menu category order', () => {
  it('orders by the API sort_order, not by name', () => {
    const shuffled = [
      { slug: 'drinks', name: 'Drinks', sort_order: 700 },
      { slug: 'egg', name: 'Egg', sort_order: 400 },
      { slug: 'fish', name: 'Fish', sort_order: 100 },
      { slug: 'chicken-roast', name: 'Chicken & Roast', sort_order: 300 },
      { slug: 'beef-mutton', name: 'Beef & Mutton', sort_order: 200 },
    ];
    expect(orderCategories(shuffled).map((c) => c.slug)).toEqual([
      'fish',
      'beef-mutton',
      'chicken-roast',
      'egg',
      'drinks',
    ]);
  });

  it('keeps the API order when an older backend sends no sort_order', () => {
    const list = [{ slug: 'b', name: 'B' }, { slug: 'a', name: 'A' }];
    expect(orderCategories(list).map((c) => c.slug)).toEqual(['b', 'a']);
  });

  it('reads sort_order from the menu item category', () => {
    const item = normalizeMenuItem({ id: 1, name: '7Up', slug: '7up', category: { id: 9, name: 'Drinks', slug: 'drinks', sort_order: '700' } });
    expect(item.category?.sort_order).toBe(700);
  });
});

describe('Jeddah service area (mirrors config/service_area.php)', () => {
  it.each(['Zeddha', 'Zeddah', 'jeddha', 'Jiddah', 'জেদ্দা', 'جدة'])('%s is Jeddah', (name) => {
    expect(canonicalCity(name)).toBe('Jeddah');
  });

  it('covers North Obhur and the south, but not Makkah or Riyadh', () => {
    expect(serviceCityFor(21.78, 39.1)).toBe('jeddah');
    expect(serviceCityFor(21.33, 39.23)).toBe('jeddah');
    expect(serviceCityFor(21.4225, 39.8262)).toBeNull();
    expect(serviceCityFor(24.7136, 46.6753)).toBeNull();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import InstantOrderScreen from '@/app/order';
import { ExtraOrderSheet } from '@/components/shared/ExtraOrderSheet';
import { PriceBreakdown } from '@/components/shared/PriceBreakdown';
import { checkoutCart, getCart, normalizeCart, replaceCart } from '@/lib/api/endpoints/cart';
import { getAllFoods } from '@/lib/api/endpoints/foods';
import { cancelOrder, createExtraOrder, quoteOrder } from '@/lib/api/endpoints/orders';
import { getExtraOptions } from '@/lib/api/endpoints/subscriptions';
import { normalizeExtraOptions, normalizeQuote } from '@/lib/api/normalize';
import { normalizePricing } from '@/lib/api/pricing';
import type { MenuItem } from '@/lib/api/types/catalog';
import { useAuthStore, useInstantOrderStore } from '@/lib/store';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/lib/api/endpoints/cart', () => ({
  ...jest.requireActual('@/lib/api/endpoints/cart'),
  getCart: jest.fn(),
  replaceCart: jest.fn(),
  checkoutCart: jest.fn(),
}));
jest.mock('@/lib/api/endpoints/foods', () => ({ getAllFoods: jest.fn() }));
jest.mock('@/lib/api/endpoints/orders', () => ({
  ...jest.requireActual('@/lib/api/endpoints/orders'),
  quoteOrder: jest.fn(),
  createExtraOrder: jest.fn(),
  cancelOrder: jest.fn(),
}));
jest.mock('@/lib/api/endpoints/subscriptions', () => ({
  ...jest.requireActual('@/lib/api/endpoints/subscriptions'),
  getExtraOptions: jest.fn(),
}));
jest.mock('@/components/shared/AddressFormSheet', () => ({ AddressFormSheet: () => null }));

let mockSignedIn = true;
jest.mock('@/lib/query/hooks/useIsSignedIn', () => ({ useIsSignedIn: () => mockSignedIn }));
jest.mock('@/lib/query/hooks', () => ({
  ...jest.requireActual('@/lib/query/hooks'),
  useIsSignedIn: () => mockSignedIn,
  useProfile: () => ({ data: { phone: '+966500000000' } }),
  useAddresses: () => ({
    data: mockSignedIn ? [{ id: 7, label: 'Home', line1: 'Home', formatted: 'Home, Riyadh', is_default: true }] : undefined,
  }),
  useOrderingStatus: () => ({ data: { open: true, all_day: true } }),
  usePackagesOnSale: () => ({ data: [], isLoading: false }),
  usePaymentMethods: () => ({
    data: {
      moyasar: { enabled: true, order_fee: '1.00' },
      cash: { enabled: true, subscriptions: true },
      manual: { enabled: true, subscriptions: true, label: 'bKash / Nagad' },
    },
  }),
}));

const breakdown = (over: Record<string, unknown> = {}) => ({
  subtotal: 40, delivery_fee: 4, card_fee: 0, vat_rate: 15, vat_included: true,
  vat_amount: 5.74, vat_added: 0, total: 44, currency: 'SAR', ...over,
});
const pricing = { standard: breakdown(), card: breakdown({ card_fee: 1, vat_amount: 5.87, total: 45 }) };
const cart = (over: Record<string, unknown> = {}) =>
  normalizeCart({
    items: [{ id: 1, kind: 'item', menu_item_id: 1, name: 'Rice', unit_price: '40.00', quantity: 1, line_total: '40.00', is_available: true }],
    item_count: 1, subtotal: '40.00', delivery_fee: '4.00', total: '44.00', card_fee: '1.00', card_total: '45.00',
    pricing, delivery_unavailable: false, ...over,
  });

const dish = (id: number, name: string, is_addon: boolean, base_price = 5) =>
  ({ id, name, slug: name, is_addon, base_price, image_url: null, allergens: [], dietary_tags: [], description: null }) as unknown as MenuItem;

let client: QueryClient;
const ui = (node: React.ReactElement) => <QueryClientProvider client={client}>{node}</QueryClientProvider>;
const press = async (id: string) => fireEvent.press(await screen.findByTestId(id));

beforeEach(async () => {
  jest.clearAllMocks();
  mockSignedIn = true;
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false }, mutations: { gcTime: Infinity } } });
  await useAuthStore.persist.rehydrate();
  await useInstantOrderStore.persist.rehydrate();
  useAuthStore.setState({ token: 'token', hasHydrated: true });
  useInstantOrderStore.getState().clear();
  useInstantOrderStore.getState().add({ menu_item_id: 1, name: 'Rice', unit_price: 40, image_url: null });
  (getCart as jest.Mock).mockResolvedValue(cart());
  (replaceCart as jest.Mock).mockImplementation(async (body) =>
    cart({
      items: body.items.map((l: { menu_item_id: number; quantity: number }) => ({
        id: l.menu_item_id, kind: 'item', menu_item_id: l.menu_item_id, name: 'Dish', unit_price: l.menu_item_id === 1 ? '40.00' : '20.00', quantity: l.quantity, line_total: '40.00', is_available: true,
      })),
    }),
  );
  (getAllFoods as jest.Mock).mockResolvedValue([dish(2, 'Chicken Curry', false, 20), dish(3, 'Raita', true)]);
});
afterEach(() => client.clear());

describe('reading the server figures', () => {
  it('keeps "not priced" (null) apart from "an older API" (absent)', () => {
    expect(normalizePricing(null)).toBeNull();
    expect(normalizeQuote({ pricing: null }).pricing).toBeNull();
    expect('pricing' in normalizeQuote({})).toBe(false);
    expect(normalizeExtraOptions({ can_add: false, deliveries: [] })).toEqual({ can_add: false, deliveries: [] });
  });

  it('shows VAT added on top as its own line', async () => {
    await render(
      <PriceBreakdown
        breakdown={breakdown({ vat_included: false, vat_amount: 6.6, vat_added: 6.6, total: 50.6 })}
        itemsLabel="Items"
        testID="x"
      />,
    );
    expect(screen.getByTestId('x-vat')).toHaveTextContent(/^VAT \(15%\).*6\.60/);
    expect(screen.getByTestId('x-total')).toHaveTextContent(/50\.60/);
  });
});

describe('cart checkout', () => {
  it('prices for the selected address and sends the total of the chosen method', async () => {
    (checkoutCart as jest.Mock).mockRejectedValue({ status: 422, message: 'no', code: 'validation' });
    await render(ui(<InstantOrderScreen />));
    await waitFor(() => expect(screen.getByTestId('order-total')).toHaveTextContent(/45/));
    expect([...(getCart as jest.Mock).mock.calls, ...(replaceCart as jest.Mock).mock.calls].some((c) => c.includes(7))).toBe(true);
    expect(screen.getByTestId('order-delivery')).toHaveTextContent(/4/);
    expect(screen.getByTestId('order-fee')).toHaveTextContent(/1/);
    expect(screen.getByTestId('order-vat')).toHaveTextContent(/Includes VAT \(15%\).*5\.87/);

    await act(async () => fireEvent.press(screen.getByText(/^Place order/)));
    await waitFor(() => expect(checkoutCart).toHaveBeenCalledTimes(1));
    expect((checkoutCart as jest.Mock).mock.calls[0][0]).toMatchObject({ address_id: 7, expected_total: 45, gateway: 'moyasar' });

    await press('pay-method-cash');
    expect(screen.queryByTestId('order-fee')).toBeNull();
    expect(screen.getByTestId('order-total')).toHaveTextContent(/44/);
    await act(async () => fireEvent.press(screen.getByText(/^Place order/)));
    await waitFor(() => expect(checkoutCart).toHaveBeenCalledTimes(2));
    expect((checkoutCart as jest.Mock).mock.calls[1][0]).toMatchObject({ expected_total: 44, gateway: 'cash' });
  });

  it('blocks checkout where we do not deliver', async () => {
    (getCart as jest.Mock).mockResolvedValue(cart({ delivery_unavailable: true, pricing: null }));
    (replaceCart as jest.Mock).mockResolvedValue(cart({ delivery_unavailable: true, pricing: null }));
    await render(ui(<InstantOrderScreen />));
    expect(await screen.findByTestId('order-undeliverable')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByText(/^Place order/)));
    expect(checkoutCart).not.toHaveBeenCalled();
  });

  it('says delivery and VAT come at checkout when signed out', async () => {
    mockSignedIn = false;
    useAuthStore.setState({ token: null });
    await render(ui(<InstantOrderScreen />));
    expect(await screen.findByTestId('order-price-later')).toBeTruthy();
    expect(screen.queryByTestId('order-delivery')).toBeNull();
  });

  it('adds extra food, add-ons first, into the same basket', async () => {
    await render(ui(<InstantOrderScreen />));
    await press('order-add-food');
    await screen.findByText('Raita');
    const order = screen.getAllByTestId(/^pick-\d+$/).map((n) => n.props.testID);
    expect(order).toEqual(['pick-3', 'pick-2']);
    await act(async () => fireEvent.press(screen.getByLabelText('Add Chicken Curry')));
    expect(useInstantOrderStore.getState().lines.map((l) => l.menu_item_id)).toEqual([1, 2]);
    expect(screen.getByTestId('added-total')).toHaveTextContent(/20/);
  });
});

describe('extra food on a plan meal', () => {
  const options = normalizeExtraOptions({
    can_add: true,
    deliveries: [
      { delivery_id: 100, date: '2027-01-03', slot_id: 1, slot_name: 'Lunch', cutoff_at: '2099-01-01T00:00:00Z', extras: [] },
      {
        delivery_id: 101, date: '2027-01-03', slot_id: 2, slot_name: 'Dinner', cutoff_at: '2099-01-01T00:00:00Z',
        extras: [{ order_id: 9, order_number: '261201-001', type: 'extra', status: 'confirmed', payment_state: 'cash_due', total_amount: 5, cash_to_collect: 5, can_cancel: true, items: [{ name: 'Raita', quantity: 1, unit_price: 5, kind: 'item' }] }],
      },
    ],
  });

  beforeEach(() => {
    (getExtraOptions as jest.Mock).mockResolvedValue(options);
    (quoteOrder as jest.Mock).mockResolvedValue({
      standard: breakdown({ subtotal: 20, delivery_fee: 0, total: 20 }),
      card: breakdown({ subtotal: 20, delivery_fee: 0, card_fee: 1, total: 21 }),
    });
    (createExtraOrder as jest.Mock).mockResolvedValue({ kind: 'order', order: { id: 5 } });
  });

  it('orders for the chosen meal at the server price, paid in cash', async () => {
    await render(ui(<ExtraOrderSheet open onClose={jest.fn()} subscriptionId={10} />));
    await press('chip-meal-101');
    expect(screen.getByTestId('extra-9')).toHaveTextContent(/Pay cash/);
    await act(async () => fireEvent.press(await screen.findByLabelText('Add Chicken Curry')));

    await waitFor(() => expect(screen.getByTestId('extra-total')).toHaveTextContent(/21/));
    expect(quoteOrder).toHaveBeenLastCalledWith({ daily_delivery_id: 101, items: [{ menu_item_id: 2, quantity: 1 }], packages: [] });

    await press('pay-method-cash');
    expect(screen.getByTestId('extra-total')).toHaveTextContent(/20/);
    await act(async () => fireEvent.press(screen.getByTestId('extra-submit')));
    await waitFor(() => expect(createExtraOrder).toHaveBeenCalledTimes(1));
    expect((createExtraOrder as jest.Mock).mock.calls[0][0]).toEqual({
      daily_delivery_id: 101, items: [{ menu_item_id: 2, quantity: 1 }], packages: [], gateway: 'cash',
    });
  });

  it('offers no cancel when the server says it can no longer be cancelled', async () => {
    const extra = { ...options.deliveries[1].extras[0], can_cancel: false };
    (getExtraOptions as jest.Mock).mockResolvedValue({
      ...options,
      deliveries: [{ ...options.deliveries[1], extras: [extra] }],
    });
    await render(ui(<ExtraOrderSheet open onClose={jest.fn()} subscriptionId={10} />));
    expect(await screen.findByTestId('extra-9')).toBeTruthy();
    expect(screen.queryByTestId('cancel-extra-9')).toBeNull();
  });

  it('cancels an extra the server still allows', async () => {
    (cancelOrder as jest.Mock).mockResolvedValue({ id: 9, daily_delivery_id: 101 });
    await render(ui(<ExtraOrderSheet open onClose={jest.fn()} subscriptionId={10} deliveryId={101} />));
    await press('cancel-extra-9');
    await act(async () => fireEvent.press(screen.getByText('Cancel order')));
    await waitFor(() => expect(cancelOrder).toHaveBeenCalledWith(9, undefined));
  });
});

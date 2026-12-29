import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import CheckoutScreen from '@/app/checkout';
import { getBuilderBoxes, getSubscriptionQuote } from '@/lib/api/endpoints/builder';
import { createSubscription } from '@/lib/api/endpoints/subscriptions';
import type { BuilderBoxes, SubscriptionQuote } from '@/lib/api/types/builder';
import { useAuthPromptStore, useCartStore } from '@/lib/store';

const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: mockReplace, dismissTo: mockDismissTo, back: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/lib/api/endpoints/builder', () => ({
  ...jest.requireActual('@/lib/api/endpoints/builder'),
  getBuilderBoxes: jest.fn(),
  getSubscriptionQuote: jest.fn(),
}));
jest.mock('@/lib/api/endpoints/subscriptions', () => ({
  ...jest.requireActual('@/lib/api/endpoints/subscriptions'),
  createSubscription: jest.fn(),
}));
const mockBoxes = getBuilderBoxes as jest.MockedFunction<typeof getBuilderBoxes>;
const mockQuote = getSubscriptionQuote as jest.MockedFunction<typeof getSubscriptionQuote>;
const mockCreate = createSubscription as jest.MockedFunction<typeof createSubscription>;

let mockSignedIn = false;
let mockProfile: unknown;
let mockAddressList: unknown[] | undefined;
const mockOpenCheckout = jest.fn();
jest.mock('@/lib/query/hooks', () => ({
  ...jest.requireActual('@/lib/query/hooks'),
  useIsSignedIn: () => mockSignedIn,
  useProfile: () => ({ data: mockProfile, refetch: jest.fn() }),
  useAddresses: () => ({
    data: mockSignedIn
      ? (mockAddressList ?? [
          { id: 7, label: 'Home', line1: 'Home street', formatted: 'Home street, Riyadh', is_default: true },
          { id: 8, label: 'Office', line1: 'Office street', formatted: 'Office street, Riyadh', is_default: false },
        ])
      : undefined,
  }),
  usePaymentMethods: () => ({ data: {
    moyasar: { enabled: true, subscription_fee: '1.00' },
    cash: { enabled: true, subscriptions: true },
    manual: { enabled: true, subscriptions: true, label: 'bKash / Nagad' },
  } }),
  useOpenCheckout: () => mockOpenCheckout,
}));

const menu = {
  meals: [
    { id: 1, name: 'Lunch', start_time: '12:00', end_time: '14:00' },
    { id: 2, name: 'Dinner', start_time: '19:00', end_time: '21:00' },
  ],
  boxes: [
    { id: 10, name: 'Chicken Box', items: [{ menu_item_id: 1, name: 'Chicken', quantity: 1, allergens: [] }], allergens: [], allergens_declared: true },
    { id: 20, name: 'Soup Box', items: [{ menu_item_id: 2, name: 'Soup', quantity: 1, allergens: [] }], allergens: [], allergens_declared: true },
  ],
  options: [
    { day_number: null, slot_id: 1, box_ids: [10], hidden_count: 0 },
    { day_number: null, slot_id: 2, box_ids: [20], hidden_count: 0 },
  ],
  first_date: '2027-01-03',
  last_date: '2027-04-30',
} as unknown as BuilderBoxes;
const quote = (price: number) => ({ price, price_per_day: price / 3, schedule: [], boxes: [], meals: [] }) as unknown as SubscriptionQuote;
const dates = ['2027-01-03', '2027-01-05', '2027-01-08'];

const ui = () => (
  <QueryClientProvider client={client}>
    <CheckoutScreen />
  </QueryClientProvider>
);
let client: QueryClient;
const tap = async (id: string) => fireEvent.press(await screen.findByTestId(id));
const ready = () => waitFor(() => expect(screen.getByTestId('checkout-total')).toBeTruthy());

describe('subscription checkout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    mockSignedIn = false;
    mockProfile = undefined;
    mockAddressList = undefined;
    const draft = useCartStore.getState();
    draft.clear();
    draft.answer({ allergies: [], slotIds: [1, 2], days: 3, type: 'classic' });
    draft.choosePlan({ kind: 'custom' });
    draft.setDates(dates);
    mockBoxes.mockResolvedValue(menu);
    mockQuote.mockResolvedValue(quote(39));
  });

  it('shows a visitor everything, then asks to sign in and remembers the way back', async () => {
    await render(ui());
    await ready();
    expect(screen.getByTestId('checkout-total')).toHaveTextContent(/39/);
    await tap('checkout-submit');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(useAuthPromptStore.getState().open).toBe(true);
    expect(useCartStore.getState().resumeAt).not.toBeNull();
    expect(useCartStore.getState().dates).toEqual(dates);
  });

  it('continues in place after signing in, with a different address for dinner', async () => {
    const view = await render(ui());
    await ready();
    mockSignedIn = true;
    await view.rerender(ui());

    await tap('meal-address-2');
    await act(async () => {
      fireEvent.press(screen.getAllByText('Office').at(-1)!);
    });
    expect(useCartStore.getState().mealAddresses).toEqual({ 2: 8 });

    mockCreate.mockResolvedValue({ kind: 'checkout', checkoutUrl: 'https://pay.test/1' });
    mockOpenCheckout.mockResolvedValue(55);
    await tap('checkout-submit');
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate.mock.calls[0][0]).toEqual({
      custom: { type: 'classic', slot_ids: [1, 2], days: 3 },
      delivery_dates: dates,
      // Tuesday, Friday and Sunday.
      selections: [2, 5, 7].flatMap((weekday) => [
        { weekday, slot_id: 1, package_id: 10 },
        { weekday, slot_id: 2, package_id: 20 },
      ]),
      avoid_allergens: [],
      address_id: 7,
      addresses: [{ slot_id: 2, address_id: 8 }],
      expected_total: 39,
      gateway: 'moyasar',
    });
    expect(mockCreate.mock.calls[0][1]).toMatch(/^sub-/);
    expect(mockOpenCheckout).toHaveBeenCalledWith('https://pay.test/1');
    // Not paid yet: the draft stays for another try.
    expect(useCartStore.getState().source).not.toBeNull();
  });

  it('adds the card fee only for card, and never to expected_total', async () => {
    mockSignedIn = true;
    mockQuote.mockResolvedValue({ ...quote(39), card_fee: 2, card_total: 41 });
    await render(ui());
    await ready();
    // The quote decides, not a number in the app.
    expect(screen.getByTestId('checkout-fee')).toHaveTextContent(/Card processing fee.*2/);
    expect(screen.getByTestId('checkout-total')).toHaveTextContent(/41/);
    expect(screen.getByTestId('checkout-submit')).toHaveTextContent(/41/);

    for (const method of ['cash', 'manual']) {
      await tap(`pay-method-${method}`);
      expect(screen.queryByTestId('checkout-fee')).toBeNull();
      expect(screen.getByTestId('checkout-total')).toHaveTextContent(/39/);
      expect(screen.getByTestId('checkout-submit')).toHaveTextContent(/39/);
    }

    await tap('pay-method-card');
    mockCreate.mockResolvedValue({ kind: 'checkout', checkoutUrl: 'https://pay.test/3' });
    mockOpenCheckout.mockResolvedValue(null);
    await tap('checkout-submit');
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ expected_total: 39, gateway: 'moyasar' });
  });

  it('shows no fee until there is an account and an address, and asks for the address', async () => {
    const view = await render(ui());
    await ready();
    expect(screen.queryByTestId('checkout-fee')).toBeNull();

    mockSignedIn = true;
    mockAddressList = [];
    await view.rerender(ui());
    expect(screen.queryByTestId('checkout-fee')).toBeNull();
    expect(screen.getByTestId('checkout-total')).toHaveTextContent(/39/);
    expect(screen.getByTestId('checkout-submit')).toHaveTextContent('Add a delivery address');
    await tap('checkout-submit');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('adds the allergies of the account that signed in, and says a box was replaced', async () => {
    useCartStore.getState().setChoices({ '7:1': 99 });
    mockSignedIn = true;
    mockProfile = { dietary_preferences: { avoid_allergens: ['fish'] } };
    await render(ui());
    await ready();
    expect(mockBoxes).toHaveBeenCalledWith(expect.objectContaining({ avoid_allergens: ['fish'] }));
    expect(screen.getByText(/1 meal box you chose is no longer available/)).toBeTruthy();
  });

  it('shows a changed price and only charges it after another tap', async () => {
    mockSignedIn = true;
    mockCreate.mockRejectedValueOnce({
      status: 409,
      code: 'conflict',
      reason: 'price_changed',
      message: 'The price has changed.',
      details: { quote: { price: '42.00', price_per_day: '14.00' } },
    });
    await render(ui());
    await ready();
    await tap('checkout-submit');
    expect(await screen.findByText('The price has changed.')).toBeTruthy();
    // 42 for the plan and the card fee on top.
    expect(screen.getByTestId('checkout-total')).toHaveTextContent(/43/);
    expect(mockCreate).toHaveBeenCalledTimes(1);

    mockCreate.mockResolvedValue({ kind: 'checkout', checkoutUrl: 'https://pay.test/2' });
    mockOpenCheckout.mockResolvedValue(null);
    await tap('checkout-submit');
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
    expect(mockCreate.mock.calls[1][0].expected_total).toBe(42);
    expect(mockCreate.mock.calls[1][1]).not.toBe(mockCreate.mock.calls[0][1]);
  });

  it('leads a refused box back to the box step', async () => {
    mockSignedIn = true;
    mockCreate.mockRejectedValue({ status: 422, code: 'validation', reason: 'box_unavailable', message: 'That box is gone.' });
    await render(ui());
    await ready();
    await tap('checkout-submit');
    await tap('checkout-fix');
    expect(useCartStore.getState().builderStep).toBe('boxes');
    expect(mockDismissTo).toHaveBeenCalledWith('/subscribe');
  });

  it('does not sell a schedule with a day that closed meanwhile', async () => {
    mockSignedIn = true;
    mockBoxes.mockResolvedValue({ ...menu, first_date: '2027-01-04' });
    await render(ui());
    expect(await screen.findByTestId('checkout-incomplete')).toBeTruthy();
    expect(screen.getByTestId('checkout-submit').props.accessibilityState.disabled).toBe(true);
  });

  const bill = (card_fee: number, total: number) => ({
    subtotal: 39, delivery_fee: 6, card_fee, vat_rate: 15, vat_included: true, vat_amount: 5.87, vat_added: 0, total,
  });

  it('prices for the chosen address and expects the total of the chosen method', async () => {
    mockSignedIn = true;
    mockQuote.mockResolvedValue({ ...quote(39), pricing: { standard: bill(0, 45), card: bill(1, 46) } });
    mockCreate.mockResolvedValue({ kind: 'checkout', checkoutUrl: 'https://pay.test/4' });
    mockOpenCheckout.mockResolvedValue(null);
    await render(ui());
    await ready();
    expect(mockQuote).toHaveBeenLastCalledWith(expect.objectContaining({ address_id: 7 }));
    expect(screen.getByTestId('checkout-delivery')).toHaveTextContent(/6/);
    expect(screen.getByTestId('checkout-total')).toHaveTextContent(/46/);
    await tap('checkout-submit');
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ expected_total: 46 });

    await tap('pay-method-cash');
    expect(screen.getByTestId('checkout-total')).toHaveTextContent(/45/);
    await tap('checkout-submit');
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
    expect(mockCreate.mock.calls[1][0]).toMatchObject({ expected_total: 45, gateway: 'cash' });
  });

  it('does not sell a plan where we do not deliver', async () => {
    mockSignedIn = true;
    mockQuote.mockResolvedValue({ ...quote(39), pricing: null });
    await render(ui());
    expect(await screen.findByTestId('checkout-unavailable')).toBeTruthy();
    expect(screen.getByTestId('checkout-submit').props.accessibilityState.disabled).toBe(true);
  });

});

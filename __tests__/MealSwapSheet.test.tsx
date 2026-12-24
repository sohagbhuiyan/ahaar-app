import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { MealSwapSheet } from '@/components/shared/MealSwapSheet';
import { applyMealSwap, getSwapOptions } from '@/lib/api/endpoints/swap';
import type { DeliverySwapOptions, SwapTarget } from '@/lib/api/types/swap';
import { useAuthStore } from '@/lib/store';

jest.mock('@/lib/api/endpoints/swap', () => ({
  ...jest.requireActual('@/lib/api/endpoints/swap'),
  getSwapOptions: jest.fn(),
  applyMealSwap: jest.fn(),
}));
const mockOptions = getSwapOptions as jest.MockedFunction<typeof getSwapOptions>;
const mockApply = applyMealSwap as jest.MockedFunction<typeof applyMealSwap>;

const meal = (delivery_id: number, delivery_date: string, name: string | null, dishes: string[]) => ({
  delivery_id,
  delivery_date,
  slot_id: 1,
  slot_name: 'Lunch',
  box: name ? { id: delivery_id, name, image_url: null, items: [] } : null,
  dishes: dishes.map((dish) => ({ name: dish, quantity: 1 })),
});
const target = (over: Partial<SwapTarget>, ...args: Parameters<typeof meal>): SwapTarget => ({
  ...meal(...args),
  eligible: true,
  reason: null,
  message: null,
  ...over,
});
const options = (over: Partial<DeliverySwapOptions> = {}): DeliverySwapOptions => ({
  ...meal(31, '2027-01-04', 'Chicken Box', ['Chicken', 'Rice']),
  cutoff_at: null,
  can_swap: true,
  blocked_reason: null,
  blocked_message: null,
  targets: [
    target({}, 34, '2027-01-07', 'Beef Box', ['Beef', 'Bread']),
    target({ eligible: false, reason: 'same_box', message: 'Both days have the same meal.' }, 35, '2027-01-08', 'Chicken Box', ['Chicken']),
  ],
  ...over,
});

const onClose = jest.fn();
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}>
      <MealSwapSheet open onClose={onClose} deliveryId={31} subscriptionId={9} />
    </QueryClientProvider>,
  );

describe('MealSwapSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({ token: 'tok', hasHydrated: true });
    mockOptions.mockResolvedValue(options());
  });

  it('shows both days as they will be, then swaps the two whole meals', async () => {
    mockApply.mockResolvedValue({ swap_id: 1, deliveries: [] });
    await show();

    expect(await screen.findByText('Beef, Bread')).toBeTruthy();
    expect(screen.getByText(/Both days have the same meal/)).toBeTruthy();
    expect(screen.queryByTestId('swap-target-35')).toBeNull();

    await fireEvent.press(screen.getByTestId('swap-target-34'));
    expect(mockApply).not.toHaveBeenCalled();
    expect(screen.getByText('Each meal can be swapped once, so this cannot be undone.')).toBeTruthy();
    expect(screen.getAllByText(/will be$/)).toHaveLength(2);

    await fireEvent.press(screen.getByTestId('swap-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockApply).toHaveBeenCalledWith(9, { from_delivery_id: 31, to_delivery_id: 34 });
  });

  it("says why a meal cannot move, in the server's words", async () => {
    mockOptions.mockResolvedValue(
      options({ can_swap: false, blocked_reason: 'past_cutoff', blocked_message: 'Changes have closed.', targets: [] }),
    );
    await show();
    expect(await screen.findByText('Changes have closed.')).toBeTruthy();
  });

  it('names the dishes of an older meal that has no box', async () => {
    mockOptions.mockResolvedValue(
      options({ box: null, targets: [target({}, 34, '2027-01-07', null, ['Fish', 'Salad'])] }),
    );
    await show();
    expect(await screen.findByText('Fish, Salad')).toBeTruthy();
  });

  it('keeps the sheet open when the server refuses', async () => {
    mockApply.mockRejectedValue({ status: 422, code: 'validation', reason: 'already_swapped', message: 'Already swapped.' });
    await show();
    await fireEvent.press(await screen.findByTestId('swap-target-34'));
    await fireEvent.press(screen.getByTestId('swap-confirm'));
    expect(await screen.findByText('Already swapped.')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ChangeMealSheet } from '@/components/shared/ChangeMealSheet';
import { changeBox, getBoxChangeOptions } from '@/lib/api/endpoints/swap';
import type { MealBox } from '@/lib/api/types/builder';
import type { BoxChangeOptions } from '@/lib/api/types/swap';
import { useAuthStore } from '@/lib/store';

jest.mock('@/lib/api/endpoints/swap', () => ({
  ...jest.requireActual('@/lib/api/endpoints/swap'),
  getBoxChangeOptions: jest.fn(),
  changeBox: jest.fn(),
}));
const mockOptions = getBoxChangeOptions as jest.MockedFunction<typeof getBoxChangeOptions>;
const mockChange = changeBox as jest.MockedFunction<typeof changeBox>;

const box = (id: number, name: string): MealBox => ({
  id, name, description: null, image_url: null, subscription_type: null, allergens: [], allergens_declared: true,
  items: [{ menu_item_id: id, name: `${name} dish`, image_url: null, quantity: 1, allergens: [] }],
});
const options = (over: Partial<BoxChangeOptions> = {}): BoxChangeOptions => ({
  delivery_id: 31, delivery_date: '2027-01-04', slot_name: 'Lunch', box_id: 10, cutoff_at: null,
  can_change: true, blocked_message: null, boxes: [box(10, 'Chicken Box'), box(11, 'Fish Box')], hidden_count: 0, ...over,
});
const onClose = jest.fn();
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}>
      <ChangeMealSheet deliveryId={31} onClose={onClose} />
    </QueryClientProvider>,
  );

describe('ChangeMealSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({ token: 'tok', hasHydrated: true });
    mockOptions.mockResolvedValue(options());
  });

  it("takes another box of that day's menu", async () => {
    mockChange.mockResolvedValue(undefined);
    await show();
    expect(await screen.findByText(/Chicken Box$/)).toBeTruthy();
    // Nothing to save while the box is the one already on it.
    expect(screen.getByTestId('change-meal-save').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('change-to-11'));
    await fireEvent.press(screen.getByTestId('change-meal-save'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockChange).toHaveBeenCalledWith(31, 11);
  });

  it("says why it cannot change, in the server's words", async () => {
    mockOptions.mockResolvedValue(options({ can_change: false, blocked_message: 'Changes have closed.', boxes: [] }));
    await show();
    expect(await screen.findByText('Changes have closed.')).toBeTruthy();
    expect(screen.queryByTestId('change-meal-save')).toBeNull();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { MealAddressSheet } from '@/components/shared/MealAddressSheet';
import { changeSubscriptionAddress } from '@/lib/api/endpoints/subscriptions';
import type { Subscription } from '@/lib/api/types/subscription';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api/endpoints/subscriptions', () => ({
  ...jest.requireActual('@/lib/api/endpoints/subscriptions'),
  changeSubscriptionAddress: jest.fn(),
}));
const mockChange = changeSubscriptionAddress as jest.MockedFunction<typeof changeSubscriptionAddress>;
jest.mock('@/lib/query/hooks', () => ({
  ...jest.requireActual('@/lib/query/hooks'),
  useAddresses: () => ({
    data: [
      { id: 7, label: 'Home', line1: 'Home', formatted: 'Home street' },
      { id: 8, label: 'Office', line1: 'Office', formatted: 'Office street' },
    ],
  }),
}));

const subscription = {
  id: 9,
  address_id: 7,
  slots: [{ id: 2, name: 'Dinner', address_id: 7, delivery_address: null }],
} as unknown as Subscription;

const show = async (target: number | 'all') => {
  const onClose = jest.fn();
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <MealAddressSheet subscription={subscription} target={target} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
};

describe('MealAddressSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockChange.mockResolvedValue({ subscription, change: { updated: 5, kept: 1 } });
  });

  it('moves one meal', async () => {
    const onClose = await show(2);
    expect(screen.getByText('Where should Dinner go?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Office'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockChange).toHaveBeenCalledWith(9, { address_id: 8, slot_id: 2 });
  });

  it('moves all of them', async () => {
    await show('all');
    await fireEvent.press(screen.getByText('Office'));
    await waitFor(() => expect(mockChange).toHaveBeenCalledWith(9, { address_id: 8 }));
  });
});

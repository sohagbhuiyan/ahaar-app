import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AddressPicker } from '@/components/shared/AddressPicker';
import { deleteAddress } from '@/lib/api/endpoints/profile';
import type { Address } from '@/lib/api/types/catalog';
import { queryKeys } from '@/lib/query/keys';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api/endpoints/profile', () => ({
  ...jest.requireActual('@/lib/api/endpoints/profile'),
  deleteAddress: jest.fn(),
}));
const mockDelete = deleteAddress as jest.MockedFunction<typeof deleteAddress>;

const list = [
  { id: 7, label: 'Home', line1: 'Home', formatted: 'Home street', is_default: true },
  { id: 8, label: 'Office', line1: 'Office', formatted: 'Office street', used_by_plan: true },
] as Address[];

describe('AddressPicker', () => {
  it('asks before deleting, warns about a plan, and never chooses by that tap', async () => {
    mockDelete.mockResolvedValue(undefined);
    const client = new QueryClient();
    client.setQueryData(queryKeys.profile.addresses(), list);
    const onChange = jest.fn();
    await render(
      <QueryClientProvider client={client}>
        <AddressPicker addresses={list} value={7} onChange={onChange} />
      </QueryClientProvider>,
    );

    await fireEvent.press(screen.getByTestId('delete-address-8'));
    expect(screen.getByText('Delete this address?')).toBeTruthy();
    expect(screen.getByText(/A plan of yours still delivers here/)).toBeTruthy();
    expect(mockDelete).not.toHaveBeenCalled();

    await fireEvent.press(screen.getAllByText('Delete').at(-1)!);
    await waitFor(() => expect(mockDelete).toHaveBeenCalled());
    expect(mockDelete.mock.calls[0][0]).toBe(8);
    await waitFor(() =>
      expect(client.getQueryData<Address[]>(queryKeys.profile.addresses())?.map((a) => a.id)).toEqual([7]),
    );
    expect(onChange).not.toHaveBeenCalled();
  });
});

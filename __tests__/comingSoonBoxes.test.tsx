import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import PackageDetailScreen from '@/app/package/[id]';
import PackagesScreen from '@/app/packages';
import { apiClient } from '@/lib/api/client';
import { normalizeQuote, normalizeSubscription } from '@/lib/api/normalize';
import { usePackagesOnSale } from '@/lib/query/hooks';
import { useInstantOrderStore } from '@/lib/store';

const mockPush = jest.fn();
let mockId = '2';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: mockId }),
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

const raw = (id: number, name: string, soon: boolean) => ({
  id,
  name,
  slug: name,
  price: '25.00',
  a_la_carte_price: '40.00',
  coming_soon: soon,
  items: [{ menu_item_id: id, name: 'Rice', quantity: 1, allergens: [] }],
});
const soon = raw(2, 'Announced Box', true);
const sold = raw(1, 'Sold Box', false);

describe('boxes that are coming soon', () => {
  let client: QueryClient;
  let get: jest.SpyInstance;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    jest.clearAllMocks();
    useInstantOrderStore.getState().clear();
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    get = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => ({
      data: { data: url === '/ordering/status' ? { open: true, reason: null, all_day: true } : url === '/packages' ? [soon, sold] : url === '/packages/2' ? soon : sold },
    }));
  });
  afterEach(() => get.mockRestore());

  it('lists them last, with a badge and no way to add them', async () => {
    await render(<PackagesScreen />, { wrapper });
    expect(await screen.findByTestId('package-coming-soon-2')).toHaveTextContent('Coming soon');
    expect(get).toHaveBeenCalledWith('/packages', { params: { include_coming_soon: 1 } });
    expect(screen.queryByTestId('package-add-2')).toBeNull();
    expect(screen.queryByTestId('package-coming-soon-1')).toBeNull();
    expect(screen.getAllByText(/ Box$/).map((node) => node.props.children)).toEqual([
      'Sold Box',
      'Announced Box',
    ]);
    await fireEvent.press(screen.getByTestId('package-add-1'));
    expect(useInstantOrderStore.getState().packageLines.map((line) => line.package_id)).toEqual([1]);
  });

  it('opens one to look at, without an order bar', async () => {
    mockId = '2';
    await render(<PackageDetailScreen />, { wrapper });
    expect(await screen.findByTestId('package-coming-soon')).toBeTruthy();
    expect(screen.getByText('Coming soon')).toBeTruthy();
    expect(screen.queryByText(/Add to order/)).toBeNull();
  });

  it('still sells the others', async () => {
    mockId = '1';
    await render(<PackageDetailScreen />, { wrapper });
    expect(await screen.findByText(/Add to order/)).toBeTruthy();
    expect(screen.queryByTestId('package-coming-soon')).toBeNull();
  });

  it('leaves them out where a box is added to an order', async () => {
    const { result } = await renderHook(() => usePackagesOnSale(), { wrapper });
    await waitFor(() => expect(result.current.data?.map((box) => box.id)).toEqual([1]));
  });
});

describe('the card fee from the API', () => {
  it('is read from the quote, and unknown when an older API leaves it out', () => {
    expect(normalizeQuote({ price: '84.00', card_fee: '1.00', card_total: '85.00' })).toMatchObject({
      price: 84,
      card_fee: 1,
      card_total: 85,
    });
    expect(normalizeQuote({ price: '84.00' }).card_fee).toBeUndefined();
  });

  it('is kept apart from the plan price on a subscription', () => {
    const sub = { id: 1, status: 'active', price_paid: '84.00' };
    expect(normalizeSubscription({ ...sub, payment_fee: '1.00' })).toMatchObject({ price_paid: 84, payment_fee: 1 });
    expect(normalizeSubscription(sub).payment_fee).toBe(0);
  });
});

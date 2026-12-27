import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import FoodsScreen from '@/app/(tabs)/foods';
import PackagesScreen from '@/app/packages';
import { apiClient } from '@/lib/api/client';
import { openCheckout } from '@/lib/payments';
import { useFilterStore, useInstantOrderStore } from '@/lib/store';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@shopify/flash-list', () => ({ FlashList: jest.requireActual('react-native').FlatList }));

const on = { open: true, reason: null, accepting: true };
const off = { open: false, reason: 'paused', accepting: false };
const night = { open: false, reason: 'closed', accepting: true };
const status = (dishes: object, boxes: object, message: string | null = null) => ({
  ...dishes, boxes, message, open_time: '10:00', close_time: '23:00', all_day: false, opens_at: null, closes_at: null, timezone: 'Asia/Riyadh',
});

describe('the admin ordering switches in the app', () => {
  let client: QueryClient;
  let ordering: object;
  let get: jest.SpyInstance;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    useFilterStore.getState().reset();
    useInstantOrderStore.getState().clear();
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    get = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/ordering/status') return { data: { data: ordering } };
      if (url === '/menu-items') {
        const dish = { id: 1, name: 'Hilsa', slug: 'hilsa', description: null, base_price: '10.00', is_addon: false, category: null };
        return { data: { data: [dish], meta: { current_page: 1, last_page: 1, per_page: 50, total: 1 } } };
      }
      if (url === '/packages') {
        return { data: { data: [{ id: 4, name: 'Family Box', slug: 'f', price: '25.00', slot_ids: [], items: [] }] } };
      }
      return { data: { data: { allergens: [], types: [], days: { presets: [], min: 1, max: 60 }, meals: [] } } };
    });
  });
  afterEach(() => {
    client.clear();
    get.mockRestore();
  });

  it('shows the admin message and adds no dish while dishes are off', async () => {
    ordering = status(off, on, 'Back after Eid');
    await render(<FoodsScreen />, { wrapper });
    expect(await screen.findByText('Back after Eid')).toBeTruthy();
    expect(screen.getByText("Dishes can't be ordered right now")).toBeTruthy();
    expect(await screen.findByText('Hilsa')).toBeTruthy(); // the menu stays visible
    await fireEvent.press(screen.getByText('Closed'));
    expect(useInstantOrderStore.getState().lines).toHaveLength(0);
  });

  it('still sells boxes then, and stops them by their own switch', async () => {
    ordering = status(off, on);
    const { unmount } = await render(<PackagesScreen />, { wrapper });
    await fireEvent.press(await screen.findByTestId('package-add-4'));
    expect(useInstantOrderStore.getState().packageLines).toHaveLength(1);
    expect(screen.queryByTestId('order-closed-notice')).toBeNull();
    await unmount();

    useInstantOrderStore.getState().clear();
    client.clear();
    ordering = status(on, off);
    await render(<PackagesScreen />, { wrapper });
    expect(await screen.findByTestId('order-closed-notice')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('package-add-4'));
    expect(useInstantOrderStore.getState().packageLines).toHaveLength(0);
  });

  it('says when it opens outside the hours, and the basket can still be filled', async () => {
    ordering = status(night, night);
    await render(<FoodsScreen />, { wrapper });
    expect(await screen.findByText("We're closed right now")).toBeTruthy();
    await fireEvent.press(await screen.findByText('Add'));
    expect(useInstantOrderStore.getState().lines).toHaveLength(1);
  });

  it('says why the card page did not open', async () => {
    const refused = { code: 'conflict', message: 'Back after Eid', status: 409, reason: 'ordering_closed' };
    const post = jest.spyOn(apiClient, 'post').mockRejectedValue(refused);
    const onRefused = jest.fn();
    await expect(openCheckout('https://www.ahaar.store/en/payments/pay?payment=7', { onRefused })).resolves.toBeNull();
    expect(onRefused).toHaveBeenCalledWith(refused);
    post.mockRestore();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import FoodsScreen from '@/app/(tabs)/foods';
import PackagesScreen from '@/app/packages';
import { apiClient } from '@/lib/api/client';
import { useFilterStore } from '@/lib/store';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));
// The real list measures its rows, which a test has no screen for.
jest.mock('@shopify/flash-list', () => ({ FlashList: jest.requireActual('react-native').FlatList }));

const dish = (id: number, name: string, category: string) => ({
  id,
  name,
  slug: name,
  description: null,
  base_price: '10.00',
  is_addon: false,
  category: { id, name: category, slug: category.toLowerCase(), sort_order: id },
});
// Two pages, as the API sends a longer menu.
const pages: Record<number, unknown[]> = {
  1: [dish(1, 'Hilsa Curry', 'Fish'), dish(2, 'Prawn Bhuna', 'Fish')],
  2: [dish(3, 'Egg Korma', 'Egg')],
};
const box = (id: number, name: string, inside: string, slot_ids: number[]) => ({
  id,
  name,
  slug: name,
  price: '25.00',
  slot_ids,
  items: [{ menu_item_id: id, name: inside, quantity: 1, allergens: [] }],
});

describe('search', () => {
  let client: QueryClient;
  let get: jest.SpyInstance;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    useFilterStore.getState().reset();
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    get = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string, config) => {
      if (url === '/menu-items') {
        const page = (config?.params as { page?: number })?.page ?? 1;
        return { data: { data: pages[page], meta: { current_page: page, last_page: 2, per_page: 2, total: 3 } } };
      }
      if (url === '/ordering/status') return { data: { data: { open: true, reason: null, all_day: true } } };
      if (url === '/packages') {
        return { data: { data: [box(1, 'Family Box', 'Chicken Roast', [1]), box(2, 'Office Box', 'Dal', [2])] } };
      }
      return {
        data: {
          data: {
            allergens: [],
            types: [],
            days: { presets: [], min: 1, max: 60 },
            meals: [
              { id: 1, name: 'Lunch', start_time: '12:00', end_time: '14:00' },
              { id: 2, name: 'Dinner', start_time: '19:00', end_time: '21:00' },
            ],
          },
        },
      };
    });
  });
  afterEach(() => get.mockRestore());

  it('finds dishes from the whole menu, by name and by category', async () => {
    await render(<FoodsScreen />, { wrapper });
    // On the second page.
    expect(await screen.findByText('Egg Korma')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('list-search'), 'korma');
    expect(screen.getByText('Egg Korma')).toBeTruthy();
    expect(screen.queryByText('Hilsa Curry')).toBeNull();
    await fireEvent.press(screen.getByTestId('list-search-clear'));

    await fireEvent.press(screen.getByTestId('chip-fish'));
    expect(screen.getByText('Prawn Bhuna')).toBeTruthy();
    expect(screen.queryByText('Egg Korma')).toBeNull();

    // Typed inside a category that has none: one tap shows it.
    await fireEvent.changeText(screen.getByTestId('list-search'), 'egg');
    await fireEvent.press(screen.getByText('Show 1 result in all'));
    expect(screen.getByText('Egg Korma')).toBeTruthy();
  });

  it('finds a meal box by a dish inside it, and by meal', async () => {
    await render(<PackagesScreen />, { wrapper });
    expect(await screen.findByText('Office Box')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('list-search'), 'roast');
    expect(screen.getByText('Family Box')).toBeTruthy();
    expect(screen.queryByText('Office Box')).toBeNull();
    await fireEvent.press(screen.getByTestId('list-search-clear'));
    await waitFor(() => expect(screen.getByTestId('chip-2')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('chip-2'));
    expect(screen.queryByText('Family Box')).toBeNull();
    expect(screen.getByText('Office Box')).toBeTruthy();
  });
});

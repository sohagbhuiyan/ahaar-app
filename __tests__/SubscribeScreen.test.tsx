import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import SubscribeScreen from '@/app/subscribe';
import { getBuilderBoxes, getSubscriptionQuote } from '@/lib/api/endpoints/builder';
import type { BuilderBoxes, MealBox, SubscriptionQuote } from '@/lib/api/types/builder';
import { useCartStore } from '@/lib/store';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/lib/api/endpoints/builder', () => ({
  ...jest.requireActual('@/lib/api/endpoints/builder'),
  getBuilderBoxes: jest.fn(),
  getSubscriptionQuote: jest.fn(),
}));
const mockBoxes = getBuilderBoxes as jest.MockedFunction<typeof getBuilderBoxes>;
const mockQuote = getSubscriptionQuote as jest.MockedFunction<typeof getSubscriptionQuote>;

jest.mock('@/lib/query/hooks', () => ({
  ...jest.requireActual('@/lib/query/hooks'),
  useProfile: () => ({ data: undefined }),
  useBuilderOptions: () => ({ data: undefined }),
}));

const box = (id: number, name: string, dishes: string[]): MealBox => ({
  id,
  name,
  description: null,
  image_url: null,
  subscription_type: 'classic',
  allergens: ['gluten'],
  allergens_declared: true,
  items: dishes.map((dish, i) => ({ menu_item_id: id * 10 + i, name: dish, image_url: null, quantity: 1, allergens: [] })),
});

const menu = {
  meals: [{ id: 1, name: 'Lunch', start_time: '12:00', end_time: '14:00' }],
  boxes: [box(10, 'Chicken Box', ['Chicken', 'Rice', 'Dal']), box(11, 'Beef Box', ['Beef', 'Bread'])],
  options: [{ day_number: null, slot_id: 1, box_ids: [10, 11], hidden_count: 0 }],
  first_date: '2027-01-03',
  last_date: '2027-04-30',
} as unknown as BuilderBoxes;

const quote = { price: 84, price_per_day: 7, schedule: [], boxes: [], meals: [] } as unknown as SubscriptionQuote;

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}>
      <SubscribeScreen />
    </QueryClientProvider>,
  );
const tap = async (id: string) => fireEvent.press(await screen.findByTestId(id));
const draft = () => useCartStore.getState();

describe('SubscribeScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    draft().clear();
    draft().answer({ allergies: ['fish'], slotIds: [1], days: 12, type: 'classic' });
    draft().choosePlan({ kind: 'custom' });
    mockBoxes.mockResolvedValue(menu);
    mockQuote.mockResolvedValue(quote);
  });

  it('takes exactly the number of days bought', async () => {
    await show();
    // The number of days goes along, so the calendar ends where the purchase does.
    await waitFor(() =>
      expect(mockBoxes).toHaveBeenCalledWith({ type: 'classic', slot_ids: [1], days: 12, avoid_allergens: ['fish'] }),
    );
    await tap('day-2027-01-05');
    expect(await screen.findByText('Pick 11 more days')).toBeTruthy();
    expect(screen.getByTestId('days-done').props.accessibilityState.disabled).toBe(true);
    // Before the first open day.
    expect(screen.getByTestId('day-2027-01-02').props.accessibilityState.disabled).toBe(true);

    await tap('preset-workDays');
    expect(draft().dates).toHaveLength(12);
    expect(draft().dates.slice(0, 6)).toEqual([
      '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-10',
    ]);
    await tap('day-2027-01-08');
    expect(draft().dates).toHaveLength(12);
    await tap('days-done');
    expect(draft().builderStep).toBe('boxes');
  });

  it('offers only quick choices that fit the booking window, and says how far it reaches', async () => {
    jest.useFakeTimers({ now: new Date('2027-01-03T09:00:00'), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick', 'performance'] });
    try {
      mockBoxes.mockResolvedValue({ ...menu, last_date: '2027-02-02' });
      draft().answer({ days: 25 });
      const view = await show();
      expect(await screen.findByText(/up to a month ahead, until/)).toBeTruthy();
      expect(screen.getByTestId('preset-everyDay')).toBeTruthy();
      expect(screen.getByTestId('preset-noFriday')).toBeTruthy();
      // Only 23 working days until the 2nd of February.
      expect(screen.queryByTestId('preset-workDays')).toBeNull();
      await view.unmount();

      // Longer than a month: exactly enough days, all in a row.
      mockBoxes.mockResolvedValue({ ...menu, last_date: '2027-02-16' });
      draft().answer({ days: 45 });
      await show();
      expect(await screen.findByText(/longer than a month, so you can pick days until/)).toBeTruthy();
      expect(screen.queryByTestId('preset-noFriday')).toBeNull();
      await tap('preset-everyDay');
      expect(draft().dates).toHaveLength(45);
      expect(draft().dates.at(-1)).toBe('2027-02-16');
      await tap('days-done');
      expect(draft().builderStep).toBe('boxes');
    } finally {
      jest.useRealTimers();
    }
  });

  it('celebrates once when the last day is picked, not when it was already complete', async () => {
    draft().choosePlan({ kind: 'plan', planId: 4, name: 'Trial', days: 3 });
    draft().setDates(['2027-01-03', '2027-01-04']);
    const view = await show();
    await screen.findByTestId('day-2027-01-05');
    expect(screen.queryByTestId('celebration', { includeHiddenElements: true })).toBeNull();
    await tap('day-2027-01-05');
    expect(await screen.findByTestId('celebration', { includeHiddenElements: true })).toBeTruthy();
    await view.unmount();

    await show();
    await screen.findByTestId('day-2027-01-05');
    expect(screen.queryByTestId('celebration', { includeHiddenElements: true })).toBeNull();
  });

  it('shows no card fee before checkout', async () => {
    mockQuote.mockResolvedValue({ ...quote, card_fee: 1, card_total: 85 });
    draft().setDates(Array.from({ length: 12 }, (_, i) => `2027-01-${String(i + 3).padStart(2, '0')}`));
    draft().setBuilderStep('review');
    await show();
    expect(await screen.findByTestId('quote-price')).toHaveTextContent(/84/);
    expect(screen.queryByText(/fee/i)).toBeNull();
    expect(screen.queryByText(/85/)).toBeNull();
  });

  it('shows every dish, and lets days choose and swap their box', async () => {
    draft().setDates(Array.from({ length: 12 }, (_, i) => `2027-01-${String(i + 3).padStart(2, '0')}`));
    draft().setBuilderStep('boxes');
    await show();

    const first = within(await screen.findByTestId('box-1-10'));
    for (const dish of ['Chicken', 'Rice', 'Dal']) expect(first.getByText(new RegExp(`${dish}$`))).toBeTruthy();
    expect(screen.getByText('The same week repeats until all 12 days are delivered.')).toBeTruthy();
    // Sunday comes twice in these twelve days.
    expect(screen.getByTestId('day-dates')).toHaveTextContent(/3.*10/);
    // The meal names its box, and names the new one after another choice.
    expect(within(screen.getByTestId('chosen-box')).getByText('Chicken Box')).toBeTruthy();
    expect(first.getByText(/Your choice/)).toBeTruthy();
    await tap('box-1-11');
    expect(within(screen.getByTestId('chosen-box')).getByText('Beef Box')).toBeTruthy();
    expect(first.queryByText(/Your choice/)).toBeNull();
    await tap('box-1-10');
    // Only seven days to choose, however long it runs.
    expect(screen.getByTestId('box-day-7')).toBeTruthy();
    expect(screen.queryByTestId('box-day-8')).toBeNull();

    await tap('box-1-11');
    expect(draft().choices).toEqual({ '7:1': 11 });

    // Tuesday has the chicken box by default: trade it with Sunday's beef.
    await tap('box-day-2');
    await tap('swap-meal-1');
    expect(screen.queryByTestId('swap-with-4')).toBeNull();
    await tap('swap-with-7');
    expect(draft().choices).toEqual({ '7:1': 10, '2:1': 11 });
  });

  it('shows only what is cooked that day, and closes the days without a menu', async () => {
    mockBoxes.mockResolvedValue({
      ...menu,
      options: [1, 2, 3, 4, 6, 7].map((day) => ({ day_number: day, slot_id: 1, box_ids: [day === 7 ? 10 : 11], hidden_count: 0 })),
      open_weekdays: [1, 2, 3, 4, 6, 7],
    });
    const view = await show();
    expect(await screen.findByTestId('closed-days')).toHaveTextContent(/Friday/);
    expect(screen.getByTestId('day-2027-01-08').props.accessibilityState.disabled).toBe(true);
    await tap('preset-everyDay');
    expect(draft().dates).not.toContain('2027-01-08');
    await tap('days-done');

    expect(await screen.findByTestId('box-1-10')).toBeTruthy();
    expect(screen.queryByTestId('box-1-11')).toBeNull();
    // No other day cooks this box, so there is nothing to swap with.
    expect(screen.queryByTestId('swap-meal-1')).toBeNull();
    await tap('box-day-1');
    expect(await screen.findByTestId('box-1-11')).toBeTruthy();
    expect(screen.queryByTestId('box-1-10')).toBeNull();
    await view.unmount();
  });

  it('opens a box with its dishes and food tags, and chooses it from there', async () => {
    const tagged = box(11, 'Beef Box', ['Beef', 'Bread']);
    tagged.items[0].allergens = ['beef'];
    tagged.items[0].quantity = 2;
    mockBoxes.mockResolvedValue({ ...menu, boxes: [menu.boxes[0], tagged] });
    draft().setDates(Array.from({ length: 12 }, (_, i) => `2027-01-${String(i + 3).padStart(2, '0')}`));
    draft().setBuilderStep('boxes');
    await show();

    await tap('box-1-11-inside');
    const details = within(await screen.findByTestId('box-details'));
    expect(details.getByText('Bread')).toBeTruthy();
    expect(details.getByText('🥩 Beef')).toBeTruthy();
    expect(details.getByText(/×\s*2/)).toBeTruthy();
    expect(screen.getByText(/ · Lunch$/)).toBeTruthy();
    // Looking is not choosing.
    expect(draft().choices).toEqual({});
    await tap('choose-from-details');
    expect(Object.values(draft().choices)).toEqual([11]);
  });

  it('opens each box of the schedule before paying', async () => {
    draft().setDates(Array.from({ length: 12 }, (_, i) => `2027-01-${String(i + 3).padStart(2, '0')}`));
    draft().setBuilderStep('review');
    await show();
    await tap('inside-2027-01-03-1');
    expect(within(await screen.findByTestId('box-details')).getAllByText(/Rice|Bread/).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('choose-from-details')).toBeNull();
  });

  it("reviews the schedule with the server's price, then goes to checkout", async () => {
    draft().setDates(Array.from({ length: 12 }, (_, i) => `2027-01-${String(i + 3).padStart(2, '0')}`));
    draft().setChoices({ '7:1': 11 });
    draft().setBuilderStep('review');
    await show();

    expect(await screen.findByTestId('quote-price')).toHaveTextContent(/84/);
    expect(mockQuote.mock.calls[0][0]).toMatchObject({
      custom: { type: 'classic', slot_ids: [1], days: 12 },
      avoid_allergens: ['fish'],
    });
    expect(mockQuote.mock.calls[0][0].selections).toHaveLength(7);
    expect(mockQuote.mock.calls[0][0].selections.at(-1)).toEqual({ weekday: 7, slot_id: 1, package_id: 11 });

    await tap('schedule-show-all');
    expect(within(screen.getByTestId('schedule-2027-01-10')).getByText('Same as every Sunday')).toBeTruthy();
    await tap('to-checkout');
    expect(mockPush).toHaveBeenCalledWith('/checkout');
  });

  it('leads back to the days when one has closed', async () => {
    mockQuote.mockRejectedValue({ status: 422, code: 'validation', reason: 'date_closed', message: 'Ordering has closed.' });
    draft().setDates(Array.from({ length: 12 }, (_, i) => `2027-01-${String(i + 3).padStart(2, '0')}`));
    draft().setBuilderStep('review');
    await show();
    expect(await screen.findByText('Ordering has closed.')).toBeTruthy();
    expect(screen.getByTestId('to-checkout').props.accessibilityState.disabled).toBe(true);
    await tap('fix-refusal');
    expect(draft().builderStep).toBe('days');
  });

  it('still sells a plan with an older dish menu, without a box step', async () => {
    mockBoxes.mockResolvedValue({ ...menu, boxes: [], options: [] });
    draft().choosePlan({ kind: 'plan', planId: 4, name: 'Trial', days: 3 });
    await show();
    await tap('preset-everyDay');
    expect(screen.queryByTestId('builder-tab-boxes')).toBeNull();
    await tap('days-done');
    expect(await screen.findByTestId('quote-price')).toBeTruthy();
    expect(mockQuote.mock.calls[0][0]).toMatchObject({ plan_id: 4, selections: [] });
  });

  it('asks about allergies first when a plan was opened directly', async () => {
    draft().clear();
    draft().choosePlan({ kind: 'plan', planId: 4, name: 'Trial', days: 3 });
    await show();
    expect(screen.getByText('Do you have any food allergies or foods you avoid?')).toBeTruthy();
    expect(mockBoxes).not.toHaveBeenCalled();
    await tap('allergy-no');
    expect(await screen.findByText('Pick your 3 delivery days')).toBeTruthy();
  });

  it('explains when no box fits the allergies', async () => {
    mockBoxes.mockResolvedValue({
      ...menu,
      boxes: [],
      options: [{ day_number: null, slot_id: 1, box_ids: [], hidden_count: 2 }],
    });
    await show();
    expect(
      await screen.findByText('We do not have a meal box without the foods you avoid for: Lunch.'),
    ).toBeTruthy();
  });
});

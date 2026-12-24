import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { PlanJourney } from '@/components/subscribe/PlanJourney';
import { getBuilderMatches } from '@/lib/api/endpoints/builder';
import { getPlans } from '@/lib/api/endpoints/plans';
import type { BuilderMatches, BuilderOptions, MatchedPlan } from '@/lib/api/types/builder';
import { useCartStore } from '@/lib/store';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

jest.mock('@/lib/api/endpoints/builder', () => ({
  ...jest.requireActual('@/lib/api/endpoints/builder'),
  getBuilderMatches: jest.fn(),
}));
const mockMatches = getBuilderMatches as jest.MockedFunction<typeof getBuilderMatches>;

jest.mock('@/lib/api/endpoints/plans', () => ({
  ...jest.requireActual('@/lib/api/endpoints/plans'),
  getPlans: jest.fn(),
}));
const mockPlans = getPlans as jest.MockedFunction<typeof getPlans>;

let mockProfile: unknown;
jest.mock('@/lib/query/hooks', () => ({
  ...jest.requireActual('@/lib/query/hooks'),
  useProfile: () => ({ data: mockProfile }),
  useFeaturedPlanId: () => ({ data: null }),
}));

const options = {
  allergens: ['fish', 'eggs'],
  meals: [
    { id: 1, name: 'Lunch', start_time: '12:00', end_time: '14:00' },
    { id: 2, name: 'Dinner', start_time: '19:00', end_time: '21:00' },
  ],
  types: [
    { slug: 'classic', name: 'Classic', description: null, min_items: 3, max_items: 4, price_per_day: { '1': 7, '2': 13 }, available: true },
    { slug: 'premium', name: 'Premium', description: null, min_items: 4, max_items: 6, price_per_day: { '1': null, '2': null }, available: false },
  ],
  days: { presets: [5, 7, 12], min: 3, max: 60 },
} as unknown as BuilderOptions;

const plan = (id: number, name: string, is_match: boolean) =>
  ({
    id,
    name,
    slug: name,
    description: null,
    short_description: null,
    image_url: null,
    duration_days: 12,
    price: 150,
    currency: 'SAR',
    matches: { type: is_match, meals: true, days: true },
    is_match,
  }) as unknown as MatchedPlan;

const matches: BuilderMatches = {
  plans: [plan(4, 'Lunch Trial', true), plan(5, 'Office Week', false)],
  custom: { available: true, price: 156, price_per_day: 13, meals: [{ slot_id: 1, boxes: 3 }, { slot_id: 2, boxes: 2 }] },
};

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}>
      <PlanJourney options={options} />
    </QueryClientProvider>,
  );
const tap = async (id: string) => fireEvent.press(await screen.findByTestId(id));

describe('PlanJourney', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockProfile = undefined;
    useCartStore.getState().clear();
    mockMatches.mockResolvedValue(matches);
    mockPlans.mockResolvedValue(matches.plans);
  });

  it('asks about allergies first, with the ready-made plans below', async () => {
    await show();
    expect(screen.getByText('Do you have any food allergies or foods you avoid?')).toBeTruthy();
    expect(await screen.findByText('Lunch Trial')).toBeTruthy();
    expect(mockMatches).toHaveBeenCalledWith({ avoid_allergens: [] });
  });

  it('invites to make an own plan, also below the ready-made ones', async () => {
    const onMakeOwn = jest.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(
      <QueryClientProvider client={client}>
        <PlanJourney options={options} onMakeOwn={onMakeOwn} />
      </QueryClientProvider>,
    );
    expect(screen.getByText('Make your own subscription plan')).toBeTruthy();
    await tap('make-own');
    expect(onMakeOwn).toHaveBeenCalledTimes(1);
  });

  it('goes from allergies to plans and an own subscription, without an account', async () => {
    await show();

    await tap('allergy-yes');
    await tap('allergen-fish');
    await tap('allergies-continue');

    expect(await screen.findByText('Lunch Trial')).toBeTruthy();
    expect(mockMatches).toHaveBeenLastCalledWith({ avoid_allergens: ['fish'] });

    await fireEvent.press(await screen.findByLabelText('Lunch'));
    await fireEvent.press(screen.getByLabelText('Dinner'));
    await tap('meals-continue');

    await tap('days-12');

    // Two meals a day; a type without a price cannot be picked.
    expect(await screen.findByText(/13/)).toBeTruthy();
    expect(screen.getByText('Coming soon')).toBeTruthy();
    expect(screen.getByTestId('type-premium').props.accessibilityState.disabled).toBe(true);
    await tap('type-classic');

    expect(await screen.findByText('Lunch Trial')).toBeTruthy();
    expect(mockMatches).toHaveBeenCalledWith({
      type: 'classic',
      slot_ids: [1, 2],
      days: 12,
      avoid_allergens: ['fish'],
    });
    expect(screen.getByText('Ready-made plans that match')).toBeTruthy();
    expect(screen.getByText('Other plans you can eat')).toBeTruthy();
    expect(screen.getByText(/156/)).toBeTruthy();

    await tap('build-own');
    expect(useCartStore.getState().source).toEqual({ kind: 'custom' });
    expect(mockPush).toHaveBeenCalledWith('/subscribe');
  });

  it('lists every active plan, and marks the ones that do not suit the customer', async () => {
    mockPlans.mockResolvedValue([
      ...matches.plans,
      { ...plan(6, 'Fish Month', false), slots: options.meals },
      { ...plan(7, 'Empty Plan', false), slots: [] },
    ]);
    useCartStore.setState({
      answers: { allergies: ['fish'], slotIds: [], days: null, type: null },
      step: 'meals',
    });
    await show();
    const conflict = within(await screen.findByTestId('plans-conflict'));
    expect(conflict.getByText('Fish Month')).toBeTruthy();
    expect(conflict.queryByText('Lunch Trial')).toBeNull();
    expect(within(screen.getByTestId('plans-soon')).getByText('Empty Plan')).toBeTruthy();
    // A marked plan is looked into first, not bought in one tap.
    await tap('plan-card-6-cta');
    expect(useCartStore.getState().source).toBeNull();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/plan/[id]', params: { id: '6' } });
  });

  it('starts on a plan of the admin', async () => {
    useCartStore.setState({
      answers: { allergies: [], slotIds: [1], days: 12, type: 'classic' },
      step: 'results',
    });
    await show();
    await tap('plan-card-4-cta');
    expect(useCartStore.getState().source).toEqual({ kind: 'plan', planId: 4, name: 'Lunch Trial', days: 12 });
    expect(mockPush).toHaveBeenCalledWith('/subscribe');
  });

  it('changes one answer from the results and comes straight back', async () => {
    useCartStore.setState({
      answers: { allergies: [], slotIds: [1], days: 12, type: 'classic' },
      step: 'results',
    });
    await show();
    await tap('edit-days');
    await tap('days-custom');
    const input = await screen.findByTestId('days-input');
    await fireEvent.changeText(input, '2');
    expect(screen.getByText('Choose between 3 and 60 days.')).toBeTruthy();
    await fireEvent.changeText(input, '9');
    await tap('days-continue');

    expect(await screen.findByTestId('journey-results')).toBeTruthy();
    await waitFor(() =>
      expect(mockMatches).toHaveBeenLastCalledWith(expect.objectContaining({ days: 9 })),
    );
  });

  it('says why an own subscription is not possible', async () => {
    mockMatches.mockResolvedValue({
      plans: [],
      custom: { available: false, price: 7, price_per_day: 7, meals: [{ slot_id: 1, boxes: 0 }] },
    });
    useCartStore.setState({
      answers: { allergies: ['fish'], slotIds: [1], days: 5, type: 'classic' },
      step: 'results',
    });
    await show();
    expect(
      await screen.findByText('We do not have a meal box without the foods you avoid for: Lunch.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('build-own')).toBeNull();
  });

  it('uses the name and the saved allergies of someone signed in', async () => {
    mockProfile = { name: 'Sara Ali', dietary_preferences: { avoid_allergens: ['eggs'] } };
    await show();
    expect(screen.getByText('Hi Sara, any food allergies or foods you avoid?')).toBeTruthy();
    // Saved ones are on already and stay on.
    const eggs = screen.getByTestId('allergen-eggs');
    expect(eggs.props.accessibilityState).toMatchObject({ checked: true, disabled: true });
    await tap('allergies-continue');
    expect(useCartStore.getState().answers.allergies).toEqual(['eggs']);
  });
});

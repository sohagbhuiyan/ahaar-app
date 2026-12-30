import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import RenewPlanScreen from '@/app/subscriptions/[id]/renew';
import { NextCycleCard, RenewPromptCard } from '@/components/shared';
import { getRenewal, renewSubscription, withdrawRenewal } from '@/lib/api/endpoints/subscriptions';
import { normalizeSubscription } from '@/lib/api/normalize';
import type { ApiError } from '@/lib/api/types/common';
import type { RenewalContext, Subscription } from '@/lib/api/types/subscription';
import { parsePushData, pushDataForNotification, routeForPush } from '@/lib/notifications/routing';
import { openCheckout, openWhatsApp } from '@/lib/payments';
import { blockedKey, renewalRefusal, showsRenewPrompt } from '@/lib/renewal';
import { useAuthStore } from '@/lib/store';
import { todayISO } from '@/lib/utils';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '10' }),
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@/lib/api/endpoints/subscriptions', () => ({
  ...jest.requireActual('@/lib/api/endpoints/subscriptions'),
  getRenewal: jest.fn(),
  renewSubscription: jest.fn(),
  withdrawRenewal: jest.fn(),
}));

jest.mock('@/lib/payments', () => ({
  ...jest.requireActual('@/lib/payments'),
  openCheckout: jest.fn(async () => null),
  openWhatsApp: jest.fn(async () => true),
}));

let mockManualEnabled = false;
jest.mock('@/lib/query/hooks', () => ({
  ...jest.requireActual('@/lib/query/hooks'),
  useAddresses: () => ({
    data: [
      { id: 5, line1: 'Home', is_default: true, formatted: 'Home, Riyadh' },
      { id: 6, line1: 'Office', is_default: false, formatted: 'Office, Riyadh' },
    ],
  }),
  useProfile: () => ({ data: { account_standing: null }, refetch: jest.fn() }),
  usePaymentMethods: () => ({
    data: {
      moyasar: { enabled: true, gateway: 'moyasar', label: 'Card', mode: 'test', subscription_fee: '1.00' },
      card: { enabled: true },
      cash: { enabled: false },
      manual: { enabled: mockManualEnabled, subscriptions: true, label: 'bKash / Nagad' },
    },
  }),
}));

jest.mock('@/components/shared/AddressFormSheet', () => ({ AddressFormSheet: () => null }));

const mockGetRenewal = getRenewal as jest.MockedFunction<typeof getRenewal>;
const mockRenew = renewSubscription as jest.MockedFunction<typeof renewSubscription>;
const mockWithdraw = withdrawRenewal as jest.MockedFunction<typeof withdrawRenewal>;

const ctx = (over: Partial<RenewalContext> = {}): RenewalContext => ({
  subscription_id: 10,
  can_renew: true,
  blocked_reason: null,
  restart: false,
  current_plan_id: 1,
  current_plan_available: true,
  selected_plan_id: 1,
  price: 49.95,
  plans: [
    { id: 1, name: '7-day lunch', duration_days: 7, price: 49.95, is_current: true },
    { id: 2, name: '15-day lunch', duration_days: 15, price: 94.95, is_current: false },
  ],
  address_id: 5,
  meals: [],
  proposed_start: '2026-12-05',
  proposed_end: '2026-12-11',
  deadline_at: '2026-12-05T09:00:00+03:00',
  opens_on: '2026-12-01',
  renewal: null,
  ...over,
});

const sub = (over: Record<string, unknown> = {}): Subscription =>
  normalizeSubscription({
    id: 11,
    status: 'pending',
    start_date: '2026-12-05',
    end_date: '2026-12-11',
    price_paid: '49.95',
    plan: { id: 1, name: '7-day lunch', duration_days: 7, price: '49.95' },
    renewed_from_id: 10,
    ...over,
  });

const apiError = (status: number, body: Record<string, unknown>): ApiError => ({
  status,
  code: status === 409 ? 'unknown' : 'validation',
  message: String(body.message ?? 'Refused'),
  details: body,
} as ApiError);

describe('renewal helpers', () => {
  const summary = { opens_on: '2026-12-01', proposed_start: '2026-12-05', deadline_at: null, can_renew: true, blocked_reason: null };

  it('offers renewing from opens_on, never beside a next cycle, always for an ended plan', () => {
    expect(showsRenewPrompt({ status: 'active', renewal: summary, next_cycle: null }, '2026-11-30')).toBe(false);
    expect(showsRenewPrompt({ status: 'active', renewal: summary, next_cycle: null }, '2026-12-01')).toBe(true);
    expect(showsRenewPrompt({ status: 'active', renewal: summary, next_cycle: { id: 11 } as never }, '2026-12-02')).toBe(false);
    expect(showsRenewPrompt({ status: 'cancelled', renewal: { ...summary, opens_on: null }, next_cycle: null }, '2026-12-02')).toBe(true);
    expect(showsRenewPrompt({ status: 'completed', renewal: { ...summary, can_renew: false }, next_cycle: null }, '2026-12-02')).toBe(false);
  });

  it('reads the double-renewal lock and hands back the open renewal', () => {
    const r = renewalRefusal(apiError(409, { code: 'renewal_exists', message: 'Already renewed', renewal: { id: 11, status: 'scheduled' } }));
    expect(r.code).toBe('renewal_exists');
    expect(r.renewal?.id).toBe(11);
    expect(renewalRefusal(new Error('boom')).code).toBeNull();
    expect(blockedKey('never_started')).toBe('never_started');
    expect(blockedKey('renewal_exists')).toBe('other');
  });

  it('maps the next cycle and the renewal summary', () => {
    const s = normalizeSubscription({
      id: 10, status: 'active',
      next_cycle: { id: 11, status: 'scheduled', start_date: '2026-12-05', end_date: '2026-12-11', price_paid: '49.95', plan: { id: 1, name: 'x', duration_days: 7 } },
      renewal: { can_renew: false, blocked_reason: 'renewal_exists', opens_on: '2026-12-01' },
    });
    expect(s.next_cycle?.price_paid).toBe(49.95);
    expect(s.renewal?.blocked_reason).toBe('renewal_exists');
    expect(normalizeSubscription({ id: 1, status: 'active' }).next_cycle).toBeNull();
  });
});

describe('plan push routing', () => {
  it('opens the renew screen for reminders and the plan for the rest', () => {
    const reminder = parsePushData({ type: 'subscription.renewal', subscription_id: '10', kind: 'renewal_reminder_1' });
    expect(reminder && routeForPush(reminder)).toEqual({ pathname: '/subscriptions/[id]/renew', params: { id: '10' } });

    const renewed = parsePushData({ type: 'subscription.renewed', subscription_id: 11 });
    expect(renewed && routeForPush(renewed)).toEqual({ pathname: '/subscriptions/[id]', params: { id: '11' } });

    const cancelled = parsePushData({ type: 'subscription.cancelled', subscription_id: '12', kind: 'renewal_cancelled_refund_due' });
    expect(cancelled && routeForPush(cancelled)).toEqual({ pathname: '/subscriptions/[id]', params: { id: '12' } });

    expect(parsePushData({ type: 'subscription.renewal' })).toBeNull();
  });

  it('an inbox row opens the same screen as its push', () => {
    const data = pushDataForNotification({
      id: 'n', type: 'subscription.renewal', title: 't', body: 'b', order_id: null, delivery_id: null,
      run_id: null, subscription_id: 10, status: null, read_at: null, created_at: null,
    });
    expect(data && routeForPush(data)).toEqual({ pathname: '/subscriptions/[id]/renew', params: { id: '10' } });
  });
});

describe('plan cards', () => {
  let client: QueryClient;
  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useAuthStore.setState({ token: 'test-token' });
  });
  afterEach(() => client.clear());
  const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);

  it('prompts to renew and opens the renew screen', async () => {
    const today = todayISO();
    await wrap(
      <RenewPromptCard
        subscription={normalizeSubscription({
          id: 10, status: 'active', end_date: '2026-12-04',
          renewal: { opens_on: today, proposed_start: '2026-12-05', can_renew: true },
        })}
      />,
    );
    await fireEvent.press(screen.getByTestId('renew-cta'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/subscriptions/[id]/renew', params: { id: '10' } });
  });

  it('lets an unpaid renewal be withdrawn, and a queued one only explains itself', async () => {
    mockWithdraw.mockResolvedValue(sub({ status: 'cancelled' }));
    const unpaid = normalizeSubscription({ id: 10, status: 'active', next_cycle: { id: 11, status: 'pending', start_date: '2026-12-05', end_date: '2026-12-11' } }).next_cycle!;
    const { rerender } = await wrap(<NextCycleCard cycle={unpaid} />);
    await fireEvent.press(screen.getByTestId('withdraw-renewal'));
    await waitFor(() => expect(mockWithdraw).toHaveBeenCalledWith(11));

    await rerender(
      <QueryClientProvider client={client}>
        <NextCycleCard cycle={{ ...unpaid, status: 'scheduled' }} />
      </QueryClientProvider>,
    );
    expect(screen.queryByTestId('withdraw-renewal')).toBeNull();
  });
});

describe('renew screen', () => {
  let client: QueryClient;
  beforeEach(() => {
    jest.clearAllMocks();
    mockManualEnabled = false;
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useAuthStore.setState({ token: 'test-token' });
  });
  afterEach(() => client.clear());
  const show = () =>
    render(
      <QueryClientProvider client={client}>
        <RenewPlanScreen />
      </QueryClientProvider>,
    );

  it('renews pre-filled by card, hands over to checkout, and stays on the renew screen if backed out', async () => {
    mockGetRenewal.mockResolvedValue(ctx());
    mockRenew.mockResolvedValue({ kind: 'checkout', checkoutUrl: 'https://pay.test/3' });
    await show();

    expect(await screen.findByTestId('renew-start')).toBeTruthy();
    expect(screen.getByTestId('renew-deadline')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('renew-submit'));
    await waitFor(() => expect(mockRenew).toHaveBeenCalled());
    const [id, payload, key] = mockRenew.mock.calls[0];
    expect(id).toBe('10');
    expect(payload).toEqual({ plan_id: 1, address_id: 5, gateway: 'moyasar' });
    expect(key).toMatch(/^renew-10-/);
    await waitFor(() => expect(openCheckout).toHaveBeenCalledWith('https://pay.test/3', { save: false }));
    // Backed out at the gateway: nothing was bought, so the customer stays to try again.
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('adds the card fee for card only', async () => {
    mockManualEnabled = true;
    mockGetRenewal.mockResolvedValue(ctx({ price: 50 }));
    await show();
    expect(await screen.findByTestId('renew-fee')).toHaveTextContent(/Card processing fee.*1/);
    expect(screen.getByTestId('renew-total')).toHaveTextContent(/51/);
    expect(screen.getByTestId('renew-submit')).toHaveTextContent(/51/);
    await fireEvent.press(screen.getByTestId('pay-method-manual'));
    expect(screen.queryByTestId('renew-fee')).toBeNull();
    expect(screen.getByTestId('renew-submit')).toHaveTextContent(/50/);
  });

  it('re-prices for another plan length', async () => {
    mockGetRenewal.mockResolvedValue(ctx());
    await show();
    await fireEvent.press(await screen.findByTestId('renew-plan-2'));
    await waitFor(() => expect(mockGetRenewal).toHaveBeenCalledWith('10', 2, undefined, undefined));
  });

  it('pays by bKash / Nagad over WhatsApp', async () => {
    mockManualEnabled = true;
    mockGetRenewal.mockResolvedValue(ctx());
    mockRenew.mockResolvedValue(
      { kind: 'subscription', subscription: sub({ payment: { id: 3, amount: '49.95', currency: 'SAR', status: 'pending', gateway: 'manual', checkout_url: null, manual: { whatsapp_url: 'https://wa.me/1', reference: 'R', amount: '49.95', currency: 'SAR', label: 'bKash' } } }) },
    );
    await show();
    await fireEvent.press(await screen.findByText(/bKash \/ Nagad/));
    await fireEvent.press(screen.getByTestId('renew-submit'));
    await waitFor(() => expect(mockRenew.mock.calls[0][1]).toEqual({ plan_id: 1, address_id: 5, gateway: 'manual' }));
    await waitFor(() => expect(openWhatsApp).toHaveBeenCalledWith('https://wa.me/1'));
  });

  it('shows the renewal that already exists instead of an error', async () => {
    mockGetRenewal.mockResolvedValue(ctx());
    mockRenew.mockRejectedValue(apiError(409, { code: 'renewal_exists', message: 'Already renewed', renewal: { id: 11, status: 'scheduled', start_date: '2026-12-05', end_date: '2026-12-11' } }));
    await show();
    await fireEvent.press(await screen.findByTestId('renew-submit'));
    expect(await screen.findByTestId('next-cycle-card')).toBeTruthy();
  });

  it('restarts an ended plan on a later day the customer picks', async () => {
    mockGetRenewal.mockResolvedValue(ctx({ restart: true, opens_on: null, proposed_start: todayISO(1), deadline_at: null }));
    mockRenew.mockResolvedValue({ kind: 'subscription', subscription: sub({ id: 12, status: 'active', payment: { id: 4, amount: '49.95', currency: 'SAR', status: 'succeeded', gateway: 'test', checkout_url: null } }) });
    await show();
    await screen.findByTestId('renew-submit');
    const later = screen.getAllByRole('button').filter((b) => b.props.accessibilityLabel && /\d/.test(b.props.accessibilityLabel));
    await fireEvent.press(later[3]);
    await fireEvent.press(screen.getByTestId('renew-submit'));
    await waitFor(() => expect(mockRenew).toHaveBeenCalled());
    expect(mockRenew.mock.calls[0][1].start_date).toBe(todayISO(4));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/subscriptions/[id]', params: { id: '12' } }));
  });

  it('says why a plan cannot be renewed', async () => {
    mockGetRenewal.mockResolvedValue(ctx({ can_renew: false, blocked_reason: 'never_started' }));
    await show();
    expect(await screen.findByText('This plan never started. Choose a plan to buy instead.')).toBeTruthy();
  });

  it('shows the server breakdown for its address and blocks one it cannot price', async () => {
    const bill = (card_fee: number, total: number) => ({
      subtotal: 49.95, delivery_fee: 5, card_fee, vat_rate: 15, vat_included: true, vat_amount: 7.17, vat_added: 0, total,
    });
    mockGetRenewal.mockResolvedValue(ctx({ pricing: { standard: bill(0, 54.95), card: bill(1, 55.95) } }));
    await show();
    expect(await screen.findByTestId('renew-delivery')).toHaveTextContent(/5/);
    expect(screen.getByTestId('renew-total')).toHaveTextContent(/55\.95/);
  });

  it('prices the chosen address again and blocks one we do not deliver to', async () => {
    const bill = {
      subtotal: 49.95, delivery_fee: 5, card_fee: 1, vat_rate: 15, vat_included: true, vat_amount: 7.3, vat_added: 0, total: 55.95,
    };
    mockGetRenewal.mockImplementation(async (_id, _plan, addressId) =>
      ctx({ pricing: addressId === 6 ? null : { standard: bill, card: bill } }),
    );
    await show();
    expect(await screen.findByTestId('renew-total')).toHaveTextContent(/55\.95/);
    expect(screen.queryByTestId('renew-unavailable')).toBeNull();

    await fireEvent.press(screen.getByText('Office'));
    expect(await screen.findByTestId('renew-unavailable')).toBeTruthy();
    expect(mockGetRenewal).toHaveBeenLastCalledWith('10', undefined, 6, []);
    expect(screen.queryByTestId('renew-delivery')).toBeNull();
    expect(screen.getByTestId('renew-submit').props.accessibilityState.disabled).toBe(true);
  });
});

describe('renewing with two addresses', () => {
  const meal = (id: number, name: string, address_id: number | null) => ({ id, name, start_time: '12:00', end_time: '14:00', address_id });

  it('keeps lunch at the office when the main address stays, and can send dinner there instead', async () => {
    jest.clearAllMocks();
    useAuthStore.setState({ token: 't' } as never);
    mockGetRenewal.mockResolvedValue(ctx({ meals: [meal(1, 'Lunch', 6), meal(2, 'Dinner', null)] }));
    mockRenew.mockResolvedValue({ kind: 'checkout', checkoutUrl: 'https://pay.test/1' });
    await render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}>
        <RenewPlanScreen />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('meal-address-1')).toHaveTextContent(/Office/);
    expect(screen.getByTestId('meal-address-2')).toHaveTextContent(/Same/i);

    await fireEvent.press(screen.getByTestId('meal-address-1'));
    await fireEvent.press(await screen.findByTestId('same-address'));
    await fireEvent.press(screen.getByTestId('meal-address-2'));
    await fireEvent.press((await screen.findAllByText(/Office/)).at(-1)!);
    await waitFor(() => expect(screen.getByTestId('meal-address-2')).toHaveTextContent(/Office/));

    const rows = [{ slot_id: 1, address_id: 5 }, { slot_id: 2, address_id: 6 }];
    await waitFor(() => expect(mockGetRenewal).toHaveBeenLastCalledWith('10', undefined, 5, rows));
    await fireEvent.press(screen.getByTestId('renew-submit'));
    await waitFor(() => expect(mockRenew).toHaveBeenCalled());
    expect(mockRenew.mock.calls[0][1]).toMatchObject({ address_id: 5, addresses: rows });
  });
});

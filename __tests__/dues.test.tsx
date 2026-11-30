import { fireEvent, render, screen } from '@testing-library/react-native';

import { CashOnDeliveryCheckbox } from '@/components/shared/CashOnDeliveryCheckbox';
import { AccountNoticeCard, DuesRefusalCard } from '@/components/shared/DuesNotice';
import { TrackingPanel } from '@/components/shared/TrackingPanel';
import { normalizeUser } from '@/lib/api/endpoints/auth';
import { normalizeCart } from '@/lib/api/endpoints/cart';
import { normalizeTracking } from '@/lib/api/endpoints/tracking';
import type { ApiError } from '@/lib/api/types/common';
import { accountNotice, doorHandoff, duesRefusal, normalizeAccountStanding } from '@/lib/dues';
import { trackingStatusLabel } from '@/lib/tracking/status';

const due = (over: Record<string, unknown> = {}) => ({
  id: 1, order_id: 77, amount: '45.50', currency: 'SAR', status: 'pending_review', reason_code: 'customer_unreachable', failed_at: null, ...over,
});

const apiError = (over: Partial<ApiError>): ApiError => ({ message: 'Refused', status: 422, code: 'validation', ...over });

describe('account standing', () => {
  it('normalizes /me account_standing, money as numbers', () => {
    const user = normalizeUser({
      id: 1, name: 'Sara', email: 's@x', status: 'active',
      account_standing: { hold: true, cash_blocked: true, outstanding: '120.00', currency: 'SAR', dues: [due({ status: 'confirmed' })] },
    });
    expect(user.account_standing).toMatchObject({ hold: true, outstanding: 120 });
    expect(user.account_standing?.dues[0]).toMatchObject({ amount: 45.5, status: 'confirmed' });
  });

  it('leaves the field out for an older API', () => {
    expect(normalizeUser({ id: 1, name: 'Sara', email: 's@x', status: 'active' }).account_standing).toBeUndefined();
  });

  it('picks no notice, the hold, or the cash pause', () => {
    expect(accountNotice(normalizeAccountStanding({ hold: false, cash_blocked: false, outstanding: '0', dues: [] }))).toBeNull();
    expect(accountNotice(null)).toBeNull();
    expect(
      accountNotice(normalizeAccountStanding({
        hold: true, cash_blocked: true, outstanding: '80.00', currency: 'SAR',
        dues: [due({ order_id: 10 }), due({ order_id: 11, status: 'confirmed' })],
      })),
    ).toEqual({ kind: 'hold', orderId: 11, amount: 80, currency: 'SAR' });
    expect(
      accountNotice(normalizeAccountStanding({ hold: false, cash_blocked: true, outstanding: '0', dues: [due({ order_id: 42 })] })),
    ).toEqual({ kind: 'cash_paused', orderId: 42 });
  });

  it('reads cash_restricted off the cart', () => {
    expect(normalizeCart({ cash_restricted: true }).cash_restricted).toBe(true);
    expect(normalizeCart({}).cash_restricted).toBe(false);
  });
});

describe('duesRefusal (error mapping)', () => {
  it('maps a 403 dues_outstanding', () => {
    const error = apiError({
      status: 403, code: 'forbidden', message: 'Pay first',
      details: { code: 'dues_outstanding', outstanding: '99.00', currency: 'SAR', dues: [due({ status: 'confirmed', order_id: 5 })] },
    });
    expect(duesRefusal(error)).toEqual({ kind: 'dues_outstanding', message: 'Pay first', outstanding: 99, currency: 'SAR', orderId: 5 });
  });

  it('maps a 422 cash_restricted', () => {
    expect(duesRefusal(apiError({ reason: 'cash_restricted', message: 'Pay online' }))).toMatchObject({ kind: 'cash_restricted', message: 'Pay online' });
  });

  it('ignores anything else', () => {
    expect(duesRefusal(apiError({ reason: 'cash_limit' }))).toBeNull();
    expect(duesRefusal(apiError({ status: 403, code: 'forbidden', details: { code: 'profile_incomplete' } }))).toBeNull();
    expect(duesRefusal(new Error('boom'))).toBeNull();
  });
});

describe('notices', () => {
  it('hold: order, amount and a contact-support link', async () => {
    await render(<AccountNoticeCard notice={{ kind: 'hold', orderId: 41, amount: 87.5, currency: 'SAR' }} />);
    expect(screen.getByText(/Order #41 was returned/)).toBeTruthy();
    expect(screen.getByText(/87\.50/)).toBeTruthy();
    expect(screen.getByTestId('dues-contact')).toBeTruthy();
  });

  it('cash paused: says online still works, no support link', async () => {
    await render(<AccountNoticeCard notice={{ kind: 'cash_paused', orderId: 12 }} />);
    expect(screen.getByText('Cash on delivery is paused while we review order #12. You can still pay online.')).toBeTruthy();
    expect(screen.queryByTestId('dues-contact')).toBeNull();
  });

  it('a refused purchase shows the amount owed', async () => {
    await render(<DuesRefusalCard refusal={{ kind: 'dues_outstanding', message: null, outstanding: 99, currency: 'SAR', orderId: 3 }} />);
    expect(screen.getByText(/99/)).toBeTruthy();
    expect(screen.getByTestId('dues-contact')).toBeTruthy();
  });

  it('the cash box is disabled with the reason while restricted', async () => {
    const onChange = jest.fn();
    await render(<CashOnDeliveryCheckbox checked onChange={onChange} total={40} restricted />);
    expect(screen.getByText(/Cash on delivery is paused on your account/)).toBeTruthy();
    const box = screen.getByRole('checkbox');
    expect(box.props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    fireEvent.press(box);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('tracking at the door', () => {
  const base = (over: Record<string, unknown> = {}) =>
    normalizeTracking({
      subject: 'order',
      id: 42,
      status: 'on_the_way',
      is_live: true,
      is_final: false,
      timeline: [
        { status: 'picked_up', at: '2026-11-30T10:20:00+00:00' },
        { status: 'arrived', at: '2026-11-30T10:31:00+00:00' },
      ],
      rider: { name: 'Tariq', phone: '+966500000000', vehicle_type: 'bike' },
      poll_seconds: 10,
      ...over,
    });

  it('derives the handoff', () => {
    expect(doorHandoff(base({ arrived_at: '2026-11-30T10:31:00+00:00', cash_due: 45.5 }))).toEqual({ atDoor: true, cashDue: 45.5 });
    expect(doorHandoff(base({ status: 'delivered', is_final: true, arrived_at: 'x', cash_due: 45.5 }))).toEqual({ atDoor: false, cashDue: null });
    expect(doorHandoff(base({ cash_due: null }))).toEqual({ atDoor: false, cashDue: null });
  });

  it('shows the rider at the door, the cash to have ready and a big call button', async () => {
    await render(
      <TrackingPanel tracking={base({ arrived_at: '2026-11-30T10:31:00+00:00', cash_due: '45.50' })} isLoading={false} isError={false} />,
    );
    expect(screen.getByText('Your rider is at your door')).toBeTruthy();
    expect(screen.getByTestId('tracking-cash-due')).toBeTruthy();
    expect(screen.getByText(/Have .*45\.50.* cash ready/)).toBeTruthy();
    expect(screen.getByTestId('tracking-call-rider')).toBeTruthy();
  });

  it('only the cash reminder before arrival; nothing when paid online', async () => {
    const { rerender } = await render(<TrackingPanel tracking={base({ cash_due: 20 })} isLoading={false} isError={false} />);
    expect(screen.queryByTestId('tracking-at-door')).toBeNull();
    expect(screen.getByTestId('tracking-cash-due')).toBeTruthy();
    await rerender(<TrackingPanel tracking={base({ cash_due: null })} isLoading={false} isError={false} />);
    expect(screen.queryByTestId('door-handoff')).toBeNull();
  });

  it('labels the arrived timeline step', async () => {
    expect(trackingStatusLabel('arrived')).toBe('Rider arrived');
    await render(<TrackingPanel tracking={base()} isLoading={false} isError={false} />);
    expect(screen.getByText('Rider arrived')).toBeTruthy();
  });
});

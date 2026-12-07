import type { Payment } from '@/lib/api/types/order';
import { parsePushData, routeForPush } from '@/lib/notifications/routing';
import { isAwaitingManual, isPayable, paymentStatusLabel } from '@/lib/payments';

const manualInfo = {
  label: 'bKash / Nagad',
  reference: '261203-001',
  amount: '45.00',
  currency: 'SAR',
  whatsapp_number: '+966571437119',
  whatsapp_url: 'https://wa.me/966571437119?text=x',
  message: 'x',
  expires_at: null,
};

function payment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: 1,
    amount: 45,
    currency: 'SAR',
    status: 'pending',
    gateway: 'manual',
    checkout_url: null,
    paid_at: null,
    created_at: '',
    manual: manualInfo,
    can_retry: false,
    ...overrides,
  };
}

describe('bKash / Nagad payments', () => {
  it('is awaiting while pending with instructions, and has no checkout page', () => {
    expect(isAwaitingManual(payment())).toBe(true);
    expect(isPayable(payment())).toBe(false);
    expect(paymentStatusLabel(payment())).not.toBe('');
  });

  it('stops awaiting once paid or without instructions', () => {
    expect(isAwaitingManual(payment({ status: 'succeeded', manual: null }))).toBe(false);
    expect(isAwaitingManual(payment({ manual: null }))).toBe(false);
    expect(isAwaitingManual(payment({ gateway: 'cash' }))).toBe(false);
  });
});

describe('payment.expired push', () => {
  it('opens the order for an expired menu order', () => {
    const data = parsePushData({ type: 'payment.expired', order_id: '12', payment_id: '3' });
    expect(data).toEqual({ type: 'order.status', order_id: '12', status: 'cancelled' });
    expect(routeForPush(data!)).toEqual({ pathname: '/orders/[id]', params: { id: '12' } });
  });

  it('opens the subscription for an expired plan', () => {
    const data = parsePushData({ type: 'payment.expired', subscription_id: '7', payment_id: '3' });
    expect(routeForPush(data!)).toEqual({ pathname: '/subscriptions/[id]', params: { id: '7' } });
  });
});

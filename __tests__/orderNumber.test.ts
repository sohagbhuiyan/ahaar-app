import { orderRef } from '@/lib/orderNumber';
import { normalizeOrder, normalizeSubscription } from '@/lib/api/normalize';
import { normalizeTracking } from '@/lib/api/endpoints/tracking';

describe('order numbers', () => {
  it('shows YYMMDD-NNN and falls back to the id', () => {
    expect(orderRef({ id: 12, order_number: '261201-001' })).toBe('261201-001');
    expect(orderRef({ id: 12, order_number: null })).toBe('12');
    expect(orderRef(undefined)).toBe('');
  });

  it('keeps the number through the order, subscription and tracking normalizers', () => {
    expect(normalizeOrder({ id: 1, order_number: '261201-004', type: 'instant' }).order_number).toBe('261201-004');
    expect(normalizeSubscription({ id: 2, order_number: '261201-005' }).order_number).toBe('261201-005');
    expect(normalizeTracking({ id: 3, order_number: '261201-006', subject: 'order' }).order_number).toBe('261201-006');
    expect(normalizeOrder({ id: 1, type: 'instant' }).order_number).toBeNull();
  });
});

describe('dues carry the order number', () => {
  it('names the order by its 261201-001 number when the API sends it', () => {
    const { accountNotice, normalizeDueSummary } = jest.requireActual('@/lib/dues');
    const due = normalizeDueSummary({ id: 1, order_id: 9, order_number: '261201-004', status: 'confirmed', amount: '20' });
    expect(due.order_number).toBe('261201-004');
    expect(accountNotice({ hold: true, cash_blocked: true, outstanding: 20, currency: 'SAR', dues: [due] }))
      .toMatchObject({ kind: 'hold', orderId: 9, orderNumber: '261201-004' });
    expect(normalizeDueSummary({ id: 2, order_id: 3 }).order_number).toBeUndefined();
  });
});

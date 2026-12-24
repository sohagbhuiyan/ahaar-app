import { render } from '@testing-library/react-native';
import React from 'react';

import { CashPlanCard } from '@/components/shared/CashPlanCard';
import { SubscriptionSummaryCard } from '@/components/shared/SubscriptionSummaryCard';
import { normalizeSubscription } from '@/lib/api/normalize';
import '@/lib/i18n';

const raw = (over: Record<string, unknown> = {}) => ({
  id: 19,
  order_number: '261224-001',
  plan_id: 9,
  status: 'pending',
  start_date: '2026-12-25',
  end_date: '2026-12-27',
  original_end_date: '2026-12-27',
  price_paid: '21.00',
  plan: { id: 9, name: 'My plan', duration_days: 3, price: '21.00' },
  payment: { id: 83, gateway: 'cash', status: 'pending', amount: '21.00', currency: 'SAR' },
  awaiting_acceptance: true,
  cash_to_collect: null,
  ...over,
});

describe('cash-on-delivery plan', () => {
  it('says we still have to accept it, and that nothing is to be paid now', async () => {
    const s = await render(<SubscriptionSummaryCard subscription={normalizeSubscription(raw())} />);
    expect(s.getByTestId('cash-plan-waiting')).toBeTruthy();
    expect(s.getByText('Waiting for confirmation')).toBeTruthy();
    expect(s.getByText('To pay in cash')).toBeTruthy();
    expect(s.queryByText('Awaiting payment')).toBeNull();
  });

  it('tells the customer how much cash to have ready once accepted', async () => {
    const plan = normalizeSubscription(raw({ status: 'active', awaiting_acceptance: false, cash_to_collect: 21 }));
    const s = await render(<CashPlanCard plan={plan} />);
    expect(s.getByText(/Have .*21.* in cash ready/)).toBeTruthy();
  });

  it('shows nothing once the cash is handed over, or from an older server', async () => {
    const done = normalizeSubscription(raw({ status: 'active', awaiting_acceptance: undefined, cash_to_collect: undefined }));
    const s = await render(<CashPlanCard plan={done} />);
    expect(s.toJSON()).toBeNull();
  });
});

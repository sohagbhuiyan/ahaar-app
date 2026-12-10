import * as WebBrowser from 'expo-web-browser';

import { openCheckout } from '@/lib/payments';
import { createPayLink, getPayment } from '@/lib/api/endpoints/payments';

jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('@/lib/api/endpoints/payments', () => ({
  createPayLink: jest.fn(),
  getPayment: jest.fn(),
}));

const openSession = WebBrowser.openAuthSessionAsync as jest.Mock;
const fetchPayment = getPayment as jest.Mock;
const CHECKOUT = 'https://www.ahaar.store/en/payments/pay?payment=42';

// Regression: some Android browsers close the card sheet without delivering the
// `ahaarapp://payment-result` redirect. The card was paid and the order placed on the
// server, but the app kept the basket and said nothing. It now asks the server.
describe('openCheckout when the sheet closes without a return', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    (createPayLink as jest.Mock).mockResolvedValue('https://www.ahaar.store/en/payments/pay?payment=42&ticket=t');
  });
  afterEach(() => jest.useRealTimers());

  const run = async () => {
    const pending = openCheckout(CHECKOUT);
    await jest.runAllTimersAsync();
    return pending;
  };

  it('uses the return redirect when it arrives, without asking the server', async () => {
    openSession.mockResolvedValue({ type: 'success', url: 'ahaarapp://payment-result?payment=42' });
    expect(await run()).toBe(42);
    expect(fetchPayment).not.toHaveBeenCalled();
  });

  it('goes to the result when the server shows the card was paid', async () => {
    openSession.mockResolvedValue({ type: 'dismiss' });
    fetchPayment.mockResolvedValue({ id: 42, status: 'succeeded' });
    expect(await run()).toBe(42);
  });

  it('waits for a webhook that lands a moment after the sheet closed', async () => {
    openSession.mockResolvedValue({ type: 'cancel' });
    fetchPayment
      .mockResolvedValueOnce({ id: 42, status: 'pending', last_attempt: null })
      .mockResolvedValueOnce({ id: 42, status: 'succeeded' });
    expect(await run()).toBe(42);
    expect(fetchPayment).toHaveBeenCalledTimes(2);
  });

  it('goes to the result for a declined card, so the customer is told', async () => {
    openSession.mockResolvedValue({ type: 'dismiss' });
    fetchPayment.mockResolvedValue({ id: 42, status: 'pending', last_attempt: 'failed' });
    expect(await run()).toBe(42);
  });

  it('stays put when the customer closed the page without paying', async () => {
    openSession.mockResolvedValue({ type: 'cancel' });
    fetchPayment.mockResolvedValue({ id: 42, status: 'pending', last_attempt: null });
    expect(await run()).toBeNull();
    expect(fetchPayment).toHaveBeenCalledTimes(3);
  });

  it('stays put when the server cannot be reached', async () => {
    openSession.mockResolvedValue({ type: 'dismiss' });
    fetchPayment.mockRejectedValue(new Error('offline'));
    expect(await run()).toBeNull();
  });
});

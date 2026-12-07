import { paymentIdFromCheckout, parsePaymentReturn } from '../src/lib/payments';

describe('paymentIdFromCheckout', () => {
  it('reads the payment id from the hosted card page link', () => {
    expect(paymentIdFromCheckout('https://www.ahaar.store/en/payments/pay?payment=42')).toBe(42);
    expect(paymentIdFromCheckout('https://www.ahaar.store/payments/pay?payment=7&ticket=abc')).toBe(7);
  });

  it('returns null for anything that is not a payment link', () => {
    expect(paymentIdFromCheckout(null)).toBeNull();
    expect(paymentIdFromCheckout('https://example.com/checkout')).toBeNull();
    expect(paymentIdFromCheckout('https://www.ahaar.store/pay?payment=0')).toBeNull();
    expect(paymentIdFromCheckout('https://www.ahaar.store/pay?payment=12abc')).toBeNull();
  });
});

describe('parsePaymentReturn', () => {
  it('reads the id the return route redirects to', () => {
    expect(parsePaymentReturn('ahaarapp://payment-result?payment=42')).toBe(42);
  });
});

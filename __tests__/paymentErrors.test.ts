import type { AxiosError } from 'axios';

import { normalizeError } from '@/lib/api/client';

/** A minimal axios error carrying an HTTP response, as the interceptor sees it. */
function httpError(status: number, data: unknown): AxiosError {
  return {
    response: { status, data },
    config: {},
    isAxiosError: true,
  } as unknown as AxiosError;
}

describe('normalizeError on payment refusals', () => {
  it('shows the API sentence for a 503 gateway_unavailable, keeping the reason', () => {
    const message =
      'Card payment is temporarily unavailable. Please try again in a few minutes, or choose cash on delivery or bKash / Nagad.';
    const error = normalizeError(
      httpError(503, { message, reason: 'gateway_unavailable' }),
    );

    expect(error.message).toBe(message);
    expect(error.status).toBe(503);
    expect(error.reason).toBe('gateway_unavailable');
  });

  it('still hides an ordinary 5xx body behind the generic server message', () => {
    const error = normalizeError(
      httpError(500, { message: 'SQLSTATE[HY000] connection refused', reason: 'internal' }),
    );

    expect(error.message).not.toContain('SQLSTATE');
    expect(error.code).toBe('server');
    expect(error.details).toBeUndefined();
  });

  it('shows a 503 without the gateway reason as a generic server error', () => {
    const error = normalizeError(httpError(503, { message: 'Service Unavailable' }));

    expect(error.message).not.toBe('Service Unavailable');
    expect(error.code).toBe('server');
  });

  it('passes the cash cap sentence through unchanged on a 422 cash_limit', () => {
    const message = 'Cash on delivery is available for plans up to 500.00 SAR.';
    const error = normalizeError(httpError(422, { message, reason: 'cash_limit' }));

    expect(error.message).toBe(message);
    expect(error.code).toBe('validation');
    expect(error.reason).toBe('cash_limit');
  });
});

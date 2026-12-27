import type { AxiosError } from 'axios';

import { normalizeError } from '@/lib/api/client';
import { makeQueryClient } from '@/lib/query/queryClient';

function httpError(status: number, data: unknown, contentType: string): AxiosError {
  return {
    response: { status, data, headers: { 'content-type': contentType } },
    config: {},
    isAxiosError: true,
  } as unknown as AxiosError;
}

const retry = makeQueryClient().getDefaultOptions().queries!.retry as (count: number, error: unknown) => boolean;

it('treats the hosting block page as a busy server and retries reads twice', () => {
  const error = normalizeError(httpError(403, '<!DOCTYPE html><title>Bot Verification</title>', 'text/html'));

  expect(error).toMatchObject({ status: 503, code: 'server' });
  expect(error.message).not.toContain('<');
  expect([retry(0, error), retry(1, error), retry(2, error)]).toEqual([true, true, false]);
});

it('keeps a real refusal from the API as it is, without retrying', () => {
  const error = normalizeError(httpError(403, { message: 'No', code: 'profile_incomplete' }, 'application/json'));

  expect(error).toMatchObject({ status: 403, code: 'forbidden', details: { code: 'profile_incomplete' } });
  expect(retry(0, error)).toBe(false);
});

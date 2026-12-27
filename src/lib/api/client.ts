/**
 * The single axios instance for the whole app.
 *
 * Token handling mirrors the web app's `setAxiosAuthToken` pattern: the token
 * lives in a module-level variable that `useAuthStore` pushes into on login,
 * hydration and logout. Keeping it here rather than importing the store avoids
 * a client ↔ store import cycle. On a cold start the store may not have
 * hydrated before the first request fires, so the request interceptor falls
 * back to reading SecureStore directly and caches what it finds.
 */
import axios, {
  AxiosError,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios';
import * as SecureStore from 'expo-secure-store';

import type { ApiEnvelope, ApiError, ApiErrorCode } from './types/common';
import i18n from '../i18n';
import { getActiveLocale } from '../store/useLanguageStore';

/** SecureStore key. Also used by `useAuthStore`'s storage adapter. */
export const AUTH_TOKEN_KEY = 'ahaar.auth.token';

const BASE_URL = process.env.EXPO_PUBLIC_API_URL;

if (!BASE_URL) {
  // Failing loudly beats every request 404-ing against `undefined/...`.
  console.warn(
    '[api] EXPO_PUBLIC_API_URL is not set. Copy .env.example to .env.local and restart the dev server.',
  );
}

// `axios.create` on the default export is axios's documented entry point. The
// import plugin flags it only because the package also exports a named
// `create`, which is not what any axios example uses.
// eslint-disable-next-line import/no-named-as-default-member
export const apiClient: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    // Tells the API a Moyasar hosted-page return should redirect back to this
    // app (`ahaarapp://payment-result`) rather than the website.
    'X-Client': 'app',
  },
  timeout: 15_000,
});

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Don't run the global 401 handler for this request. */
    skipUnauthorizedHandler?: boolean;
  }
}

// ── Token ────────────────────────────────────────────────────────────────────

let authToken: string | null = null;
/** Guards against a stampede of SecureStore reads on cold start. */
let tokenHydration: Promise<string | null> | null = null;

/** Called by `useAuthStore` on login / hydrate / logout. */
export function setAuthToken(token: string | null): void {
  authToken = token;
  tokenHydration = null;
}

export function getAuthToken(): string | null {
  return authToken;
}

async function resolveToken(): Promise<string | null> {
  if (authToken) return authToken;

  tokenHydration ??= SecureStore.getItemAsync(AUTH_TOKEN_KEY)
    .then((stored) => {
      authToken = stored;
      return stored;
    })
    .catch(() => null);

  return tokenHydration;
}

// ── Unauthorized handling ────────────────────────────────────────────────────

type UnauthorizedHandler = () => void | Promise<void>;

let onUnauthorized: UnauthorizedHandler | null = null;

/**
 * Registered once at app start (see `app/_layout.tsx`). Runs when the API
 * rejects a token: clear auth state and send the user to login.
 *
 * NOTE: there is deliberately no silent refresh here. The backend issues
 * Laravel Sanctum personal access tokens, which do not expire and have no
 * refresh endpoint — `routes/api_auth.php` exposes only register / login /
 * logout / password / phone-OTP. A 401 therefore means the token was revoked
 * or the account was deactivated, and the only correct response is to
 * re-authenticate. If a refresh endpoint is added later, this is where the
 * retry-once logic belongs.
 */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

/**
 * Called when the API refuses a purchase because the profile is incomplete
 * (403 `code: profile_incomplete`). Registered by `AuthGate`, which sends the
 * customer to the complete-profile screen.
 */
let onProfileIncomplete: (() => void) | null = null;

export function setProfileIncompleteHandler(handler: (() => void) | null): void {
  onProfileIncomplete = handler;
}

// ── Interceptors ─────────────────────────────────────────────────────────────

apiClient.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = await resolveToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  config.headers['Accept-Language'] = getActiveLocale();
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const normalized = normalizeError(error);

    // `skipUnauthorizedHandler`: a best-effort call made while a session is
    // already ending (unregistering the push token) must not re-enter the
    // sign-out path or prompt a sign-in over a deliberate sign-out.
    if (normalized.status === 401 && !error.config?.skipUnauthorizedHandler) {
      setAuthToken(null);
      await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY).catch(() => undefined);
      await onUnauthorized?.();
    }

    if (normalized.status === 403 && (normalized.details as { code?: string } | undefined)?.code === 'profile_incomplete') {
      onProfileIncomplete?.();
    }

    return Promise.reject(normalized);
  },
);

// ── Error normalisation ──────────────────────────────────────────────────────

interface LaravelErrorBody {
  message?: string;
  errors?: Record<string, string[]>;
  reason?: string;
}

function codeForStatus(status: number): ApiErrorCode {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 422) return 'validation';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server';
  return 'unknown';
}

/**
 * The hosting's own "Bot Verification" page: a 403 that is HTML, where the API's
 * refusals are JSON. It says nothing about the customer, so it counts as a busy
 * server (503): the message says to try again, and reads are retried.
 */
function isBlockPage(response: NonNullable<AxiosError['response']>): boolean {
  return response.status === 403 && String(response.headers?.['content-type'] ?? '').includes('text/html');
}

/** Everything a screen shows on failure comes from here — never a raw axios error. */
export function normalizeError(error: AxiosError): ApiError {
  if (error.code === 'ECONNABORTED') {
    return {
      message: i18n.t('auth.api.timeout'),
      status: 0,
      code: 'timeout',
    };
  }

  if (!error.response) {
    return {
      message: i18n.t('auth.api.network'),
      status: 0,
      code: 'network',
    };
  }

  const blocked = isBlockPage(error.response);
  const status = blocked ? 503 : error.response.status;
  const body = blocked ? undefined : (error.response.data as LaravelErrorBody | undefined);
  const code = codeForStatus(status);

  // 503 `reason: gateway_unavailable` is a deliberate, customer-safe sentence
  // from the API ("Card payment is temporarily unavailable … choose cash or
  // bKash / Nagad"), not an internal failure, so it is shown as sent.
  const gatewayDown = status === 503 && body?.reason === 'gateway_unavailable';

  // Laravel's own `message` is customer-safe for 4xx (validation summaries,
  // "Delivery is past cutoff", …). Other 5xx bodies can leak internals, so
  // those get a generic string instead.
  const trusted = code !== 'server' || gatewayDown;
  const message = trusted && body?.message ? body.message : fallbackMessage(code);

  return {
    message,
    status,
    code,
    errors: body?.errors,
    reason: body?.reason,
    // Never an untrusted 5xx body (may leak internals).
    details: trusted ? (body as Record<string, unknown> | undefined) : undefined,
  };
}

function fallbackMessage(code: ApiErrorCode): string {
  switch (code) {
    case 'unauthorized':
      return i18n.t('auth.api.unauthorized');
    case 'forbidden':
      return i18n.t('auth.api.forbidden');
    case 'not_found':
      return i18n.t('auth.api.notFound');
    case 'rate_limited':
      return i18n.t('auth.api.rateLimited');
    case 'server':
      return i18n.t('auth.api.server');
    default:
      return i18n.t('auth.api.generic');
  }
}

// ── Response helpers ─────────────────────────────────────────────────────────

/**
 * Unwraps `{ data, message? }`. Every endpoint function goes through this so
 * the envelope never escapes the API layer.
 */
export function unwrap<T>(payload: ApiEnvelope<T>): T {
  return payload.data;
}

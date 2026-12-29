import AsyncStorage from '@react-native-async-storage/async-storage';
import { focusManager, onlineManager, QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { InternalAxiosRequestConfig } from 'axios';
import { AppState, Linking, Platform, Text, type AppStateStatus } from 'react-native';

import { AppUpdatePrompt } from '@/components/shared/AppUpdatePrompt';
import { apiClient, setUnauthorizedHandler } from '@/lib/api/client';
import { isOlderVersion, parseAppUpdate } from '@/lib/appUpdate';
import ar from '@/lib/i18n/locales/ar/ui.json';
import bn from '@/lib/i18n/locales/bn/ui.json';
import en from '@/lib/i18n/locales/en/ui.json';
import { useAppStateFocusSync } from '@/lib/query/deviceSync';
import { persistOptions } from '@/lib/query/persister';
import { makeQueryClient } from '@/lib/query/queryClient';

let mockSegments = ['(tabs)'];
jest.mock('expo-router', () => ({ useSegments: () => mockSegments }));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.1.0', nativeBuildVersion: '8' }));

const TITLE = 'A new version of AHAAR is available';
const REQUIRED = 'Please update AHAAR';

type Reply = (config: InternalAxiosRequestConfig) => unknown;
const ok = (body: unknown): Reply => () => ({ status: 200, data: body, headers: {} });
const fails = (extra: object): Reply => (config) => {
  throw Object.assign(new Error('failed'), { isAxiosError: true, config, ...extra });
};
const status = (code: number, data: unknown = {}, headers = {}) => fails({ response: { status: code, data, headers } });
const says = (latest_version: string | null, required = false) => ok({ data: { latest_version, required } });

/** Every way a check can go wrong: no answer, a refusal, or an answer that isn't one. */
const FAILURES: [string, Reply][] = [
  ['no network', fails({})],
  ['a timeout', fails({ code: 'ECONNABORTED' })],
  ...[401, 404, 429, 500, 503].map((code): [string, Reply] => [`error ${code}`, status(code)]),
  ['the host block page', status(403, '<html></html>', { 'content-type': 'text/html' })],
  ['an HTML page', ok('<html></html>')],
  ['nothing', ok(null)],
  ['an empty object', ok({})],
  ['no data', ok({ data: null })],
  ['a word for a version', ok({ data: { latest_version: 'latest', required: true } })],
  ['half a version', ok({ data: { latest_version: '9.9', required: true } })],
  ['a number for a version', ok({ data: { latest_version: 9, required: true } })],
  ['no version', ok({ data: { required: true } })],
  ['a word for required', ok({ data: { latest_version: '9.9.9', required: 'false' } })],
  ['no required', ok({ data: { latest_version: '9.9.9' } })],
];

describe('the update popup', () => {
  const platform = Platform.OS;
  const adapter = apiClient.defaults.adapter;
  let client: QueryClient;
  let reply: Reply;
  let checks: number;
  let appState: (next: AppStateStatus) => void;

  /** The app around the popup, with the real foreground wiring. */
  function App({ ready }: { ready: boolean }) {
    useAppStateFocusSync();
    return (
      <QueryClientProvider client={client}>
        <Text>The menu</Text>
        <AppUpdatePrompt ready={ready} />
      </QueryClientProvider>
    );
  }
  const pass = (ms = 50) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
  /** Starts the app afresh: nothing in memory, only what is on the phone. */
  const open = async (ready = true) => {
    client = makeQueryClient();
    const view = await render(<App ready={ready} />);
    await pass();
    return view;
  };
  const goTo = async (next: AppStateStatus) => { await act(async () => appState(next)); await pass(); };
  const shown = (text: string) => screen.queryByText(text) !== null;

  beforeEach(async () => {
    jest.useFakeTimers();
    Platform.OS = 'android';
    mockSegments = ['(tabs)'];
    checks = 0;
    await AsyncStorage.clear();
    focusManager.setFocused(true);
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appState = listener as typeof appState;
      return { remove: jest.fn() } as never;
    });
    apiClient.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      checks += 1;
      return { config, statusText: '', ...(reply(config) as object) };
    }) as never;
  });
  afterEach(() => {
    client?.clear();
    apiClient.defaults.adapter = adapter;
    Platform.OS = platform;
    onlineManager.setOnline(true);
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('compares versions number by number', () => {
    expect(isOlderVersion('1.1.0', '1.2.0')).toBe(true);
    expect(isOlderVersion('1.9.0', '1.10.0')).toBe(true);
    expect(isOlderVersion('1.1.0', '1.1.0')).toBe(false);
    expect(isOlderVersion('2.0.0', '1.9.9')).toBe(false);
  });

  it('reads only a complete, valid answer', () => {
    expect(parseAppUpdate({ data: { latest_version: '1.2.0', required: true, extra: 1 } })).toEqual({ latest_version: '1.2.0', required: true });
    expect(parseAppUpdate({ data: { latest_version: null, required: false } })).toEqual({ latest_version: null, required: false });
    for (const bad of [undefined, null, 'x', { data: { latest_version: '1.2.0\n', required: true } }]) {
      expect(() => parseAppUpdate(bad)).toThrow();
    }
  });

  it.each([null, '1.1.0', '1.0.2'])('stays away when the version on Google Play is %s', async (version) => {
    reply = says(version, true);
    await open();
    expect(shown('Update')).toBe(false);
  });

  it.each(FAILURES)('a first check that gets %s stops nobody', async (_name, failure) => {
    reply = failure;
    await open();
    expect(checks).toBe(1);
    expect(shown('The menu')).toBe(true);
    expect(shown('Update')).toBe(false);
  });

  it.each(FAILURES)('a recheck that gets %s lifts a required update', async (_name, failure) => {
    reply = says('9.9.9', true);
    await open();
    expect(shown(REQUIRED)).toBe(true);
    reply = failure;
    await goTo('background');
    await goTo('active');
    expect(checks).toBe(2);
    expect(shown('The menu')).toBe(true);
    expect(shown('Update')).toBe(false);
  });

  it('lifts it on a phone that went offline, instead of waiting for the network', async () => {
    reply = says('9.9.9', true);
    await open();
    onlineManager.setOnline(false);
    reply = fails({});
    await pass(30_000);
    expect(shown(REQUIRED)).toBe(false);
  });

  it('gives up on a server that never answers after 15 seconds', () => {
    expect(apiClient.defaults.timeout).toBe(15_000);
  });

  it('never signs the customer out over a failed check', async () => {
    const signOut = jest.fn();
    setUnauthorizedHandler(signOut);
    reply = status(401);
    await open();
    setUnauthorizedHandler(null);
    expect(checks).toBe(1);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('asks again once the server is back', async () => {
    reply = says('9.9.9', true);
    await open();
    reply = status(500);
    await pass(30_000);
    expect(shown(REQUIRED)).toBe(false);
    reply = says('9.9.9', true);
    await pass(30_000);
    expect(shown(REQUIRED)).toBe(true);
  });

  it('checks on every return to the app, however soon', async () => {
    reply = says(null);
    await open();
    for (const expected of [2, 3]) {
      await goTo('background');
      await goTo('active');
      expect(checks).toBe(expected);
    }
    reply = says('1.2.0');
    await goTo('background');
    await goTo('active');
    expect(shown(TITLE)).toBe(true);
  });

  it('lets customers back in after the admin undoes a wrong version: on return, or within 30 seconds', async () => {
    reply = says('99.0.0', true);
    const view = await open();
    expect(shown(REQUIRED)).toBe(true);
    reply = says('99.0.0', false);
    await goTo('background');
    await goTo('active');
    expect(shown(REQUIRED)).toBe(false);
    await view.unmount();
    client.clear();

    reply = says('99.0.0', true);
    await open();
    reply = says(null);
    await pass(29_000);
    expect(shown(REQUIRED)).toBe(true);
    await pass(1_000);
    expect(shown(REQUIRED)).toBe(false);
  });

  it('is never kept on the phone, so a restart clears it', async () => {
    reply = says('99.0.0', true);
    const view = await open();
    const query = client.getQueryCache().find({ queryKey: ['app-update'] })!;
    expect(persistOptions.dehydrateOptions!.shouldDehydrateQuery!(query)).toBe(false);
    await view.unmount();
    client.clear();
    reply = status(500);
    await open();
    expect(shown('Update')).toBe(false);
  });

  it('polls only a phone that is stopped, and not in the background', async () => {
    for (const calm of [says(null), says('1.2.0'), says('1.1.0', true)]) {
      checks = 0;
      reply = calm;
      const view = await open();
      await pass(120_000);
      expect(checks).toBe(1);
      await view.unmount();
      client.clear();
    }
    checks = 0;
    reply = says('1.2.0', true);
    await open();
    await pass(60_000);
    expect(checks).toBe(3);
    await goTo('background');
    await pass(120_000);
    expect(checks).toBe(3);
  });

  it('opens the Play Store, falling back to its web page', async () => {
    const link = jest.spyOn(Linking, 'openURL').mockRejectedValueOnce(new Error('no Play Store')).mockResolvedValueOnce(true);
    reply = says('1.2.0');
    await open();
    await fireEvent.press(screen.getByText('Update'));
    await pass();
    expect(link.mock.calls.map(([url]) => url)).toEqual([
      'market://details?id=store.ahaar',
      'https://play.google.com/store/apps/details?id=store.ahaar',
    ]);
  });

  it('"Later" hides it for today, and it is back the next day or for a newer version', async () => {
    jest.setSystemTime(new Date(2027, 0, 5, 12));
    reply = says('1.2.0');
    await open();
    await fireEvent.press(screen.getByText('Later'));
    expect(shown(TITLE)).toBe(false);

    const reopen = async () => { await goTo('background'); await goTo('active'); };
    await reopen();
    expect(shown(TITLE)).toBe(false);
    reply = says('1.3.0');
    await reopen();
    expect(shown(TITLE)).toBe(true);
    reply = says('1.2.0');
    await reopen();
    expect(shown(TITLE)).toBe(false);
    jest.setSystemTime(new Date(2027, 0, 6, 9));
    await reopen();
    expect(shown(TITLE)).toBe(true);
  });

  it('a required update has no "Later", even after one was pressed', async () => {
    reply = says('1.2.0');
    await open();
    await fireEvent.press(screen.getByText('Later'));
    reply = says('1.2.0', true);
    await goTo('background');
    await goTo('active');
    expect(shown(REQUIRED)).toBe(true);
    expect(shown('Later')).toBe(false);
  });

  it('waits for the splash and never covers a payment screen', async () => {
    reply = says('1.2.0', true);
    const view = await open(false);
    expect(shown('Update')).toBe(false);
    await view.unmount();
    client.clear();
    mockSegments = ['checkout'];
    await open();
    expect(shown('Update')).toBe(false);
  });

  it('never asks on an iPhone', async () => {
    Platform.OS = 'ios';
    await open();
    expect(checks).toBe(0);
  });

  it('has its words in all three languages', () => {
    expect(Object.keys(ar.appUpdate)).toEqual(Object.keys(en.appUpdate));
    expect(Object.keys(bn.appUpdate)).toEqual(Object.keys(en.appUpdate));
  });
});

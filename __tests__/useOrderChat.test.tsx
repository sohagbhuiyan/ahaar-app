import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import {
  getOrderChat,
  normalizeChatThread,
  sendOrderChatMessage,
  normalizeChatMessage,
} from '@/lib/api/endpoints/chat';
import { normalizeTracking } from '@/lib/api/endpoints/tracking';
import type { ApiError } from '@/lib/api/types/common';
import type { ChatFailure } from '@/lib/chat/errors';
import { getActiveChat } from '@/lib/chat/activeChat';
import { useOrderChat, type OrderChat } from '@/lib/query/hooks';
import { queryKeys } from '@/lib/query/keys';
import { useAuthStore } from '@/lib/store';
import type { Tracking } from '@/lib/api/types/tracking';

jest.mock('@/lib/api/endpoints/chat', () => ({
  ...jest.requireActual('@/lib/api/endpoints/chat'),
  getOrderChat: jest.fn(),
  sendOrderChatMessage: jest.fn(),
}));

const mockGet = getOrderChat as jest.MockedFunction<typeof getOrderChat>;
const mockSend = sendOrderChatMessage as jest.MockedFunction<typeof sendOrderChatMessage>;

const rider = (id: number) => ({ id, mine: false, sender_role: 'rider', kind: 'text', text: `r${id}`, client_id: null, created_at: '2026-12-01T18:00:00+03:00' });

function thread(messages: unknown[], over: Record<string, unknown> = {}) {
  return normalizeChatThread({
    messages,
    meta: {
      state: 'open', can_send: true, closes_at: null, poll_seconds: 4, max_length: 500,
      my_role: 'customer', other_last_read_id: null,
      counterpart: { role: 'rider', name: 'Tariq' },
      templates: [{ code: 'coming_down', text: 'I am coming down now.' }],
      ...over,
    },
  });
}

let latest: OrderChat;
function Probe({ focused = true, onSendError }: { focused?: boolean; onSendError?: (f: ChatFailure) => void }) {
  latest = useOrderChat(42, { focused, onSendError });
  return <Text>{latest.bubbles.map((b) => `${b.text}:${b.status}`).join('|') || 'empty'}</Text>;
}

describe('useOrderChat', () => {
  let client: QueryClient;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useAuthStore.setState({ token: 'test-token' });
  });

  afterEach(() => {
    client.clear();
    jest.useRealTimers();
  });

  const wrap = (ui: React.ReactElement) => <QueryClientProvider client={client}>{ui}</QueryClientProvider>;

  it('loads the whole thread, then polls after the last id, and zeroes the tracking badge', async () => {
    client.setQueryData<Tracking>(
      queryKeys.orders.tracking('42'),
      normalizeTracking({ id: 42, status: 'on_the_way', chat: { state: 'open', can_send: true, unread: 2, poll_seconds: 4 } }),
    );
    mockGet.mockResolvedValueOnce(thread([rider(1), rider(2)])).mockResolvedValue(thread([rider(3)]));
    await render(wrap(<Probe />));

    await waitFor(() => expect(screen.getByText('r1:sent|r2:sent')).toBeTruthy());
    expect(mockGet).toHaveBeenNthCalledWith(1, '42', null);
    expect(client.getQueryData<Tracking>(queryKeys.orders.tracking('42'))?.chat?.unread).toBe(0);
    expect(getActiveChat()).toBe('42');

    await act(async () => {
      jest.advanceTimersByTime(4_000);
    });
    await waitFor(() => expect(screen.getByText('r1:sent|r2:sent|r3:sent')).toBeTruthy());
    expect(mockGet).toHaveBeenLastCalledWith('42', 2);
  });

  it('does not poll while the screen is blurred', async () => {
    mockGet.mockResolvedValue(thread([rider(1)]));
    await render(wrap(<Probe focused={false} />));
    await waitFor(() => expect(screen.getByText('r1:sent')).toBeTruthy());
    await act(async () => {
      jest.advanceTimersByTime(20_000);
    });
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(getActiveChat()).toBeNull();
  });

  it('sends optimistically and reconciles by client_id', async () => {
    mockGet.mockResolvedValue(thread([]));
    let resolve: (value: ReturnType<typeof normalizeChatMessage>) => void = () => undefined;
    mockSend.mockImplementation(() => new Promise((r) => (resolve = r as never)) as never);
    await render(wrap(<Probe focused={false} />));
    await waitFor(() => expect(latest.canSend).toBe(true));

    await act(async () => {
      expect(latest.send({ text: '  on my way  ' })).toBe(true);
    });
    expect(screen.getByText('on my way:sending')).toBeTruthy();
    const payload = mockSend.mock.calls[0][1] as { body: string; client_id: string };
    expect(payload.body).toBe('on my way');

    await act(async () => {
      resolve(normalizeChatMessage({ id: 9, mine: true, text: 'on my way', client_id: payload.client_id }));
    });
    await waitFor(() => expect(screen.getByText('on my way:sent')).toBeTruthy());
    expect(latest.bubbles).toHaveLength(1);
  });

  it('marks a failed send and retries it with the same client_id', async () => {
    mockGet.mockResolvedValue(thread([]));
    const offline: ApiError = { message: 'offline', status: 0, code: 'network' };
    mockSend.mockRejectedValueOnce(offline);
    const onSendError = jest.fn();
    await render(wrap(<Probe focused={false} onSendError={onSendError} />));
    await waitFor(() => expect(latest.canSend).toBe(true));

    await act(async () => {
      latest.send({ template: { code: 'coming_down', text: 'I am coming down now.' } });
    });
    await waitFor(() => expect(screen.getByText('I am coming down now.:failed')).toBeTruthy());
    expect(onSendError).toHaveBeenCalledWith('network');
    const first = mockSend.mock.calls[0][1] as { template_code: string; client_id: string };
    expect(first.template_code).toBe('coming_down');

    mockSend.mockResolvedValueOnce(
      normalizeChatMessage({ id: 10, mine: true, kind: 'template', text: 'I am coming down now.', client_id: first.client_id })!,
    );
    await act(async () => {
      latest.retry(first.client_id);
    });
    await waitFor(() => expect(screen.getByText('I am coming down now.:sent')).toBeTruthy());
    expect(mockSend.mock.calls[1][1]).toEqual(first);
  });

  it('disables sending in a read-only thread and re-reads when a send hits it', async () => {
    mockGet.mockResolvedValueOnce(thread([]));
    const readOnly: ApiError = { message: 'finished', status: 409, code: 'unknown', reason: 'chat_read_only' };
    mockSend.mockRejectedValueOnce(readOnly);
    mockGet.mockResolvedValue(thread([], { state: 'read_only', can_send: false, closes_at: '2099-01-01T00:00:00Z' }));
    const onSendError = jest.fn();
    await render(wrap(<Probe focused={false} onSendError={onSendError} />));
    await waitFor(() => expect(latest.canSend).toBe(true));

    await act(async () => {
      latest.send({ text: 'hello' });
    });
    await waitFor(() => expect(latest.availability).toBe('read_only'));
    expect(onSendError).toHaveBeenCalledWith('read_only');
    expect(latest.canSend).toBe(false);
    expect(latest.send({ text: 'again' })).toBe(false);
  });

  it('shows a closed thread from a 410', async () => {
    const closed: ApiError = { message: 'closed', status: 410, code: 'unknown', reason: 'chat_closed' };
    mockGet.mockRejectedValue(closed);
    await render(wrap(<Probe />));
    await waitFor(() => expect(latest.availability).toBe('closed'));
    await act(async () => {
      jest.advanceTimersByTime(20_000);
    });
    expect(mockGet).toHaveBeenCalledTimes(1);
  });
});

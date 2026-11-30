import { fireEvent, render, screen } from '@testing-library/react-native';

import { ChatBanner, ChatBubbleRow, ChatComposer, unreadLabel } from '@/components/chat';
import type { ChatBubble } from '@/lib/chat/thread';

const bubble = (over: Partial<ChatBubble> = {}): ChatBubble => ({
  key: 'm:1',
  id: 1,
  client_id: null,
  mine: true,
  text: 'Hello',
  created_at: '2026-12-01T18:00:00+03:00',
  status: 'sent',
  failure: null,
  ...over,
});

describe('ChatBubbleRow', () => {
  it('puts mine at the end side and the rider’s at the start side', async () => {
    const { rerender } = await render(
      <ChatBubbleRow bubble={bubble()} riderName="Tariq" onRetry={jest.fn()} onDiscard={jest.fn()} />,
    );
    expect(screen.getByTestId('chat-bubble-mine').props.className).toContain('self-end');
    await rerender(
      <ChatBubbleRow bubble={bubble({ mine: false })} riderName="Tariq" onRetry={jest.fn()} onDiscard={jest.fn()} />,
    );
    expect(screen.getByTestId('chat-bubble-theirs').props.className).toContain('self-start');
    expect(screen.queryByTestId('chat-tick-sent')).toBeNull();
  });

  it('shows one tick when sent and "seen" when the rider read it', async () => {
    const { rerender } = await render(
      <ChatBubbleRow bubble={bubble()} riderName="Tariq" onRetry={jest.fn()} onDiscard={jest.fn()} />,
    );
    expect(screen.getByTestId('chat-tick-sent')).toBeTruthy();
    await rerender(
      <ChatBubbleRow bubble={bubble({ status: 'seen' })} riderName="Tariq" onRetry={jest.fn()} onDiscard={jest.fn()} />,
    );
    expect(screen.getByTestId('chat-tick-seen')).toBeTruthy();
  });

  it('offers retry for a transient failure, only remove for a rejected message', async () => {
    const onRetry = jest.fn();
    const { rerender } = await render(
      <ChatBubbleRow
        bubble={bubble({ id: null, client_id: 'abc', status: 'failed', failure: 'network' })}
        riderName="Tariq"
        onRetry={onRetry}
        onDiscard={jest.fn()}
      />,
    );
    expect(screen.getByText('Not sent')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chat-bubble-retry'));
    expect(onRetry).toHaveBeenCalledWith('abc');

    await rerender(
      <ChatBubbleRow
        bubble={bubble({ id: null, client_id: 'abc', status: 'failed', failure: 'invalid_message' })}
        riderName="Tariq"
        onRetry={onRetry}
        onDiscard={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('chat-bubble-retry')).toBeNull();
    expect(screen.getByTestId('chat-bubble-discard')).toBeTruthy();
  });
});

describe('ChatComposer', () => {
  const templates = [{ code: 'coming_down', text: 'I am coming down now.' }];

  it('sends a quick reply on one tap and counts near the limit', async () => {
    const onTemplate = jest.fn();
    await render(
      <ChatComposer
        value={'x'.repeat(460)}
        onChangeText={jest.fn()}
        onSend={jest.fn()}
        onTemplate={onTemplate}
        templates={templates}
        canSend
        maxLength={500}
      />,
    );
    await fireEvent.press(screen.getByTestId('chat-template-coming_down'));
    expect(onTemplate).toHaveBeenCalledWith(templates[0]);
    expect(screen.getByTestId('chat-counter')).toBeTruthy();
    expect(screen.getByText('460/500')).toBeTruthy();
  });

  it('is disabled, without quick replies, when the thread is not open', async () => {
    const onSend = jest.fn();
    await render(
      <ChatComposer
        value="hello"
        onChangeText={jest.fn()}
        onSend={onSend}
        onTemplate={jest.fn()}
        templates={templates}
        canSend={false}
        maxLength={500}
      />,
    );
    expect(screen.queryByTestId('chat-template-coming_down')).toBeNull();
    expect(screen.getByTestId('chat-input').props.editable).toBe(false);
    await fireEvent.press(screen.getByTestId('chat-send'));
    expect(onSend).not.toHaveBeenCalled();
  });
});

describe('ChatBanner', () => {
  it('says why the composer is off, and nothing while open', async () => {
    const { rerender } = await render(<ChatBanner availability="open" closesAt={null} onRetry={jest.fn()} />);
    expect(screen.queryByTestId('chat-banner-open')).toBeNull();
    await rerender(<ChatBanner availability="read_only" closesAt={null} onRetry={jest.fn()} />);
    expect(screen.getByText('This delivery is finished. The chat is now read-only.')).toBeTruthy();
    await rerender(<ChatBanner availability="closed" closesAt={null} onRetry={jest.fn()} />);
    expect(screen.getByText('This chat has closed.')).toBeTruthy();
  });

  it('caps the unread pill', () => {
    expect(unreadLabel(7)).toBe('7');
    expect(unreadLabel(120)).toBe('99+');
  });
});

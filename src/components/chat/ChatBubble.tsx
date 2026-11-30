import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import type { ChatBubble as Bubble } from '@/lib/chat/thread';
import { isRetryableFailure } from '@/lib/chat/errors';
import { formatTime } from '@/lib/i18n/format';
import { cn } from '@/lib/utils';

interface Props {
  bubble: Bubble;
  riderName: string;
  onRetry: (clientId: string) => void;
  onDiscard: (clientId: string) => void;
}

function bubbleTime(at: string | null): string {
  if (!at) return '';
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : formatTime(date);
}

/**
 * One message. Mine sit at the end side and the rider's at the start side —
 * `self-end` / `self-start` and the `*Start*` / `*End*` corner radii follow
 * the layout direction, so Arabic mirrors without a branch here.
 */
export function ChatBubbleRow({ bubble, riderName, onRetry, onDiscard }: Props) {
  const { t } = useTranslation();
  const time = bubbleTime(bubble.created_at);
  const failed = bubble.status === 'failed';
  const sender = bubble.mine ? t('chat.you') : riderName;

  return (
    <View
      testID={`chat-bubble-${bubble.mine ? 'mine' : 'theirs'}`}
      className={cn('mb-2 max-w-[80%]', bubble.mine ? 'self-end items-end' : 'self-start items-start')}
    >
      <View
        accessible
        accessibilityLabel={t('chat.bubbleA11y', { sender, time, text: bubble.text })}
        className={cn(
          'rounded-2xl px-3.5 py-2.5',
          bubble.mine ? 'bg-brand-500' : 'bg-surface-muted',
          failed && 'opacity-60',
        )}
        style={bubble.mine ? { borderBottomEndRadius: 6 } : { borderBottomStartRadius: 6 }}
      >
        <Text
          selectable
          className={cn('text-base leading-6', bubble.mine ? 'text-text-inverse' : 'text-text-primary')}
        >
          {bubble.text}
        </Text>
      </View>

      <View className="mt-1 flex-row items-center gap-1.5 px-1">
        {time ? <Text className="text-[11px] text-text-muted">{time}</Text> : null}
        {bubble.mine ? <StatusMark bubble={bubble} /> : null}
      </View>

      {failed && bubble.client_id ? (
        <View className="mt-1 flex-row items-center gap-3 px-1" testID="chat-bubble-failed">
          {bubble.failure === null || isRetryableFailure(bubble.failure) ? (
            <Pressable
              accessibilityRole="button"
              testID="chat-bubble-retry"
              hitSlop={8}
              onPress={() => onRetry(bubble.client_id!)}
            >
              <Text className="text-xs font-bold text-brand-500">{t('chat.retry')}</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            testID="chat-bubble-discard"
            hitSlop={8}
            onPress={() => onDiscard(bubble.client_id!)}
          >
            <Text className="text-xs font-semibold text-text-muted">{t('chat.remove')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/** Sending… / ✓ sent / ✓✓ seen / not sent. */
function StatusMark({ bubble }: { bubble: Bubble }) {
  const { t } = useTranslation();
  const label = t(`chat.status.${bubble.status}`);
  switch (bubble.status) {
    case 'sending':
      return <Text className="text-[11px] text-text-muted">{label}</Text>;
    case 'failed':
      return <Text className="text-[11px] font-bold text-danger">{label}</Text>;
    case 'seen':
      return (
        <Text accessibilityLabel={label} testID="chat-tick-seen" className="text-[11px] font-bold text-brand-500">
          ✓✓ {label}
        </Text>
      );
    default:
      return (
        <Text accessibilityLabel={label} testID="chat-tick-sent" className="text-[11px] text-text-muted">
          ✓
        </Text>
      );
  }
}

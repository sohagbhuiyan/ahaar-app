import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui';
import type { ChatSummary } from '@/lib/api/types/chat';

interface Props {
  chat: ChatSummary;
  riderName: string | null | undefined;
  onPress: () => void;
  size?: ButtonSize;
  variant?: ButtonVariant;
  fullWidth?: boolean;
  className?: string;
}

/** "99+" past two digits, so the pill never outgrows the button. */
export function unreadLabel(count: number): string {
  return count > 99 ? '99+' : String(count);
}

/**
 * "Message rider" (or "View chat" once the thread is read-only), with the
 * unread count from the tracking payload. The tracking panel shows it only
 * while `tracking.chat` is set.
 */
export function ChatEntryButton({
  chat,
  riderName,
  onPress,
  size = 'sm',
  variant = 'secondary',
  fullWidth = false,
  className,
}: Props) {
  const { t } = useTranslation();
  const name = riderName ?? t('chat.fallbackName');
  const label = chat.state === 'open' ? t('chat.entry.message') : t('chat.entry.view');
  const unread = chat.unread;
  const a11y = [
    t('chat.entry.a11y', { name }),
    unread > 0 ? t('chat.entry.unread', { count: unread }) : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Button
      testID="tracking-open-chat"
      label={label}
      accessibilityLabel={a11y}
      size={size}
      variant={variant}
      fullWidth={fullWidth}
      className={className}
      onPress={onPress}
      right={
        unread > 0 ? (
          <View
            testID="tracking-chat-unread"
            className="items-center justify-center rounded-full bg-brand-500 px-1.5"
            style={{ height: 20, minWidth: 20 }}
          >
            <Text className="text-[11px] font-bold text-text-inverse">{unreadLabel(unread)}</Text>
          </View>
        ) : null
      }
    />
  );
}

import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { Button } from '@/components/ui';
import type { ChatAvailability } from '@/lib/chat/polling';
import { formatTime } from '@/lib/i18n/format';
import { cn } from '@/lib/utils';

interface Props {
  availability: ChatAvailability;
  closesAt: string | null;
  onRetry: () => void;
}

/** Why the composer is off (or the thread didn't load). Nothing while open or loading. */
export function ChatBanner({ availability, closesAt, onRetry }: Props) {
  const { t } = useTranslation();
  if (availability === 'open' || availability === 'loading') return null;

  const closes = closesAt && !Number.isNaN(Date.parse(closesAt)) ? formatTime(closesAt) : null;
  const message =
    availability === 'read_only'
      ? closes
        ? t('chat.banner.read_only', { time: closes })
        : t('chat.banner.read_onlyNoTime')
      : t(`chat.banner.${availability}`);
  const tone = availability === 'error' ? 'danger' : availability === 'read_only' ? 'warning' : 'muted';

  return (
    <View
      testID={`chat-banner-${availability}`}
      accessibilityRole="alert"
      className={cn(
        'mx-4 mt-3 rounded-2xl px-4 py-3',
        tone === 'danger' ? 'bg-danger-soft' : tone === 'warning' ? 'bg-warning-soft' : 'bg-surface-muted',
      )}
    >
      <Text
        className={cn(
          'text-sm',
          tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : 'text-text-secondary',
        )}
      >
        {message}
      </Text>
      {availability === 'error' ? (
        <Button
          label={t('chat.tryAgain')}
          size="sm"
          variant="outline"
          fullWidth={false}
          className="mt-2 self-start"
          onPress={onRetry}
        />
      ) : null}
    </View>
  );
}

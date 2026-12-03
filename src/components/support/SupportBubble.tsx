import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, Text, View } from 'react-native';

import type { SupportMessage } from '@/lib/api/types/support';
import { formatDate, formatTime } from '@/lib/i18n/format';
import { cn } from '@/lib/utils';

function stamp(at: string | null): string {
  if (!at) return '';
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : `${formatDate(date)} · ${formatTime(date)}`;
}

/**
 * One support message. Mine at the end side, the team's at the start side
 * (mirrors in Arabic). A photo opens full size in the browser: its link is
 * signed and short-lived, so it is never cached to disk.
 */
export function SupportBubble({ message, seen }: { message: SupportMessage; seen: boolean }) {
  const { t } = useTranslation();
  const who = message.mine
    ? t('support.thread.you')
    : t('support.thread.team', { name: message.sender_name ?? t('support.thread.teamName') });

  return (
    <View
      testID={`support-bubble-${message.mine ? 'mine' : 'theirs'}`}
      className={cn('mb-3 max-w-[85%]', message.mine ? 'self-end items-end' : 'self-start items-start')}
    >
      <Text className="mb-1 px-1 text-[11px] text-text-muted">{who}</Text>
      <View
        className={cn('rounded-2xl px-3.5 py-2.5', message.mine ? 'bg-brand-500' : 'bg-surface-muted')}
        style={message.mine ? { borderBottomEndRadius: 6 } : { borderBottomStartRadius: 6 }}
      >
        {message.body ? (
          <Text selectable className={cn('text-base leading-6', message.mine ? 'text-text-inverse' : 'text-text-primary')}>
            {message.body}
          </Text>
        ) : null}
        {message.attachments.length > 0 ? (
          <View className={cn('flex-row flex-wrap gap-2', message.body ? 'mt-2' : '')}>
            {message.attachments.map((a) =>
              a.url && !a.removed ? (
                <Pressable
                  key={a.id}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={t('support.thread.openPhoto')}
                  onPress={() => void Linking.openURL(a.url!)}
                >
                  <Image
                    source={{ uri: a.url }}
                    cachePolicy="memory"
                    contentFit="cover"
                    style={{ width: 112, height: 112, borderRadius: 10 }}
                  />
                </Pressable>
              ) : (
                <View key={a.id} className="h-28 w-28 items-center justify-center rounded-xl bg-surface px-2">
                  <Text className="text-center text-[11px] text-text-muted">{t('support.thread.photoRemoved')}</Text>
                </View>
              ),
            )}
          </View>
        ) : null}
      </View>
      <View className="mt-1 flex-row items-center gap-1.5 px-1">
        <Text className="text-[11px] text-text-muted">{stamp(message.created_at)}</Text>
        {message.mine ? (
          <Text className={cn('text-[11px]', seen ? 'font-bold text-brand-500' : 'text-text-muted')}>
            {seen ? `✓✓ ${t('support.thread.seen')}` : '✓'}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

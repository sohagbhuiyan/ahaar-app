import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OfflineBanner, ScreenHeader } from '@/components/shared';
import { SupportStatusBadge } from '@/components/support';
import { Button, EmptyState, ErrorState, SkeletonCard } from '@/components/ui';
import type { SupportThread } from '@/lib/api/types/support';
import { formatShortDate } from '@/lib/utils';
import { useIsSignedIn, useSupportThreads } from '@/lib/query/hooks';
import { useAuthPromptStore } from '@/lib/store';
import { useRefreshOnFocus } from '@/lib/hooks/useRefreshOnFocus';
import { queryKeys } from '@/lib/query/keys';
import { supportThreadTitle } from '@/lib/support';

/**
 * Help & support: my conversations with the AHAAR team. A new one starts here
 * (general help) or from an order / plan screen ("Get help").
 */
export default function SupportListScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const signedIn = useIsSignedIn();
  const promptLogin = useAuthPromptStore((s) => s.prompt);
  const { data, isLoading, isError, error, refetch, isRefetching } = useSupportThreads();
  useRefreshOnFocus([queryKeys.support.list()]);

  if (!signedIn) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('support.title')} />
        <EmptyState
          title={t('support.signInTitle')}
          description={t('support.signInBody')}
          actionLabel={t('common.actions.signIn')}
          onAction={() => promptLogin(t('support.signInReason'))}
          className="flex-1 justify-center"
        />
      </SafeAreaView>
    );
  }

  const threads = data?.threads ?? [];

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('support.title')} />
      <OfflineBanner />
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 12 }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
      >
        <Text className="text-sm text-text-muted">{t('support.subtitle')}</Text>
        <Button testID="support-new" label={t('support.new')} onPress={() => router.push('/support/new')} />

        {isLoading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : isError ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : threads.length === 0 ? (
          <EmptyState
            icon={<Text style={{ fontSize: 36 }}>💬</Text>}
            title={t('support.emptyTitle')}
            description={t('support.emptyBody')}
          />
        ) : (
          threads.map((thread) => (
            <ThreadRow key={thread.id} thread={thread} onPress={() => router.push({ pathname: '/support/[id]', params: { id: String(thread.id) } })} />
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ThreadRow({ thread, onPress }: { thread: SupportThread; onPress: () => void }) {
  const { t } = useTranslation();
  const preview = thread.preview?.text ?? (thread.preview?.has_photos ? t('support.photo') : '');
  return (
    <Pressable
      testID={`support-thread-${thread.id}`}
      accessibilityRole="button"
      onPress={onPress}
      className="rounded-2xl border border-border bg-surface px-4 py-3.5 active:opacity-80"
    >
      <View className="flex-row items-center justify-between gap-3">
        <Text numberOfLines={1} className="flex-1 text-sm font-bold text-text-primary">
          {supportThreadTitle(thread, t)}
        </Text>
        <SupportStatusBadge status={thread.status} />
      </View>
      {preview ? (
        <Text numberOfLines={2} className="mt-1 text-sm text-text-muted">
          {thread.preview?.sender_role === 'staff' ? `${t('support.teamPrefix')} ` : ''}
          {preview}
        </Text>
      ) : null}
      <View className="mt-2 flex-row items-center justify-between">
        <Text className="text-[11px] text-text-muted">
          {thread.reference}
          {thread.last_message_at ? ` · ${formatShortDate(thread.last_message_at)}` : ''}
        </Text>
        {thread.unread > 0 ? (
          <View className="rounded-full bg-brand-500 px-2 py-0.5">
            <Text className="text-[10px] font-bold text-text-inverse">
              {t('support.newReplies', { count: thread.unread })}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

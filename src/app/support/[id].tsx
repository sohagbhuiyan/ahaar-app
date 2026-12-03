import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import { OfflineBanner, ScreenHeader } from '@/components/shared';
import { SupportBubble, SupportComposer, SupportStatusBadge } from '@/components/support';
import { EmptyState, ErrorState, SkeletonText } from '@/components/ui';
import type { SupportDraft, SupportMessage } from '@/lib/api/types/support';
import { isApiError } from '@/lib/api/types/common';
import { useSupportConversation, useSupportReply } from '@/lib/query/hooks';
import { supportThreadTitle } from '@/lib/support';

/**
 * One conversation with the team, newest at the bottom. Polls while focused;
 * a `support.message` push opens it.
 */
export default function SupportThreadScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const focused = useIsFocused();
  const { data, isLoading, isError, error, refetch } = useSupportConversation(id, { focused });
  const reply = useSupportReply(id ?? '0');
  const list = useRef<FlatList<SupportMessage>>(null);
  const newestFirst = useMemo(() => [...(data?.messages ?? [])].reverse(), [data?.messages]);

  const send = async (draft: SupportDraft) => {
    try {
      await reply.mutateAsync(draft);
      list.current?.scrollToOffset({ offset: 0, animated: true });
    } catch (e) {
      toast.error(isApiError(e) ? e.message : t('support.error'));
      throw e;
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('support.title')} />
        <View className="px-5 pt-5"><SkeletonText lines={4} /></View>
      </SafeAreaView>
    );
  }
  if (isError || !data) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('support.title')} />
        {isApiError(error) && error.status === 404 ? (
          <EmptyState title={t('support.notFoundTitle')} description={t('support.notFoundBody')} className="flex-1 justify-center" />
        ) : (
          <ErrorState error={error} onRetry={() => void refetch()} className="flex-1 justify-center" />
        )}
      </SafeAreaView>
    );
  }

  const { thread, meta } = data;
  const subjectLink =
    thread.subject_type === 'order' && thread.subject_id
      ? () => router.push({ pathname: '/orders/[id]', params: { id: String(thread.subject_id) } })
      : thread.subject_type === 'subscription' && thread.subject_id
        ? () => router.push({ pathname: '/subscriptions/[id]', params: { id: String(thread.subject_id) } })
        : null;

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['top', 'left', 'right']}>
      <ScreenHeader title={supportThreadTitle(thread, t)} subtitle={thread.reference} right={<SupportStatusBadge status={thread.status} />} />
      <OfflineBanner />
      {thread.delivery_date || subjectLink ? (
        <View className="flex-row flex-wrap items-center gap-3 border-b border-border px-5 py-2">
          {thread.delivery_date ? (
            <Text className="text-xs text-text-muted">{t('support.aboutDay', { date: thread.delivery_date })}</Text>
          ) : null}
          {subjectLink ? (
            <Pressable accessibilityRole="link" onPress={subjectLink} hitSlop={8}>
              <Text className="text-xs font-bold text-brand-700">{t(`support.open.${thread.subject_type}`)}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          ref={list}
          inverted
          data={newestFirst}
          keyExtractor={(m) => String(m.id)}
          renderItem={({ item }) => <SupportBubble message={item} seen={item.mine && item.id <= meta.other_last_read_id} />}
          contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        />

        {meta.can_reply ? (
          <>
            {thread.status === 'resolved' ? (
              <Text className="px-5 pb-1 text-xs text-text-muted">{t('support.resolvedCanReopen')}</Text>
            ) : null}
            <SupportComposer
              onSend={send}
              maxFiles={meta.max_files}
              maxKilobytes={meta.max_kilobytes}
              maxLength={meta.max_length}
            />
          </>
        ) : (
          <View className="gap-2 border-t border-border px-5 pb-8 pt-3" testID="support-closed">
            <Text className="text-sm text-text-muted">{t('support.closed')}</Text>
            <Pressable accessibilityRole="button" onPress={() => router.replace('/support/new')}>
              <Text className="text-sm font-bold text-brand-700">{t('support.new')}</Text>
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import { ChatBanner, ChatBubbleRow, ChatComposer } from '@/components/chat';
import { OfflineBanner, ScreenHeader } from '@/components/shared';
import { EmptyState, SkeletonText } from '@/components/ui';
import { CHAT_MAX_LENGTH } from '@/lib/api/endpoints/chat';
import type { ChatTemplate } from '@/lib/api/types/chat';
import type { ChatFailure } from '@/lib/chat/errors';
import type { ChatBubble } from '@/lib/chat/thread';
import { useOrder, useOrderChat } from '@/lib/query/hooks';
import { orderRef } from '@/lib/orderNumber';

/**
 * The chat with the rider of one instant order.
 *
 * Newest at the bottom: an inverted list, so the thread opens at the latest
 * message and stays pinned there as new ones arrive. The composer is always
 * drawn; in a read-only or closed thread it is disabled under a banner
 * saying why, and the thread stays readable until the server closes it.
 */
export default function OrderChatScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const focused = useIsFocused();

  const onSendError = useCallback(
    (failure: ChatFailure) => toast.error(t(`chat.errors.${failure}`)),
    [t],
  );
  const chat = useOrderChat(id, { focused, onSendError });
  // Usually already cached from the order screen: its 261201-001 number for the header.
  const { data: order } = useOrder(id);

  const [draft, setDraft] = useState('');
  const list = useRef<FlatList<ChatBubble>>(null);

  const riderName = chat.meta?.counterpart.name ?? t('chat.fallbackName');
  const maxLength = chat.meta?.max_length ?? CHAT_MAX_LENGTH;
  // Inverted list: index 0 is drawn at the bottom.
  const newestFirst = useMemo(() => [...chat.bubbles].reverse(), [chat.bubbles]);

  const toNewest = () => list.current?.scrollToOffset({ offset: 0, animated: true });

  const sendDraft = () => {
    if (chat.send({ text: draft })) {
      setDraft('');
      toNewest();
    }
  };

  const sendTemplate = (template: ChatTemplate) => {
    if (chat.send({ template })) toNewest();
  };

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['top', 'left', 'right']}>
      <ScreenHeader title={riderName} subtitle={t('chat.subtitle', { id: order ? orderRef(order) : id })} />
      <OfflineBanner />
      <ChatBanner
        availability={chat.availability}
        closesAt={chat.meta?.closes_at ?? null}
        onRetry={chat.refetch}
      />

      <KeyboardAvoidingView
        className="flex-1"
        // Android resizes the window itself.
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {chat.isLoading ? (
          <View className="flex-1 px-5 pt-5" testID="chat-loading">
            <SkeletonText lines={4} />
          </View>
        ) : newestFirst.length === 0 ? (
          // Outside the list: an inverted list would draw its empty state upside down.
          <View className="flex-1 justify-center" testID="chat-empty">
            <EmptyState
              icon={<Text style={{ fontSize: 36 }}>💬</Text>}
              title={t('chat.empty.title')}
              description={t('chat.empty.body')}
            />
          </View>
        ) : (
          <FlatList
            ref={list}
            inverted
            data={newestFirst}
            keyExtractor={(bubble) => bubble.key}
            renderItem={({ item }) => (
              <ChatBubbleRow
                bubble={item}
                riderName={riderName}
                onRetry={chat.retry}
                onDiscard={chat.discard}
              />
            )}
            contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
          />
        )}

        <ChatComposer
          value={draft}
          onChangeText={setDraft}
          onSend={sendDraft}
          onTemplate={sendTemplate}
          templates={chat.meta?.templates ?? []}
          canSend={chat.canSend}
          maxLength={maxLength}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

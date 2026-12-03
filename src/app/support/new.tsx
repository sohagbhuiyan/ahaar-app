import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import { OfflineBanner, ScreenHeader } from '@/components/shared';
import { SupportComposer } from '@/components/support';
import { SUPPORT_MAX_FILES, SUPPORT_MAX_KILOBYTES, SUPPORT_MAX_LENGTH } from '@/lib/api/endpoints/support';
import type { SupportDraft } from '@/lib/api/types/support';
import { isApiError } from '@/lib/api/types/common';
import { orderRef } from '@/lib/orderNumber';
import { useOpenSupportThread, useOrder, useSubscription, useSupportThreads } from '@/lib/query/hooks';
import { planDays } from '@/lib/support';
import { colors } from '@/lib/theme';
import { cn, formatShortDate } from '@/lib/utils';

/**
 * Start a conversation with the team.
 *   /support/new                              general help (pick a topic)
 *   /support/new?order=12                     about one of my orders
 *   /support/new?subscription=5&date=…        about my plan (optionally one day)
 * The server checks it is mine, and adds to an open conversation about the
 * same order / plan instead of starting a second one.
 */
export default function NewSupportScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ order?: string; subscription?: string; date?: string }>();
  const orderId = Number(params.order ?? 0) || 0;
  const subscriptionId = Number(params.subscription ?? 0) || 0;

  const { data: list } = useSupportThreads();
  const { data: order } = useOrder(orderId ? orderId : undefined);
  const { data: plan } = useSubscription(subscriptionId ? subscriptionId : undefined);
  const open = useOpenSupportThread();

  const [category, setCategory] = useState('general');
  const [subject, setSubject] = useState('');
  const [day, setDay] = useState<string | null>(params.date ?? null);
  const days = useMemo(() => (plan ? planDays(plan.start_date, plan.end_date) : []), [plan]);

  const about = orderId
    ? t('support.about.order', { number: order ? orderRef(order) : `#${orderId}` })
    : subscriptionId
      ? t('support.about.subscription', { number: plan?.order_number ?? plan?.plan?.name ?? `#${subscriptionId}` })
      : null;

  const send = async (draft: SupportDraft) => {
    try {
      const result = await open.mutateAsync(
        orderId
          ? { ...draft, subjectType: 'order', subjectId: orderId }
          : subscriptionId
            ? { ...draft, subjectType: 'subscription', subjectId: subscriptionId, deliveryDate: day ?? undefined }
            : { ...draft, category, subject },
      );
      toast.success(result.existing ? t('support.addedToOpen') : t('support.sent'));
      router.replace({ pathname: '/support/[id]', params: { id: String(result.thread.id) } });
    } catch (e) {
      toast.error(isApiError(e) ? e.message : t('support.error'));
      throw e;
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('support.newTitle')} />
      <OfflineBanner />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 16 }} keyboardShouldPersistTaps="handled">
          <Text className="text-sm text-text-muted">{t('support.newSubtitle')}</Text>

          {about ? (
            <View className="rounded-2xl bg-brand-50 px-4 py-3" testID="support-about">
              <Text className="text-sm font-bold text-brand-700">{about}</Text>
            </View>
          ) : (
            <View className="gap-2">
              <Text className="text-sm font-semibold text-text-primary">{t('support.topic')}</Text>
              <View className="flex-row flex-wrap gap-2">
                {(list?.categories ?? []).map((c) => (
                  <Chip key={c} label={t(`support.categories.${c}`, { defaultValue: c })} active={category === c} onPress={() => setCategory(c)} />
                ))}
              </View>
              <Text className="text-xs text-text-muted">{t('support.orderTip')}</Text>
              <Text className="mt-2 text-sm font-semibold text-text-primary">{t('support.subjectLabel')}</Text>
              <TextInput
                value={subject}
                onChangeText={setSubject}
                maxLength={120}
                placeholder={t('support.subjectPlaceholder')}
                placeholderTextColor={colors.text.muted}
                className="min-h-12 rounded-2xl border border-border bg-surface px-4 py-3 text-base text-text-primary"
              />
            </View>
          )}

          {subscriptionId > 0 && days.length > 0 ? (
            <View className="gap-2">
              <Text className="text-sm font-semibold text-text-primary">{t('support.dayLabel')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <Chip label={t('support.wholePlan')} active={day === null} onPress={() => setDay(null)} />
                {days.map((d) => (
                  <Chip key={d} label={formatShortDate(d)} active={day === d} onPress={() => setDay(d)} />
                ))}
              </ScrollView>
              <Text className="text-xs text-text-muted">{t('support.dayHint')}</Text>
            </View>
          ) : null}

          <View className="gap-2">
            <Text className="text-sm font-semibold text-text-primary">{t('support.messageLabel')}</Text>
            <SupportComposer
              docked={false}
              onSend={send}
              maxFiles={SUPPORT_MAX_FILES}
              maxKilobytes={SUPPORT_MAX_KILOBYTES}
              maxLength={SUPPORT_MAX_LENGTH}
              placeholder={t('support.messagePlaceholder')}
            />
          </View>
          <Text className="text-xs text-text-muted">{t('support.replyTime')}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      onPress={onPress}
      className={cn('rounded-full border px-3.5 py-2', active ? 'border-brand-500 bg-brand-50' : 'border-border bg-surface')}
    >
      <Text className={cn('text-sm font-semibold', active ? 'text-brand-700' : 'text-text-primary')}>{label}</Text>
    </Pressable>
  );
}

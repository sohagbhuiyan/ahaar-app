import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { Badge, Card } from '@/components/ui';
import type { Delivery, Subscription } from '@/lib/api/types/subscription';
import { useFormatters } from '@/lib/i18n/format';
import {
  pickSubscriptionHint,
  subscriptionProgress,
  type SubscriptionHint,
} from '@/lib/subscriptionProgress';

interface Props {
  subscription: Subscription;
  /** This subscription's deliveries (the cached list Home already holds). */
  deliveries: Delivery[] | undefined;
  /** Today's meals, in time-of-day order. */
  todaysMeals: Delivery[];
  today: string;
  /** Opens the subscription screen. */
  onOpen: () => void;
  /** Opens today's deliveries. */
  onOpenToday: () => void;
  className?: string;
}

/**
 * Home's top card for a running (active or paused) plan — compact on purpose:
 * plan name, day X of Y with a bar, meals delivered, the next delivery and one
 * contextual hint. The whole card opens the subscription; today's meals sit
 * folded inside it, a tap away, instead of taking a card of their own.
 */
export function SubscriptionProgressCard({
  subscription,
  deliveries,
  todaysMeals,
  today,
  onOpen,
  onOpenToday,
  className,
}: Props) {
  const { t } = useTranslation();
  const { formatDate, formatTime } = useFormatters();
  const [showToday, setShowToday] = useState(false);

  const progress = subscriptionProgress(subscription, deliveries, today);
  const hint = pickSubscriptionHint({ subscription, progress, deliveries, today });
  const next = progress.nextDelivery;
  const percent = progress.totalDays > 0 ? (progress.day / progress.totalDays) * 100 : 0;

  const nextLine = next
    ? t(next.delivery_date === today ? 'home.subscriptionCard.nextToday' : 'home.subscriptionCard.next', {
        meal: next.slot?.name ?? t('home.today.mealFallback'),
        date: formatDate(next.delivery_date, { weekday: 'short', day: 'numeric', month: 'short' }),
      })
    : t('home.subscriptionCard.noUpcoming');

  return (
    <Card className={className}>
      <Pressable
        testID="subscription-progress-card"
        accessibilityRole="button"
        accessibilityLabel={t('home.subscriptionCard.open', {
          plan: subscription.plan?.name ?? t('home.subscription.title'),
        })}
        onPress={onOpen}
        className="p-4 active:opacity-80"
      >
        <View className="flex-row items-center justify-between gap-3">
          <Text numberOfLines={1} className="flex-1 text-base font-bold text-text-primary">
            {subscription.plan?.name ?? t('home.subscription.title')}
          </Text>
          {subscription.status === 'paused' ? (
            <Badge label={t('common.status.paused')} variant="warning" />
          ) : (
            <Text className="text-xs font-semibold text-text-secondary">
              {t('home.subscriptionCard.dayOf', { day: progress.day, total: progress.totalDays })}
            </Text>
          )}
        </View>

        <View className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
          <View className="h-full rounded-full bg-brand-500" style={{ width: `${percent}%` }} />
        </View>

        <View className="mt-2 flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <Text className="text-xs text-text-secondary" numberOfLines={1}>
            {nextLine}
          </Text>
          {progress.mealsTotal !== null ? (
            <Text className="text-xs text-text-muted">
              {t('home.subscriptionCard.meals', {
                delivered: progress.mealsDelivered ?? 0,
                total: progress.mealsTotal,
              })}
            </Text>
          ) : null}
        </View>

        {hint ? (
          <View testID="subscription-hint" className="mt-3 rounded-xl bg-brand-50 px-3 py-2">
            <Text className="text-xs font-semibold text-brand-700">
              {hintText(hint, t, formatTime)}
            </Text>
          </View>
        ) : null}
      </Pressable>

      {todaysMeals.length > 0 ? (
        <View className="border-t border-border px-4 py-2.5">
          <View className="flex-row items-center justify-between">
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showToday }}
              onPress={() => setShowToday((open) => !open)}
              hitSlop={8}
            >
              <Text className="text-sm font-semibold text-text-primary">
                {t('home.subscriptionCard.todaysMeals', { count: todaysMeals.length })}{' '}
                <Text className="text-brand-500">{showToday ? '–' : '+'}</Text>
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onOpenToday} hitSlop={8}>
              <Text className="text-sm font-bold text-brand-500">{t('home.subscriptionCard.seeToday')}</Text>
            </Pressable>
          </View>

          {showToday ? (
            <View className="mt-2 gap-1.5">
              {todaysMeals.map((meal) => (
                <Text key={meal.id} numberOfLines={1} className="text-xs text-text-secondary">
                  <Text className="font-semibold text-text-muted">
                    {meal.slot?.name ?? t('home.today.mealFallback')}
                    {' · '}
                  </Text>
                  {(meal.items ?? [])
                    .filter((item) => !item.is_addon)
                    .map((item) => item.menu_item?.name ?? t('home.today.itemFallback', { id: item.id }))
                    .join(', ')}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

function hintText(
  hint: NonNullable<SubscriptionHint>,
  t: TFunction,
  formatTime: (value: string) => string,
): string {
  switch (hint.kind) {
    case 'paused':
      return t('home.subscriptionCard.hint.paused');
    case 'renewSoon':
      return hint.daysLeft === 0
        ? t('home.subscriptionCard.hint.renewToday')
        : t('home.subscriptionCard.hint.renewSoon', { count: hint.daysLeft });
    case 'changeTomorrow':
      return t('home.subscriptionCard.hint.changeTomorrow', { time: formatTime(hint.cutoffAt) });
    case 'swapAvailable':
      return t('home.subscriptionCard.hint.swapAvailable');
  }
}

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { toast } from 'sonner-native';

import { Button, EmptyState, ErrorState, InlineError, Sheet, SkeletonText } from '@/components/ui';
import { formatCutoff } from '@/lib/deliveries';
import { swapError, useBoxChangeOptions, useChangeBox } from '@/lib/query/hooks';
import { cn, formatShortDate } from '@/lib/utils';

import { AllergenLine } from './AllergenLine';
import { FoodImage } from './FoodImage';

/**
 * Another box for one meal, from what the kitchen cooks for it on that day.
 *
 * Unlike a swap no other day changes, and it can be done again until the
 * cutoff. Which boxes there are is the server's answer.
 */
export function ChangeMealSheet({
  deliveryId,
  onClose,
}: {
  deliveryId: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { data: options, isLoading, isError, error, refetch } = useBoxChangeOptions(deliveryId);
  const change = useChangeBox();
  const [picked, setPicked] = useState<number | null>(null);

  const chosen = picked ?? options?.box_id ?? null;
  const until = formatCutoff(options?.cutoff_at);

  const save = () => {
    const box = options?.boxes.find((b) => b.id === chosen);
    if (!options || !box) return;
    change.mutate(
      { deliveryId, packageId: box.id },
      {
        onSuccess: () => {
          toast.success(
            t('account.changeMeal.done', {
              box: box.name,
              date: formatShortDate(options.delivery_date),
            }),
          );
          onClose();
        },
        onError: (e) => toast.error(swapError(e).message),
      },
    );
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('account.changeMeal.title')}
      description={
        options
          ? t('account.changeMeal.body', {
              when: [formatShortDate(options.delivery_date), options.slot_name]
                .filter(Boolean)
                .join(' · '),
            })
          : undefined
      }
      footer={
        options?.can_change ? (
          <Button
            testID="change-meal-save"
            label={t('account.changeMeal.save')}
            loading={change.isPending}
            disabled={chosen === options.box_id}
            onPress={save}
          />
        ) : undefined
      }
    >
      {isLoading ? (
        <SkeletonText lines={6} />
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !options?.can_change ? (
        <EmptyState
          title={t('account.changeMeal.nothing')}
          description={options?.blocked_message ?? undefined}
        />
      ) : (
        <View className="gap-3 pb-2">
          {change.isError ? <InlineError error={change.error} /> : null}
          {options.boxes.map((box) => {
            const selected = box.id === chosen;
            const dishes = box.items
              .map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.name}` : i.name))
              .join(', ');
            return (
              <Pressable
                key={box.id}
                testID={`change-to-${box.id}`}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${box.name}: ${dishes}`}
                onPress={() => setPicked(box.id)}
                className={cn(
                  'flex-row items-center gap-3 rounded-2xl border-2 p-3',
                  selected ? 'border-brand-500 bg-brand-50' : 'border-border bg-surface',
                )}
              >
                <FoodImage
                  uri={box.image_url}
                  glyph="🍱"
                  glyphSize="sm"
                  className="h-16 w-16 rounded-xl"
                />
                <View className="flex-1">
                  <Text className="text-sm font-bold text-text-primary">
                    {selected ? '✓ ' : ''}
                    {box.name}
                  </Text>
                  <Text className="mt-0.5 text-xs leading-5 text-text-secondary">{dishes}</Text>
                  <AllergenLine
                    allergens={box.allergens}
                    declared={box.allergens_declared}
                    className="mt-1"
                  />
                </View>
              </Pressable>
            );
          })}
          {options.hidden_count > 0 ? (
            <Text className="text-xs text-text-muted">
              {t('builder.inside.hidden', { count: options.hidden_count })}
            </Text>
          ) : null}
          {until ? (
            <Text className="text-xs text-text-muted">
              {t('account.changeMeal.until', { time: until })}
            </Text>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

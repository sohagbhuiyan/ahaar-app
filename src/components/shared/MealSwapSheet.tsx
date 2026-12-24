import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { toast } from 'sonner-native';

import { Button, EmptyState, ErrorState, InlineError, Sheet, SkeletonText } from '@/components/ui';
import type { SwapMeal, SwapTarget } from '@/lib/api/types/swap';
import { swapError, useApplyMealSwap, useSwapOptions } from '@/lib/query/hooks';
import { formatShortDate } from '@/lib/utils';

import { FoodImage } from './FoodImage';

interface Props {
  open: boolean;
  onClose: () => void;
  deliveryId: number;
  subscriptionId: number;
}

/**
 * Swapping a whole meal with another day.
 *
 * The two boxes trade places, and that is what this sheet has to get across:
 * picking Thursday does not add Thursday's box to today, Thursday gets today's.
 * So choosing a day first shows both days as they will be, and only then swaps.
 * It can be done once per meal, which is said before confirming.
 *
 * Which days qualify, and why others do not, is the server's answer.
 */
export function MealSwapSheet({ open, onClose, deliveryId, subscriptionId }: Props) {
  const { t } = useTranslation();
  const { data: options, isLoading, isError, error, refetch } = useSwapOptions(
    open ? deliveryId : undefined,
  );
  const applySwap = useApplyMealSwap(subscriptionId);
  const [picked, setPicked] = useState<SwapTarget | null>(null);

  const close = () => {
    setPicked(null);
    applySwap.reset();
    onClose();
  };

  const confirm = () => {
    if (!options || !picked) return;
    applySwap.mutate(
      { from_delivery_id: options.delivery_id, to_delivery_id: picked.delivery_id },
      {
        onSuccess: () => {
          toast.success(
            t('account.swap.success', {
              box: mealLabel(picked),
              date: formatShortDate(options.delivery_date),
            }),
          );
          close();
        },
        onError: (e) => toast.error(swapError(e).message),
      },
    );
  };

  const eligible = options?.targets.filter((target) => target.eligible) ?? [];
  const blocked = options?.targets.filter((target) => !target.eligible) ?? [];

  return (
    <Sheet
      open={open}
      onClose={close}
      title={t('account.swap.title')}
      description={t('account.swap.description')}
      footer={
        picked ? (
          <View className="gap-2">
            <Button
              testID="swap-confirm"
              label={t('account.swap.confirm')}
              loading={applySwap.isPending}
              onPress={confirm}
            />
            <Button
              label={t('account.swap.otherDay')}
              variant="ghost"
              size="sm"
              disabled={applySwap.isPending}
              onPress={() => {
                applySwap.reset();
                setPicked(null);
              }}
            />
          </View>
        ) : undefined
      }
    >
      {isLoading ? (
        <SkeletonText lines={6} />
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !options ? null : !options.can_swap || eligible.length === 0 ? (
        <View className="pb-2">
          <EmptyState
            title={t('account.swap.nothingTitle')}
            description={options.blocked_message ?? t('account.swap.nothingBody')}
          />
          <Blocked targets={blocked} />
        </View>
      ) : picked ? (
        <View className="gap-3 pb-2">
          {applySwap.isError ? <InlineError error={applySwap.error} /> : null}
          <After date={options.delivery_date} meal={picked} />
          <After date={picked.delivery_date} meal={options} />
          <Text className="text-xs leading-5 text-text-secondary">{t('account.swap.once')}</Text>
        </View>
      ) : (
        <View className="gap-3 pb-2">
          <View className="rounded-2xl bg-surface-muted p-4">
            <Text className="text-xs font-semibold text-text-muted">
              {t('account.swap.now', { date: formatShortDate(options.delivery_date) })}
            </Text>
            <MealSummary meal={options} />
          </View>

          <Text className="text-sm font-bold text-text-primary">{t('account.swap.pick')}</Text>
          {eligible.map((target) => (
            <Pressable
              key={target.delivery_id}
              testID={`swap-target-${target.delivery_id}`}
              accessibilityRole="button"
              accessibilityLabel={`${formatShortDate(target.delivery_date)}: ${mealLabel(target)}`}
              onPress={() => setPicked(target)}
              className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface p-3 active:bg-surface-muted"
            >
              <FoodImage
                uri={target.box?.image_url}
                glyph="🍱"
                glyphSize="sm"
                className="h-14 w-14 rounded-xl"
              />
              <View className="flex-1">
                <Text className="text-xs font-semibold text-brand-700">
                  {formatShortDate(target.delivery_date)}
                </Text>
                <MealSummary meal={target} />
              </View>
            </Pressable>
          ))}
          <Blocked targets={blocked} />
        </View>
      )}
    </Sheet>
  );
}

const dishList = (meal: SwapMeal) =>
  meal.dishes.map((d) => (d.quantity > 1 ? `${d.quantity} × ${d.name}` : d.name)).join(', ');

/** The box's name, or the dishes of an older meal without one. */
const mealLabel = (meal: SwapMeal) => meal.box?.name ?? dishList(meal);

function MealSummary({ meal }: { meal: SwapMeal }) {
  return (
    <>
      <Text className="mt-0.5 text-sm font-bold text-text-primary">{mealLabel(meal)}</Text>
      {meal.box ? (
        <Text className="mt-0.5 text-xs leading-5 text-text-secondary">{dishList(meal)}</Text>
      ) : null}
    </>
  );
}

/** A day as it will be once swapped. */
function After({ date, meal }: { date: string; meal: SwapMeal }) {
  const { t } = useTranslation();
  return (
    <View className="rounded-2xl border border-brand-500 bg-brand-50 p-4">
      <Text className="text-xs font-semibold text-brand-700">
        {t('account.swap.willGet', { date: formatShortDate(date) })}
      </Text>
      <MealSummary meal={meal} />
    </View>
  );
}

function Blocked({ targets }: { targets: SwapTarget[] }) {
  const { t } = useTranslation();
  if (targets.length === 0) return null;
  return (
    <View className="mt-1 gap-1">
      <Text className="text-xs font-semibold text-text-muted">{t('account.swap.cantTradeWith')}</Text>
      {targets.map((target) => (
        <Text key={target.delivery_id} className="text-xs leading-5 text-text-muted">
          {formatShortDate(target.delivery_date)} · {mealLabel(target)}
          {target.message ? ` — ${target.message}` : ''}
        </Text>
      ))}
    </View>
  );
}

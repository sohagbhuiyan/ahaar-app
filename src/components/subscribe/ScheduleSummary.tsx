import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { FoodImage } from '@/components/shared/FoodImage';
import { Button } from '@/components/ui';
import type { BuilderBoxes } from '@/lib/api/types/builder';
import { formatDayHeading } from '@/lib/deliveries';
import { expandSchedule, PATTERN_DAYS, type BoxChoices } from '@/lib/subscriptionBuilder';
import { cn } from '@/lib/utils';

import { BoxDetails, type OpenBox } from './BoxDetails';

interface Props {
  menu: BuilderBoxes;
  dates: string[];
  resolved: BoxChoices;
}

/**
 * Every delivery day with its boxes and the dishes in them. A tap on a box
 * opens it. The days that repeat the chosen ones stay folded away until asked for.
 */
export function ScheduleSummary({ menu, dates, resolved }: Props) {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState(false);
  const [inside, setInside] = useState<OpenBox | null>(null);

  const schedule = expandSchedule(
    dates,
    menu.meals.map((meal) => meal.id),
    resolved,
  );
  const visible = showAll ? schedule : schedule.slice(0, PATTERN_DAYS);
  const hidden = schedule.length - visible.length;
  const boxById = new Map(menu.boxes.map((box) => [box.id, box]));
  const mealName = (id: number) => menu.meals.find((meal) => meal.id === id)?.name ?? '';

  return (
    <View className="px-4 py-2">
      {visible.map((day, index) => (
        <View
          key={day.date}
          testID={`schedule-${day.date}`}
          className={cn('py-3', index > 0 && 'border-t border-border')}
        >
          <View className="flex-row flex-wrap items-center justify-between gap-x-2">
            <Text className="text-sm font-bold text-text-primary">
              {formatDayHeading(day.date)}
            </Text>
            {day.isRepeat ? (
              <Text className="text-xs font-semibold text-brand-700">
                {t('builder.review.sameAsDay', { day: day.day })}
              </Text>
            ) : null}
          </View>
          {day.meals.map(({ slotId, boxId }) => {
            const box = boxId === null ? undefined : boxById.get(boxId);
            const title = (
              <Text className="text-sm text-text-primary">
                <Text className="text-text-muted">{mealName(slotId)}</Text>
                {box ? `  ${box.name}` : ''}
              </Text>
            );
            if (!box) {
              return (
                <View key={slotId} className="mt-1.5">
                  {title}
                </View>
              );
            }
            return (
              <Pressable
                key={slotId}
                testID={`inside-${day.date}-${slotId}`}
                accessibilityRole="button"
                accessibilityLabel={`${mealName(slotId)}. ${t('builder.inside.openLabel', { box: box.name })}`}
                onPress={() =>
                  setInside({ box, when: `${formatDayHeading(day.date)} · ${mealName(slotId)}` })
                }
                className="-mx-2 mt-1 rounded-xl px-2 py-1.5 active:bg-surface-muted"
              >
                {title}
                <View className="mt-1.5 flex-row gap-1.5">
                  {box.items.slice(0, 5).map((item) => (
                    <FoodImage
                      key={item.menu_item_id}
                      uri={item.image_url}
                      glyphSize="sm"
                      className="h-10 w-10 rounded-lg"
                    />
                  ))}
                </View>
                <Text className="mt-1 text-xs leading-5 text-text-muted">
                  {box.items
                    .map((item) =>
                      item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name,
                    )
                    .join(', ')}
                </Text>
                <Text className="text-xs font-semibold text-brand-700">
                  {t('builder.inside.open')}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
      {hidden > 0 ? (
        <Button
          testID="schedule-show-all"
          label={t('builder.review.showAll', { count: hidden })}
          variant="ghost"
          size="sm"
          onPress={() => setShowAll(true)}
        />
      ) : null}
      <BoxDetails open={inside} onClose={() => setInside(null)} />
    </View>
  );
}

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { Button, Sheet } from '@/components/ui';
import type { Address } from '@/lib/api/types/catalog';
import { slotWindow, type SlotLike } from '@/lib/slots';

import { AddressPicker, formatAddress } from './AddressPicker';

interface Props {
  meals: (SlotLike & { id: number })[];
  addresses: Address[];
  /** Where everything goes, unless a meal has an address of its own. */
  mainId: number | null | undefined;
  /** Meal id → its own address. */
  own: Record<number, number | null | undefined>;
  /** Null: with the rest again. */
  onChange: (mealId: number, addressId: number | null) => void;
  /** Write a new address for this meal. */
  onAdd: (mealId: number) => void;
  className?: string;
}

/**
 * Sends one meal of the day somewhere else (lunch to work, dinner home), when
 * buying or renewing. Nothing to choose with one meal, or before an address is saved.
 */
export function MealAddressPicker({ meals, addresses, mainId, own, onChange, onAdd, className }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<number | null>(null);
  const openMeal = meals.find((meal) => meal.id === open);

  if (meals.length < 2 || addresses.length === 0) return null;

  return (
    <View className={className}>
      <Text className="text-sm font-bold text-text-primary">{t('builder.checkout.perMeal')}</Text>
      <Text className="mb-2 mt-0.5 text-xs text-text-muted">{t('builder.checkout.perMealHint')}</Text>
      <View className="overflow-hidden rounded-2xl border border-border">
        {meals.map((meal, index) => {
          const address = addresses.find((a) => a.id === own[meal.id] && a.id !== mainId);
          return (
            <Pressable
              key={meal.id}
              testID={`meal-address-${meal.id}`}
              accessibilityRole="button"
              onPress={() => setOpen(meal.id)}
              className={`min-h-14 flex-row items-center gap-3 bg-surface px-4 py-3 active:bg-surface-muted ${index > 0 ? 'border-t border-border' : ''}`}
            >
              <View className="flex-1">
                <Text className="text-sm font-semibold text-text-primary">
                  {meal.name}
                  <Text className="text-xs font-normal text-text-muted">
                    {'  '}
                    {slotWindow(meal)}
                  </Text>
                </Text>
                <Text numberOfLines={1} className="mt-0.5 text-xs text-text-secondary">
                  {address ? (address.label ?? formatAddress(address)) : t('builder.checkout.sameAddress')}
                </Text>
              </View>
              <Text className="text-xs font-bold text-brand-700">{t('builder.checkout.changeAddress')}</Text>
            </Pressable>
          );
        })}
      </View>

      <Sheet
        open={openMeal !== undefined}
        onClose={() => setOpen(null)}
        title={t('builder.checkout.mealAddressTitle', { meal: openMeal?.name ?? '' })}
      >
        {openMeal ? (
          <View className="gap-3 pb-2">
            <Button
              testID="same-address"
              label={t('builder.checkout.useSameAddress')}
              variant="secondary"
              onPress={() => {
                onChange(openMeal.id, null);
                setOpen(null);
              }}
            />
            <AddressPicker
              addresses={addresses}
              value={own[openMeal.id] ?? mainId ?? null}
              onChange={(id) => {
                onChange(openMeal.id, id);
                setOpen(null);
              }}
              onAdd={() => {
                setOpen(null);
                onAdd(openMeal.id);
              }}
            />
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

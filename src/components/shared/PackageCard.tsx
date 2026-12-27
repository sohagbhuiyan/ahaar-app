import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { Badge, Button, Card } from '@/components/ui';
import type { FoodPackage } from '@/lib/api/types/package';
import { cn, formatMoney } from '@/lib/utils';

import { AllergenLine } from './AllergenLine';
import { FoodImage } from './FoodImage';

/** Enough to list a whole box; a bigger one says how many more. */
const MAX_DISHES = 6;

interface Props {
  pkg: FoodPackage;
  onPress?: (pkg: FoodPackage) => void;
  /** Adds the box straight to the basket. Omit for a read-only card; never offered on a box that is coming soon. */
  onAdd?: (pkg: FoodPackage) => void;
  /** The admin has switched meal box ordering off. */
  addOff?: boolean;
  className?: string;
}

/**
 * One bundle, as a storefront card — the mobile counterpart of the website's
 * `PackageCard`.
 *
 * Leads with what is inside. A bundle's name ("Chicken Meal Box") does not say
 * what arrives, and the saving against the same dishes bought separately is the
 * reason to choose one, so both are on the card rather than a tap away.
 */
function PackageCardComponent({ pkg, onPress, onAdd, addOff = false, className }: Props) {
  const { t } = useTranslation();
  const alaCarte = pkg.a_la_carte_price ?? 0;
  // Only a real saving earns a badge. A box sized for several people can
  // legitimately cost more than one portion of each dish.
  const saving = !pkg.coming_soon && alaCarte > pkg.price ? alaCarte - pkg.price : 0;
  const contents = pkg.items ?? [];

  return (
    <Card onPress={onPress ? () => onPress(pkg) : undefined} className={cn(className)}>
      <FoodImage
        uri={pkg.image_url}
        label={pkg.name}
        glyph="🍱"
        glyphSize="lg"
        follow className="aspect-square w-full"
      />

      <View className="p-4">
        <View className="flex-row items-start justify-between gap-2">
          <View className="flex-1">
            <Text numberOfLines={2} className="text-base font-bold text-text-primary">
              {pkg.name}
            </Text>
            <Text className="mt-0.5 text-[11px] font-semibold uppercase text-text-muted">
              {t('catalog.package.mealBoxCount', {
                items: t('common.units.item', { count: contents.length }),
              })}
            </Text>
          </View>

          {pkg.coming_soon ? (
            <Badge
              testID={`package-coming-soon-${pkg.id}`}
              label={t('catalog.package.comingSoon')}
              variant="warning"
            />
          ) : saving > 0 ? (
            <Badge label={t('catalog.package.save', { amount: formatMoney(saving) })} variant="paid" />
          ) : null}
        </View>

        {contents.length > 0 ? (
          <View className="mt-2.5 gap-1">
            {contents.slice(0, MAX_DISHES).map((item) => (
              <View key={item.menu_item_id} className="flex-row items-center gap-2">
                <View className="h-1 w-1 rounded-full bg-brand-300" />
                <Text className="flex-1 text-xs leading-5 text-text-secondary">
                  {item.quantity > 1 ? (
                    <Text className="font-bold">{item.quantity}× </Text>
                  ) : null}
                  {item.name}
                </Text>
              </View>
            ))}
            {contents.length > MAX_DISHES ? (
              <Text className="ms-3 text-xs text-text-muted">
                {t('catalog.package.more', { count: contents.length - MAX_DISHES })}
              </Text>
            ) : null}
          </View>
        ) : null}

        <AllergenLine
          allergens={pkg.allergens}
          declared={pkg.allergens_declared}
          className="mt-2"
        />

        <View className="mt-3 flex-row flex-wrap items-end gap-x-2">
          <Text className="text-xl font-bold text-brand-700">
            {formatMoney(pkg.price)}
          </Text>
          {saving > 0 ? (
            <Text className="mb-0.5 text-xs text-text-muted line-through">
              {formatMoney(alaCarte)}
            </Text>
          ) : null}
        </View>

        {onAdd && !pkg.coming_soon ? (
          <Button
            testID={`package-add-${pkg.id}`}
            label={addOff ? t('ordering.order.asap.offShort') : t('catalog.addToOrder')}
            accessibilityLabel={`${addOff ? t('ordering.order.asap.offShort') : t('catalog.addToOrder')}: ${pkg.name}`}
            disabled={addOff}
            className="mt-3 h-11"
            onPress={() => onAdd(pkg)}
          />
        ) : null}
      </View>
    </Card>
  );
}

export const PackageCard = memo(PackageCardComponent);

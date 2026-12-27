import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import { AllergenLine, FoodImage, MediaGallery, OfflineBanner, OrderingBanner, ScreenHeader } from '@/components/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Separator,
  Skeleton,
  SkeletonText,
  Stepper,
} from '@/components/ui';
import { isNotFound } from '@/lib/api/types/common';
import { orderingState } from '@/lib/api/endpoints/ordering';
import { useOrderingStatus, usePackage } from '@/lib/query/hooks';
import { MAX_LINE_QUANTITY, useInstantOrderStore } from '@/lib/store';
import { formatMoney } from '@/lib/utils';

/**
 * One meal box, in full: what is in it, what it costs, and what the same dishes
 * would cost separately.
 *
 * Public — no session needed to read any of it. Adding to the basket is local,
 * and the sign-in ask waits until the order screen, where money changes hands.
 */
export default function PackageDetailScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data: pkg, isLoading, isError, error, refetch } = usePackage(id);
  const addPackage = useInstantOrderStore((s) => s.addPackage);

  const { off } = orderingState(useOrderingStatus().data, { dishes: false, boxes: true });

  const [qty, setQty] = useState(1);

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('catalog.package.title')} />
        <View className="gap-4 p-5">
          <Skeleton className="h-40 w-full" />
          <SkeletonText lines={5} />
        </View>
      </SafeAreaView>
    );
  }

  if (isError || !pkg) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('catalog.package.title')} />
        {isNotFound(error) ? (
          // Unpublished, or one of its dishes was — either way it is off the
          // shelf, which is not something "try again" can fix.
          <EmptyState
            title={t('catalog.package.notFoundTitle')}
            description={t('catalog.package.notFoundDescription')}
            actionLabel={t('catalog.package.browse')}
            onAction={() => router.replace('/packages')}
            className="flex-1 justify-center"
          />
        ) : (
          <ErrorState error={error} onRetry={refetch} className="flex-1 justify-center" />
        )}
      </SafeAreaView>
    );
  }

  const alaCarte = pkg.a_la_carte_price ?? 0;
  const saving = !pkg.coming_soon && alaCarte > pkg.price ? alaCarte - pkg.price : 0;
  const contents = pkg.items ?? [];

  const addToOrder = () => {
    addPackage(
      {
        package_id: pkg.id,
        name: pkg.name,
        unit_price: pkg.price,
        image_url: pkg.image_url,
        item_count: contents.length,
      },
      qty,
    );
    toast.success(t('catalog.package.addedToast', { name: pkg.name }));
    router.push('/order');
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScreenHeader title={pkg.name} subtitle={t('common.units.item', { count: contents.length })} />
      <OfflineBanner />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Edge to edge, and square like every catalogue picture. */}
        <MediaGallery
          images={pkg.gallery}
          video={pkg.video}
          label={pkg.name}
          thumbnailsInset={20}
          fallback={
            <FoodImage
              uri={pkg.image_url}
              label={pkg.name}
              glyph="🍱"
              glyphSize="lg"
              follow className="aspect-square w-full"
            />
          }
        />

        <View className="px-5 pt-5">
          <View className="flex-row items-end gap-2">
            <Text className="text-3xl font-bold text-text-primary">
              {formatMoney(pkg.price)}
            </Text>
            {pkg.coming_soon ? (
              <Badge label={t('catalog.package.comingSoon')} variant="warning" className="mb-1" />
            ) : saving > 0 ? (
              <>
                <Text className="mb-1 text-sm text-text-muted line-through">
                  {formatMoney(alaCarte)}
                </Text>
                <Badge
                  label={t('catalog.package.save', { amount: formatMoney(saving) })}
                  variant="paid"
                  className="mb-1"
                />
              </>
            ) : null}
          </View>

          {pkg.description ? (
            <Text className="mt-3 text-sm leading-5 text-text-secondary">
              {pkg.description}
            </Text>
          ) : null}
        </View>

        {/* What's inside */}
        {contents.length > 0 ? (
          <View className="mt-6 px-5">
            <Text className="mb-3 text-lg font-bold text-text-primary">
              {t('catalog.package.whatsInside')}
            </Text>

            <Card>
              <View className="p-5">
                {contents.map((item, index) => (
                  <View key={item.menu_item_id}>
                    {index > 0 ? <Separator className="my-3" /> : null}
                    <View className="flex-row items-center gap-3">
                      <FoodImage
                        uri={item.image_url}
                        glyphSize="sm"
                        className="h-12 w-12 rounded-xl"
                      />
                      <View className="flex-1">
                        <Text className="text-sm text-text-primary">{item.name}</Text>
                        {item.allergens.length > 0 ? (
                          <AllergenLine allergens={item.allergens} declared className="mt-0.5" />
                        ) : null}
                      </View>
                      {item.quantity > 1 ? (
                        <Text className="text-sm font-bold text-brand-500">
                          ×{item.quantity}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            </Card>

            <AllergenLine
              allergens={pkg.allergens}
              declared={pkg.allergens_declared}
              className="mt-3 text-xs"
            />
            <Text className="mt-2 text-xs text-text-muted">
              {t('catalog.package.boxNote')}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Purchase bar, or why there is none */}
      {pkg.coming_soon ? (
        <View testID="package-coming-soon" className="border-t border-border px-5 pb-6 pt-4">
          <Text className="text-center text-sm font-semibold text-text-secondary">
            {t('catalog.package.comingSoonNote')}
          </Text>
        </View>
      ) : (
        <View className="border-t border-border px-5 pb-6 pt-4">
          <OrderingBanner kinds={{ dishes: false, boxes: true }} className="mb-3" />
          <View className="mb-3 flex-row items-center justify-between">
            <Text className="text-sm font-semibold text-text-secondary">
              {t('catalog.package.boxes')}
            </Text>
            <Stepper
              value={qty}
              min={1}
              max={MAX_LINE_QUANTITY}
              label={t('catalog.quantityOf', { name: pkg.name })}
              onChange={setQty}
            />
          </View>

          <Button
            label={
              off
                ? t('ordering.order.asap.offShort')
                : t('catalog.package.addWithPrice', { price: formatMoney(pkg.price * qty) })
            }
            size="lg"
            disabled={off}
            onPress={addToOrder}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

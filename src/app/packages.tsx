import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  CartButton,
  FilterChips,
  OfflineBanner,
  OrderingBanner,
  PackageCard,
  ScreenHeader,
  SearchField,
} from '@/components/shared';
import { EmptyState, ErrorState, SkeletonCard, StaggerItem } from '@/components/ui';
import { useAddMealBox } from '@/lib/hooks/useAddMealBox';
import { orderingState } from '@/lib/api/endpoints/ordering';
import { useBuilderOptions, useOrderingStatus, usePackages } from '@/lib/query/hooks';
import { searchList } from '@/lib/search';

/**
 * The Meal Boxes on public sale: several dishes, one price, delivered today.
 * Boxes that are coming soon follow, to look at but not to order.
 * The same boxes can be part of a subscription, which is built on the Plans tab.
 *
 * Public: no session needed. Adding to the basket is local, and the sign-in ask
 * waits until the order screen.
 */
export default function PackagesScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const addMealBox = useAddMealBox();
  const { off } = orderingState(useOrderingStatus().data, { dishes: false, boxes: true });
  const { data: packages, isLoading, isFetching, isError, error, refetch } = usePackages();
  // Only for the names of the meals; without them there are simply no chips.
  const { data: options } = useBuilderOptions();
  const [term, setTerm] = useState('');
  const [mealId, setMealId] = useState<number | null>(null);

  const meals = (options?.meals ?? []).filter((meal) =>
    packages?.some((box) => box.slot_ids.includes(meal.id)),
  );
  const found = searchList(packages ?? [], term, (box) => ({
    name: box.name,
    more: [...box.items.map((dish) => dish.name), box.description],
  }));
  const shown = mealId === null ? found : found.filter((box) => box.slot_ids.includes(mealId));

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScreenHeader
        title={t('home.mealBoxes.title')}
        subtitle={t('home.mealBoxes.subtitle')}
        right={<CartButton />}
      />
      <OfflineBanner />

      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={isFetching && !isLoading} onRefresh={refetch} />
        }
      >
        <Text className="mb-4 text-sm text-text-secondary">{t('catalog.packages.intro')}</Text>
        <OrderingBanner kinds={{ dishes: false, boxes: true }} className="mb-4" />

        {isLoading ? (
          <View className="gap-4">
            <SkeletonCard />
            <SkeletonCard />
          </View>
        ) : isError ? (
          <ErrorState error={error} onRetry={refetch} retrying={isFetching} />
        ) : !packages || packages.length === 0 ? (
          <EmptyState
            title={t('catalog.packages.emptyTitle')}
            description={t('catalog.packages.emptyDescription')}
            actionLabel={t('catalog.plans.notReady.cta')}
            onAction={() => router.push('/(tabs)/foods')}
          />
        ) : (
          <View className="gap-4">
            <SearchField
              value={term}
              onChange={setTerm}
              placeholder={t('catalog.packages.searchPlaceholder')}
            />
            {meals.length > 1 ? (
              <FilterChips
                chips={[
                  { key: 'all', label: t('common.all'), active: mealId === null, onPress: () => setMealId(null) },
                  ...meals.map((meal) => ({
                    key: String(meal.id),
                    label: meal.name,
                    active: mealId === meal.id,
                    onPress: () => setMealId(meal.id),
                  })),
                ]}
              />
            ) : null}
            {shown.length === 0 ? (
              <EmptyState
                title={t('catalog.foods.noMatches')}
                description={
                  term.trim() ? t('catalog.foods.nothingMatches', { term: term.trim() }) : undefined
                }
                actionLabel={
                  found.length > 0
                    ? t('catalog.search.everywhere', { count: found.length })
                    : t('catalog.foods.clearFilters')
                }
                onAction={() => {
                  setMealId(null);
                  if (found.length === 0) setTerm('');
                }}
              />
            ) : null}
            {shown.map((pkg, index) => (
              <StaggerItem key={pkg.id} index={index}>
                <PackageCard
                  pkg={pkg}
                  onAdd={addMealBox}
                  addOff={off}
                  onPress={() =>
                    router.push({
                      pathname: '/package/[id]',
                      params: { id: String(pkg.id) },
                    })
                  }
                />
              </StaggerItem>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

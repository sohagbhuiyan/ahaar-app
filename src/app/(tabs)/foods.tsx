import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FilterChips, FoodCard, OfflineBanner, OrderingBanner, SearchField } from '@/components/shared';
import {
  Button,
  EmptyState,
  ErrorState,
  SkeletonCard,
  Stepper,
} from '@/components/ui';
import { orderingState } from '@/lib/api/endpoints/ordering';
import type { MenuItem } from '@/lib/api/types/catalog';
import { useFilteredFoods, useFoodCategories, useOrderingStatus, usePackages } from '@/lib/query/hooks';
import {
  useFilterStore,
  useHasActiveFilters,
  useInstantOrderCount,
  useInstantOrderStore,
  useInstantOrderTotal,
} from '@/lib/store';
import { colors } from '@/lib/theme';
import { formatMoney } from '@/lib/utils';

/**
 * The public catalogue.
 *
 * Browsable without an account — `GET /menu-items` is an unauthenticated read,
 * and adding to the basket is local. Authentication is only demanded at
 * checkout, by `/order`.
 *
 * ── Layout note ─────────────────────────────────────────────────────────────
 * The title and search stay above the list, so a search can be changed from any
 * point in it. Everything else above the rows (category chips, meal boxes) is the
 * list's `ListHeaderComponent` rather than a sibling of it. As siblings they competed
 * with the list for vertical space in the column, and the horizontal chip
 * `ScrollView` in particular has no intrinsic height to shrink to — which is
 * what left the catalogue rendering into zero height on some devices. Inside
 * the header they are laid out by the list, scroll away as the customer reads,
 * and can't squeeze the rows out of existence.
 */
export default function FoodsScreen() {
  const router = useRouter();
  const { t } = useTranslation();

  const searchTerm = useFilterStore((s) => s.searchTerm);
  const setSearchTerm = useFilterStore((s) => s.setSearchTerm);
  const categorySlug = useFilterStore((s) => s.categorySlug);
  const setCategory = useFilterStore((s) => s.setCategory);
  const addonsOnly = useFilterStore((s) => s.addonsOnly);
  const setAddonsOnly = useFilterStore((s) => s.setAddonsOnly);
  const reset = useFilterStore((s) => s.reset);
  const hasFilters = useHasActiveFilters();

  const lines = useInstantOrderStore((s) => s.lines);
  const addLine = useInstantOrderStore((s) => s.add);
  const setQuantity = useInstantOrderStore((s) => s.setQuantity);

  const { off } = orderingState(useOrderingStatus().data, { dishes: true, boxes: false });

  const {
    items,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
    foundElsewhere,
  } = useFilteredFoods();

  // Derived from the unfiltered catalogue, so picking one category never hides
  // the others — see `useFoodCategories`.
  const categories = useFoodCategories();
  const { data: packages } = usePackages();
  // The link counts what can be ordered; with only announced boxes it says so.
  const boxesOnSale = packages?.filter((pkg) => !pkg.coming_soon).length ?? 0;

  const quantityFor = (menuItemId: number) =>
    lines.find((l) => l.menu_item_id === menuItemId)?.quantity ?? 0;

  // Another search or category is another list: start it at its beginning.
  const listRef = useRef<FlashListRef<MenuItem>>(null);
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [searchTerm, categorySlug, addonsOnly]);

  // The keyboard takes half the screen while typing: leave the rest to the results.
  const searching = searchTerm.trim() !== '';

  /** Back to every category; what was typed stays. */
  const clearChips = () => {
    setCategory(null);
    setAddonsOnly(false);
  };

  const openItem = (item: MenuItem) => router.push(`/food/${item.id}`);

  const add = (item: MenuItem) =>
    addLine({
      menu_item_id: item.id,
      name: item.name,
      unit_price: item.base_price,
      image_url: item.image_url,
    });

  const listHeader = (
    <View className="pb-1">
      <OrderingBanner kinds={{ dishes: true, boxes: false }} className="mb-3" />
      {searching ? null : (
        <Text className="pb-3 text-sm text-text-secondary">{t('catalog.foods.subtitle')}</Text>
      )}

      <FilterChips
        className="pb-3"
        chips={[
          { key: 'all', label: t('common.all'), active: !addonsOnly && !categorySlug, onPress: clearChips },
          ...categories.map(({ slug, name }) => ({
            key: slug,
            label: name,
            active: categorySlug === slug,
            onPress: () => setCategory(slug),
          })),
          {
            key: 'addons',
            label: t('catalog.foods.addons'),
            active: addonsOnly,
            onPress: () => setAddonsOnly(!addonsOnly),
          },
        ]}
      />

      {hasFilters && items.length > 0 ? (
        <Text accessibilityLiveRegion="polite" className="pb-3 text-xs text-text-muted">
          {t('catalog.search.results', { count: items.length })}
        </Text>
      ) : null}

      {/* Meal boxes are a different product from a dish — a fixed bundle at one
          price — so they get a route out rather than a chip that would imply
          they filter this same list. */}
      {!searching && packages && packages.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            boxesOnSale > 0
              ? t('catalog.foods.browseMealBoxes', { count: boxesOnSale })
              : `${t('home.mealBoxes.title')}: ${t('catalog.package.comingSoon')}`
          }
          onPress={() => router.push('/packages')}
          className="mb-3 flex-row items-center gap-3 rounded-2xl border border-border bg-surface-secondary px-4 py-3 active:opacity-80"
        >
          <Text className="text-2xl">🍱</Text>
          <View className="flex-1">
            <Text className="text-sm font-bold text-text-primary">
              {t('home.mealBoxes.title')}
            </Text>
            <Text className="text-xs text-text-muted">
              {boxesOnSale > 0
                ? t('catalog.foods.mealBoxesCount', { count: boxesOnSale })
                : t('catalog.package.comingSoon')}
            </Text>
          </View>
          <Text className="text-lg text-text-muted">{I18nManager.isRTL ? '‹' : '›'}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['top', 'left', 'right']}>
      <OfflineBanner />

      <View className="px-5 pb-3 pt-2">
        <Text className="mb-3 text-2xl font-bold text-text-primary">
          {t('catalog.foods.title')}
        </Text>
        <SearchField
          value={searchTerm}
          onChange={setSearchTerm}
          placeholder={t('catalog.foods.searchPlaceholder')}
        />
      </View>

      <View className="flex-1">
        {isLoading ? (
          <View className="gap-3 px-5 pt-6">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </View>
        ) : isError ? (
          <ErrorState
            error={error}
            onRetry={refetch}
            retrying={isFetching}
            className="flex-1 justify-center"
          />
        ) : (
          <FlashList
            ref={listRef}
            data={items}
            // On by default: it holds on to a row, and so opens a new list halfway.
            maintainVisibleContentPosition={{ disabled: true }}
            keyExtractor={(item) => String(item.id)}
            // FlashList v2 measures rows itself — `estimatedItemSize` was removed
            // in 2.0 and passing it is now a type error.
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 140 }}
            ListHeaderComponent={listHeader}
            ItemSeparatorComponent={() => <View className="h-3" />}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={
              <RefreshControl refreshing={isFetching && !isLoading} onRefresh={refetch} />
            }
            ListEmptyComponent={
              <EmptyState
                title={hasFilters ? t('catalog.foods.noMatches') : t('catalog.foods.emptyTitle')}
                description={
                  searchTerm
                    ? t('catalog.foods.nothingMatches', { term: searchTerm })
                    : hasFilters
                      ? t('catalog.foods.tryCategory')
                      : t('catalog.foods.emptyDescription')
                }
                actionLabel={
                  foundElsewhere > 0
                    ? t('catalog.search.everywhere', { count: foundElsewhere })
                    : hasFilters
                      ? t('catalog.foods.clearFilters')
                      : undefined
                }
                onAction={foundElsewhere > 0 ? clearChips : hasFilters ? reset : undefined}
              />
            }
            renderItem={({ item }) => {
              const quantity = quantityFor(item.id);

              return (
                <FoodCard
                  item={item}
                  onPress={openItem}
                  layout="row"
                  action={
                    quantity > 0 ? (
                      <Stepper
                        size="sm"
                        value={quantity}
                        min={1}
                        label={t('catalog.quantityOf', { name: item.name })}
                        onChange={(next) => setQuantity(item.id, next)}
                      />
                    ) : (
                      <Button
                        label={off ? t('ordering.order.asap.offShort') : t('common.actions.add')}
                        disabled={off}
                        size="sm"
                        variant="secondary"
                        fullWidth={false}
                        onPress={() => add(item)}
                      />
                    )
                  }
                />
              );
            }}
          />
        )}
      </View>

      <BasketBar onPress={() => router.push('/order')} />
    </SafeAreaView>
  );
}

/**
 * Floating basket summary.
 *
 * Sits above the tab bar and only appears once something is in it, so the
 * catalogue is uncluttered until there is an order to complete.
 */
function BasketBar({ onPress }: { onPress: () => void }) {
  // Both kinds of line. The shared selectors own this sum so the bar, the tab
  // badge and the order screen's total can never disagree — counting only
  // `lines` here hid a basket that held nothing but meal boxes, and the
  // customer had no route to the order screen at all.
  const { t } = useTranslation();
  const count = useInstantOrderCount();
  const total = useInstantOrderTotal();

  if (count === 0) return null;

  return (
    <View className="absolute inset-x-4 bottom-[76px]">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('catalog.basket.a11y', {
          items: t('common.units.item', { count }),
          total: formatMoney(total),
        })}
        onPress={onPress}
        className="flex-row items-center justify-between rounded-2xl bg-brand-500 px-5 py-3.5 active:opacity-90"
        style={{
          shadowColor: colors.brand[500],
          shadowOpacity: 0.3,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 6 },
          elevation: 8,
        }}
      >
        <View className="flex-row items-center gap-2">
          <View className="h-6 min-w-6 items-center justify-center rounded-full bg-white/25 px-1.5">
            <Text className="text-xs font-bold text-text-inverse">{count}</Text>
          </View>
          <Text className="text-sm font-bold text-text-inverse">{t('catalog.basket.view')}</Text>
        </View>

        <Text className="text-sm font-bold text-text-inverse">
          {formatMoney(total)}
        </Text>
      </Pressable>
    </View>
  );
}

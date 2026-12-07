import { useState } from 'react';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OfflineBanner, OrderCard, ScreenHeader } from '@/components/shared';
import { AccountStandingNotice } from '@/components/shared/DuesNotice';
import { Button, EmptyState, ErrorState, LoadMore, SkeletonCard } from '@/components/ui';
import type { Order, OrderStatus } from '@/lib/api/types/order';
import { isPayable, paymentResultHref } from '@/lib/payments';
import { useDeliverySlotMap, useFilteredOrders, useIsSignedIn, useOpenCheckout } from '@/lib/query/hooks';

/** `undefined` = every order. Mirrors `OrderFilters.status`. */
/** `label` is a translation key, resolved at render time. */
const FILTERS: { label: string; value: OrderStatus | undefined }[] = [
  { label: 'common.all', value: undefined },
  { label: 'common.status.unpaid', value: 'pending' },
  { label: 'common.status.confirmed', value: 'confirmed' },
  { label: 'common.status.delivered', value: 'delivered' },
  { label: 'common.status.cancelled', value: 'cancelled' },
];

/**
 * Order history — every extra, guest and instant order.
 *
 * Subscriptions are not here: they are a different resource (`/subscriptions`)
 * with their own screen. What this list is *for* is the one-off spend, and the
 * job it most has to do is surface an order the customer started and never
 * paid for — hence "Pay now" inline rather than one tap deeper.
 */
export default function OrdersScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const openCheckout = useOpenCheckout();
  const payNow = async (url: string) => {
    const paymentId = await openCheckout(url);
    if (paymentId !== null) router.push(paymentResultHref(paymentId));
  };
  const signedIn = useIsSignedIn();

  const [status, setStatus] = useState<OrderStatus | undefined>(undefined);

  // Narrowed client-side: `GET /orders` accepts no filter params, so the
  // whole history is one cached query and switching chips costs nothing.
  const {
    orders,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useFilteredOrders({ status });

  const { data: slotById } = useDeliverySlotMap();

  const openOrder = (order: Order) =>
    router.push({ pathname: '/orders/[id]', params: { id: String(order.id) } });

  if (!signedIn) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('ordering.orders.title')} />
        <EmptyState
          title={t('ordering.orders.signInTitle')}
          description={t('ordering.orders.signInBody')}
          actionLabel={t('ordering.browseMenu')}
          onAction={() => router.replace('/(tabs)/foods')}
          className="flex-1 justify-center"
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('ordering.orders.title')} />
      <OfflineBanner />
      {/* Open dues from a returned cash order: on hold, or cash on delivery paused. */}
      <AccountStandingNotice className="mx-5 mt-3" />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingVertical: 12 }}
        // Without this the chip row expands to fill the column and pushes the
        // list off-screen.
        style={{ flexGrow: 0 }}
      >
        {FILTERS.map((filter) => (
          <Button
            key={filter.label}
            label={t(filter.label)}
            size="sm"
            fullWidth={false}
            variant={status === filter.value ? 'primary' : 'outline'}
            onPress={() => setStatus(filter.value)}
          />
        ))}
      </ScrollView>

      <View className="flex-1">
        {isLoading ? (
          <View className="gap-3 px-5">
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
            data={orders}
            keyExtractor={(order) => String(order.id)}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
            ItemSeparatorComponent={() => <View className="h-3" />}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={isFetching && !isLoading} onRefresh={refetch} />
            }
            ListEmptyComponent={
              <EmptyState
                title={status ? t('ordering.orders.emptyFilteredTitle') : t('ordering.orders.emptyTitle')}
                description={
                  status ? t('ordering.orders.emptyFilteredBody') : t('ordering.orders.emptyBody')
                }
                actionLabel={t('ordering.browseMenu')}
                onAction={() => router.push('/(tabs)/foods')}
              />
            }
            ListFooterComponent={
              <LoadMore
                hasMore={hasNextPage}
                loading={isFetchingNextPage}
                onPress={() => fetchNextPage()}
                label={t('ordering.orders.loadOlder')}
                className="px-0"
              />
            }
            renderItem={({ item }) => (
              <OrderCard
                order={item}
                slotName={item.slot_id != null ? slotById?.get(item.slot_id)?.name : undefined}
                onPress={openOrder}
                action={
                  isPayable(item.payment) ? (
                    <Button
                      label={t('ordering.payNow')}
                      size="sm"
                      fullWidth={false}
                      onPress={() => void payNow(item.payment!.checkout_url!)}
                    />
                  ) : null
                }
              />
            )}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import {
  AddFoodSheet,
  AddressFormSheet,
  AddressPicker,
  FoodImage,
  formatAddress,
  OfflineBanner,
  PaymentMethodPicker,
  PriceBreakdown,
  ScreenHeader,
} from '@/components/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  InlineError,
  PhoneInput,
  Separator,
  Stepper,
} from '@/components/ui';
import { breakdownFor } from '@/lib/api/pricing';
import { isApiError } from '@/lib/api/types/common';
import { AccountNoticeCard, DuesRefusalCard } from '@/components/shared/DuesNotice';
import { accountNotice, duesRefusal, type DuesRefusal } from '@/lib/dues';
import { queryKeys } from '@/lib/query/keys';
import type { Order } from '@/lib/api/types/order';
import { useRequireAuth } from '@/lib/hooks/useRequireAuth';
import { normalizePhone } from '@/lib/phone';
import {
  chargedTotal,
  orderPaymentFee,
  submitGateway,
  effectiveMethod,
  isCashAllowedForAmount,
  openWhatsApp,
  paymentOptions,
  paymentResultHref,
  type PayMethod,
} from '@/lib/payments';
import {
  CART_PRICING_KEY,
  useAddresses,
  useCartPricing,
  useCheckoutCart,
  useIsSignedIn,
  useOpenCheckout,
  useOrderingStatus,
  usePaymentMethods,
  ORDERING_STATUS_KEY,
  useProfile,
} from '@/lib/query/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { orderingClosedStatus, type OrderingStatus } from '@/lib/api/endpoints/ordering';
import { useAuthPromptStore, useInstantOrderStore } from '@/lib/store';
import { formatMoney } from '@/lib/utils';
import { orderRef } from '@/lib/orderNumber';

const newAttemptKey = () => `cart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Instant-order checkout — the walk-in path.
 *
 * No subscription needed, and no day or meal time to pick: menu-item orders
 * are ASAP. Once placed (and paid, or cash) the order goes straight to the
 * kitchen and to nearby riders, and the order screen tracks the rider live.
 * They're only taken while the kitchen is open (`GET /ordering/status`). That is
 * exactly why the login prompt lives on the submit button and nowhere earlier —
 * a visitor can browse, fill a basket and configure the whole delivery before
 * being asked who they are, and `useRequireAuth` replays the submit once they
 * say.
 *
 * The whole basket is bought as ONE order through the account cart
 * (`POST /cart/checkout`). Payment is the API's default gateway (`test` until
 * a live one is wired in; its checkout page opens if it has one), or cash on
 * delivery when ticked: confirmed at once, the rider collects at the door.
 */
export default function InstantOrderScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const requireAuth = useRequireAuth();
  const signedIn = useIsSignedIn();
  const promptLogin = useAuthPromptStore((s) => s.prompt);

  const lines = useInstantOrderStore((s) => s.lines);
  const setQuantity = useInstantOrderStore((s) => s.setQuantity);
  const packageLines = useInstantOrderStore((s) => s.packageLines);
  const setPackageQuantity = useInstantOrderStore((s) => s.setPackageQuantity);
  const addressId = useInstantOrderStore((s) => s.addressId);
  const setAddress = useInstantOrderStore((s) => s.setAddress);
  // After checkout: the server has already emptied the cart.
  const clearBasket = useInstantOrderStore((s) => s.clear);
  // The customer's "Empty basket": the account cart has to follow.
  const emptyBasket = useInstantOrderStore((s) => s.emptyBasket);

  const { data: ordering } = useOrderingStatus();
  const closedNow = !!ordering && !ordering.open;
  // Only readable with a session. Signed out the picker simply shows its empty
  // state, and the order falls back to the account's default address on submit.
  const { data: addresses } = useAddresses();

  const queryClient = useQueryClient();
  const { data: profile } = useProfile();
  // The server's price for this basket (signed in). It is what checkout will
  // charge, so it is what the screen shows; the local sum is only a fallback
  // for a visitor who has not signed in yet.
  const effectiveAddressId =
    addressId ??
    addresses?.find((a) => a.is_default)?.id ??
    addresses?.[0]?.id ??
    null;
  const pricing = useCartPricing(signedIn, effectiveAddressId);
  const priced = pricing.data ?? null;
  const unavailable = useMemo(
    () =>
      new Set(
        (priced?.items ?? [])
          .filter((l) => !l.is_available)
          .map((l) => `${l.kind}:${l.menu_item_id ?? l.package_id}`),
      ),
    [priced],
  );
  // Name what went off sale (an admin unpublished it since it was added),
  // so the customer knows exactly what to remove.
  const goneNames = (priced?.items ?? []).filter((l) => !l.is_available).map((l) => l.name).filter(Boolean);
  const unavailableMessage =
    goneNames.length === 1
      ? t('ordering.cart.goneOne', { name: goneNames[0] })
      : goneNames.length > 1
        ? t('ordering.cart.goneMany', { names: goneNames.join(', ') })
        : t('ordering.cart.removeUnavailable');
  // A rider has to be able to call someone: ask only when the account has no phone.
  const needsPhone = signedIn && !!profile && !profile.phone;
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const [addressFormOpen, setAddressFormOpen] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [addFoodOpen, setAddFoodOpen] = useState(false);

  const localTotal =
    lines.reduce((sum, l) => sum + l.unit_price * l.quantity, 0) +
    packageLines.reduce((sum, l) => sum + l.unit_price * l.quantity, 0);

  // What cash and bKash / Nagad pay; the local sum only until the server answers.
  const total = priced?.pricing?.standard.total ?? priced?.total ?? localTotal;
  const undeliverable = !!priced?.delivery_unavailable;

  // A basket of nothing but boxes is a valid basket — the API needs at least
  // one line across `items` and `packages`, not specifically a dish.
  const isEmpty = lines.length === 0 && packageLines.length === 0;

  // A confirmed due puts the account on hold: the API refuses every purchase, so say so up front.
  const holdNotice = profile?.account_standing?.hold ? accountNotice(profile.account_standing) : null;
  const [refusal, setRefusal] = useState<DuesRefusal | null>(null);

  // Card (Moyasar), cash on delivery or bKash / Nagad. Cash is paused by an
  // open due, and is over the ceiling when the server says so (the local
  // constant only covers the moment before the first server price).
  const cashRestricted = !!priced?.cash_restricted || !!profile?.account_standing?.cash_blocked;
  const { data: paymentMethods } = usePaymentMethods();
  const [picked, setPicked] = useState<PayMethod | null>('card');
  const options = paymentOptions({
    methods: paymentMethods,
    product: 'order',
    amount: total,
    cashOverLimit: priced ? priced.exceeds_cash_limit : !isCashAllowedForAmount(total),
    cashRestricted,
  });
  const chosen = effectiveMethod(picked, options);
  const useCash = chosen === 'cash';
  const useManual = chosen === 'manual';
  // Card adds the server's flat processing fee once; cash and bKash / Nagad don't.
  const paymentFee = orderPaymentFee(chosen, priced, paymentMethods?.moyasar?.order_fee);
  const breakdown = priced?.pricing && !undeliverable ? breakdownFor(priced.pricing, chosen) : null;
  const charged = breakdown?.total ?? chargedTotal(total, paymentFee, priced?.card_total);

  /**
   * One key per attempt, not per basket. Kept across a dropped response (a
   * retry is the same attempt and returns the same order), replaced after any
   * definite answer. Derived from the basket instead, a customer ordering the
   * same thing twice for the same slot got their first order back.
   */
  const attemptKey = useRef(newAttemptKey());

  const createOrder = useCheckoutCart();
  const openCheckout = useOpenCheckout();

  const goToOrder = (order: Order) =>
    router.replace({ pathname: '/orders/[id]', params: { id: String(order.id) } });

  const submit = () => {
    if (isEmpty) return;
    setSubmitError(null);
    setRefusal(null);
    // Never submit without a chosen method: the server would fall back to its default.
    const choice = submitGateway(chosen, 'order');
    if (!choice.ok) {
      setSubmitError(t('ordering.choosePaymentMethod'));
      return;
    }
    const gateway = choice.gateway;

    // Same rule as the API's `App\Support\Phone`; sent as E.164.
    const e164 = normalizePhone(phone);
    if (needsPhone && e164 === null) {
      setPhoneError(t('ordering.cart.phoneInvalid'));
      return;
    }
    setPhoneError(null);

    createOrder.mutate(
      {
        // What is bought, and at what price, is the server cart — which
        // `useCartPricing` has just made equal to this basket. The only money
        // sent is the total the customer saw, so a price change is caught (409)
        // instead of charged.
        payload: {
          // No day or meal time: delivered ASAP.
          address_id: effectiveAddressId,
          // With the card fee when paying by card; the server re-prices both.
          expected_total: charged,
          ...(needsPhone && e164 ? { phone: e164 } : {}),
          gateway,
        },
        idempotencyKey: attemptKey.current,
      },
      {
        onSuccess: async (placed) => {
          // Card: no order exists until the payment is confirmed. Open the gateway now;
          // the basket stays until the customer has come back paying. Cancelling there
          // keeps the basket, and pressing again reuses the same attempt key.
          if (placed.kind === 'checkout') {
            const paymentId = await openCheckout(placed.checkoutUrl);
            if (paymentId === null) return;
            clearBasket();
            attemptKey.current = newAttemptKey();
            router.replace(paymentResultHref(paymentId));
            return;
          }
          const order = placed.order;

          // The server now owns this order; a lingering basket would let the
          // customer submit the same thing again.
          clearBasket();
          attemptKey.current = newAttemptKey();

          // A cash order is already confirmed: say so — it is the customer's
          // prompt to have the money ready.
          toast.success(
            useCash
              ? t('ordering.order.confirmedCash', { id: orderRef(order) })
              : useManual
                ? t('ordering.manual.placed', { id: orderRef(order) })
                : t('ordering.order.placed', { id: orderRef(order) }),
          );

          // bKash / Nagad: straight to WhatsApp with the order number filled
          // in; the order screen keeps the number and a button for later.
          if (useManual) {
            await openWhatsApp(order.payment?.manual?.whatsapp_url);
            goToOrder(order);
            return;
          }

          goToOrder(order);
        },
        onError: (error) => {
          // No response (offline / timeout), or a twin request still running:
          // the same attempt, so the same key — pressing again cannot buy twice.
          const sameAttempt =
            !isApiError(error) || !error.status || error.reason === 'in_progress';
          if (!sameAttempt) attemptKey.current = newAttemptKey();
          // 409 ordering_closed: the kitchen closed or paused meanwhile. The
          // basket stays; the notice now says when to come back.
          const closed = orderingClosedStatus(error);
          if (closed !== null) {
            if (closed) queryClient.setQueryData(ORDERING_STATUS_KEY, closed);
            else void queryClient.invalidateQueries({ queryKey: ORDERING_STATUS_KEY });
            toast.error(isApiError(error) ? error.message : t('ordering.order.failed'));
            return;
          }
          // 403 dues_outstanding (on hold) / 422 cash_restricted (cash paused).
          const dues = duesRefusal(error);
          if (dues) {
            setRefusal(dues);
            if (dues.kind === 'cash_restricted') setPicked('card');
            void queryClient.invalidateQueries({ queryKey: CART_PRICING_KEY });
            void queryClient.invalidateQueries({ queryKey: queryKeys.profile.me() });
            toast.error(dues.message ?? t('ordering.order.failed'));
            return;
          }
          if (
            isApiError(error) &&
            (error.reason === 'price_changed' || error.reason === 'unavailable_items')
          ) {
            // Re-price on screen; the customer confirms the new total.
            void queryClient.invalidateQueries({ queryKey: CART_PRICING_KEY });
          }
          if (isApiError(error) && (error.reason === 'delivery_unavailable' || error.reason === 'outside_service_area')) {
            void queryClient.invalidateQueries({ queryKey: CART_PRICING_KEY });
          }
          if (isApiError(error) && error.reason === 'cash_limit') {
            setPicked('card');
            void queryClient.invalidateQueries({ queryKey: CART_PRICING_KEY });
          }
          if (isApiError(error) && error.errors?.phone?.[0]) {
            setPhoneError(error.errors.phone[0]);
          }
          setSubmitError(error);
          toast.error(
            isApiError(error) ? error.message : t('ordering.order.failed'),
          );
        },
      },
    );
  };

  const canSubmit =
    !isEmpty &&
    !closedNow &&
    // Buy only what the server has priced, and never with dead lines in it.
    !!priced &&
    !pricing.isFetching &&
    !priced.has_unavailable &&
    !undeliverable &&
    !holdNotice &&
    refusal?.kind !== 'dues_outstanding' &&
    !createOrder.isPending;

  if (isEmpty) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('ordering.order.title')} variant="close" />
        <EmptyState
          title={t('ordering.order.emptyTitle')}
          description={t('ordering.order.emptyBody')}
          actionLabel={t('ordering.browseMenu')}
          onAction={() => router.replace('/(tabs)/foods')}
          className="flex-1 justify-center"
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScreenHeader
        title={t('ordering.order.title')}
        subtitle={t('ordering.order.subtitle')}
        variant="close"
      />
      <OfflineBanner />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingVertical: 20, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {submitError ? (
          <InlineError error={submitError} className="mx-5 mb-4" />
        ) : null}
        {refusal ? (
          <DuesRefusalCard refusal={refusal} className="mx-5 mb-4" />
        ) : holdNotice ? (
          <AccountNoticeCard notice={holdNotice} className="mx-5 mb-4" />
        ) : null}

        {/* Items */}
        {lines.length > 0 ? (
        <View className="px-5">
          <Card>
            <View className="p-4">
              {lines.map((line, index) => (
                <View key={line.menu_item_id}>
                  {index > 0 ? <Separator className="my-3" /> : null}

                  <View className="flex-row items-center gap-3">
                    <FoodImage
                      uri={line.image_url}
                      className="h-14 w-14 rounded-2xl"
                    />

                    <View className="flex-1">
                      <Text
                        numberOfLines={1}
                        className="text-sm font-bold text-text-primary"
                      >
                        {line.name}
                      </Text>
                      <Text className="mt-0.5 text-xs text-text-muted">
                        {t('ordering.order.each', { price: formatMoney(line.unit_price) })}
                      </Text>
                      {unavailable.has(`item:${line.menu_item_id}`) ? (
                        <Text
                          testID={`order-line-unavailable-${line.menu_item_id}`}
                          className="mt-0.5 text-xs font-semibold text-danger"
                        >
                          {t('ordering.cart.unavailable')}
                        </Text>
                      ) : null}
                    </View>

                    <Stepper
                      size="sm"
                      value={line.quantity}
                      min={1}
                      label={t('ordering.a11y.quantity', { name: line.name })}
                      onChange={(next) => setQuantity(line.menu_item_id, next)}
                    />
                  </View>
                </View>
              ))}
            </View>
          </Card>
        </View>
        ) : null}

        {/* Meal boxes */}
        {packageLines.length > 0 ? (
          <View className="mt-4 px-5">
            <Card>
              <View className="p-4">
                {packageLines.map((line, index) => (
                  <View key={line.package_id}>
                    {index > 0 ? <Separator className="my-3" /> : null}

                    <View className="flex-row items-center gap-3">
                      <FoodImage
                        uri={line.image_url}
                        glyph="🍱"
                        className="h-14 w-14 rounded-2xl"
                      />

                      <View className="flex-1">
                        <View className="flex-row items-center gap-2">
                          <Text
                            numberOfLines={1}
                            className="flex-1 text-sm font-bold text-text-primary"
                          >
                            {line.name}
                          </Text>
                          <Badge label={t('ordering.order.box')} variant="brand" />
                        </View>
                        <Text className="mt-0.5 text-xs text-text-muted">
                          {formatMoney(line.unit_price)} ·{' '}
                          {t('common.units.item', { count: line.item_count })}
                        </Text>
                        {unavailable.has(`package:${line.package_id}`) ? (
                          <Text className="mt-0.5 text-xs font-semibold text-danger">
                            {t('ordering.cart.unavailable')}
                          </Text>
                        ) : null}
                      </View>

                      <Stepper
                        size="sm"
                        value={line.quantity}
                        min={1}
                        label={t('ordering.a11y.quantity', { name: line.name })}
                        onChange={(next) => setPackageQuantity(line.package_id, next)}
                      />
                    </View>
                  </View>
                ))}
              </View>
            </Card>
          </View>
        ) : null}

        <View className="mt-4 px-5">
          <Button
            testID="order-add-food"
            label={t('ordering.extras.addFood')}
            variant="outline"
            onPress={() => setAddFoodOpen(true)}
          />
        </View>

        {/* When: ASAP, or closed */}
        <View className="mt-6 px-5">
          <OrderingNotice status={ordering} />
        </View>

        {/* Address */}
        <View className="mt-6 px-5">
          <StepLabel n={1} label={t('ordering.deliveryAddress')} />
          <AddressPicker
            addresses={addresses ?? []}
            value={effectiveAddressId}
            onChange={setAddress}
            onAdd={() =>
              requireAuth(() => setAddressFormOpen(true), t('ordering.authReason.saveAddress'))
            }
          />
        </View>

        {needsPhone ? (
          <View className="mt-6 px-5">
            <StepLabel n={2} label={t('ordering.cart.phone')} />
            <PhoneInput
              testID="order-phone"
              value={phone}
              onChangeText={setPhone}
              accessibilityLabel={t('ordering.cart.phone')}
              hint={t('ordering.cart.phoneHint')}
              error={phoneError ?? undefined}
            />
          </View>
        ) : null}

        {/* Payment method */}
        <View className="mt-6 px-5">
          <StepLabel n={needsPhone ? 3 : 2} label={t('ordering.order.howToPay')} />
          <PaymentMethodPicker options={options} value={chosen} onChange={setPicked} />
          {!chosen || useCash ? (
            <Text className="mt-2 px-1 text-xs leading-5 text-text-muted">
              {t('ordering.cod.exactChange')}
            </Text>
          ) : null}
        </View>

        {/* Total */}
        <View className="mt-6 px-5">
          <Card>
            <View className="p-5">
              {priced && !priced.pricing ? (
                <View className="mb-3 gap-1" testID="order-server-totals">
                  <SummaryRow
                    label={t('ordering.cart.subtotal')}
                    value={formatMoney(priced.subtotal)}
                  />
                  <SummaryRow
                    label={t('ordering.cart.delivery')}
                    value={
                      priced.delivery_fee > 0
                        ? formatMoney(priced.delivery_fee)
                        : t('ordering.cart.free')
                    }
                  />
                  {paymentFee > 0 ? (
                    <SummaryRow
                      testID="order-payment-fee"
                      label={t('ordering.cart.cardFee')}
                      value={formatMoney(paymentFee)}
                    />
                  ) : null}
                </View>
              ) : null}
              {priced?.has_unavailable ? (
                <View className="mb-3 rounded-2xl bg-warning-soft px-4 py-3">
                  <Text testID="order-unavailable-notice" className="text-xs text-warning">{unavailableMessage}</Text>
                </View>
              ) : null}
              {undeliverable ? (
                <View accessibilityRole="alert" className="mb-3 rounded-2xl bg-warning-soft px-4 py-3">
                  <Text testID="order-undeliverable" className="text-xs text-warning">
                    {priced?.unavailable_message ?? t('ordering.pricing.unavailable')}
                  </Text>
                </View>
              ) : null}
              {breakdown ? (
                <PriceBreakdown breakdown={breakdown} itemsLabel={t('ordering.items')} testID="order" />
              ) : (
                <>
                  <View className="flex-row items-center justify-between">
                    <Text className="text-base font-bold text-text-primary">
                      {priced ? t('ordering.total') : t('ordering.items')}
                    </Text>
                    <Text testID="order-total" className="text-xl font-bold text-brand-500">
                      {formatMoney(charged)}
                    </Text>
                  </View>
                  {!priced ? (
                    <Text testID="order-price-later" className="mt-1 text-xs text-text-muted">
                      {t('ordering.pricing.later')}
                    </Text>
                  ) : null}
                </>
              )}
              <Separator className="my-3" />

              <View className="gap-1">
                <SummaryRow
                  label={t('ordering.order.asap.delivery')}
                  value={t('ordering.order.asap.asap')}
                />
                <SummaryRow
                  label={t('ordering.order.deliveringTo')}
                  value={
                    addresses?.find((a) => a.id === effectiveAddressId)
                      ? formatAddress(
                          addresses.find((a) => a.id === effectiveAddressId)!,
                        )
                      : t('ordering.order.defaultAddress')
                  }
                />
                <SummaryRow
                  label={t('ordering.order.payingBy')}
                  value={
                    useCash
                      ? t('ordering.paymentMethod.cash')
                      : useManual
                        ? (paymentMethods?.manual.label ?? 'bKash / Nagad')
                        : t('ordering.paymentMethod.card')
                  }
                />
              </View>

              <Text className="mt-3 text-xs text-text-muted">
                {useCash
                  ? t('ordering.order.taxNoteCash')
                  : t('ordering.order.taxNoteCard')}
              </Text>
            </View>
          </Card>
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={emptyBasket}
          className="mt-5 self-center px-5 py-2"
        >
          <Text className="text-sm font-semibold text-text-muted">
            {t('ordering.order.emptyBasket')}
          </Text>
        </Pressable>
      </ScrollView>

      <View className="border-t border-border px-5 pb-6 pt-4">
        {/*
          Signed out, this opens the sign-in sheet and stops there rather than
          replaying the submit. Posting immediately after sign-in would race the
          `/addresses` fetch that has only just been enabled, and land an order
          with `address_id: null` — which the backend accepts, quietly falling
          back to a default address a brand-new account does not have. One extra
          tap is a fair price for an order that knows where it is going.
        */}
        <Button
          label={
            !signedIn
              ? t('ordering.order.signInToPlace')
              : useCash
                ? t('ordering.order.placeCash', { amount: formatMoney(charged) })
                : useManual
                  ? t('ordering.manual.place', { amount: formatMoney(charged) })
                  : t('ordering.order.place', { amount: formatMoney(charged) })
          }
          size="lg"
          loading={createOrder.isPending}
          disabled={signedIn ? !canSubmit : isEmpty}
          onPress={
            signedIn ? submit : () => promptLogin(t('ordering.authReason.placeOrder'))
          }
        />
      </View>

      <AddFoodSheet open={addFoodOpen} onClose={() => setAddFoodOpen(false)} />

      <AddressFormSheet
        open={addressFormOpen}
        onClose={() => setAddressFormOpen(false)}
        onSaved={(saved) => setAddress(saved.id)}
      />
    </SafeAreaView>
  );
}

/** A numbered step heading — the screen is a sequence, so it should look like one. */
function StepLabel({
  n,
  label,
  className,
}: {
  n: number;
  label: string;
  className?: string;
}) {
  return (
    <View className={`mb-3 flex-row items-center gap-2 ${className ?? ''}`}>
      <View className="h-5 w-5 items-center justify-center rounded-full bg-brand-50">
        <Text className="text-[10px] font-bold text-brand-700">{n}</Text>
      </View>
      <Text className="text-sm font-bold text-text-primary">{label}</Text>
    </View>
  );
}

/** One line of the pre-payment recap. */
function SummaryRow({ label, value, testID }: { label: string; value: string; testID?: string }) {
  return (
    <View testID={testID} className="flex-row items-start justify-between gap-3">
      <Text className="text-xs text-text-secondary">{label}</Text>
      <Text
        numberOfLines={1}
        className="flex-1 text-right text-xs font-semibold text-text-primary"
      >
        {value}
      </Text>
    </View>
  );
}

/** "HH:MM" business time → the phone's locale clock. */
function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
      new Date(2000, 0, 1, h, m),
    );
  } catch {
    return hhmm;
  }
}

/**
 * Replaces the old day + meal-time pickers: menu-item orders are ASAP. Says
 * so while the kitchen is open, and when it opens again while it isn't.
 */
function OrderingNotice({ status }: { status: OrderingStatus | undefined }) {
  const { t } = useTranslation();
  const hours =
    status && !status.all_day
      ? t('ordering.order.asap.hours', {
          open: clockLabel(status.open_time),
          close: clockLabel(status.close_time),
        })
      : null;

  if (!status || status.open) {
    return (
      <View testID="order-asap-notice" className="rounded-2xl bg-brand-50 px-4 py-3">
        <Text className="text-sm font-bold text-text-primary">⚡ {t('ordering.order.asap.asapTitle')}</Text>
        <Text className="mt-1 text-xs text-text-secondary">{t('ordering.order.asap.asapBody')}</Text>
        {hours ? <Text className="mt-1 text-xs text-text-muted">{hours}</Text> : null}
      </View>
    );
  }

  const paused = status.reason === 'paused';
  return (
    <View testID="order-closed-notice" accessibilityRole="alert" className="rounded-2xl bg-warning-soft px-4 py-3">
      <Text className="text-sm font-bold text-warning">
        {paused ? t('ordering.order.asap.pausedTitle') : t('ordering.order.asap.closedTitle')}
      </Text>
      <Text className="mt-1 text-xs text-warning">
        {paused
          ? t('ordering.order.asap.pausedBody')
          : t('ordering.order.asap.closedBody', { time: clockLabel(status.open_time) })}
      </Text>
      {!paused && hours ? <Text className="mt-1 text-xs text-warning">{hours}</Text> : null}
    </View>
  );
}

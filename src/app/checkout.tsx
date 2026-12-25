import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import {
  AddressFormSheet,
  AddressPicker,
  OfflineBanner,
  PaymentMethodPicker,
  ScreenHeader,
} from '@/components/shared';
import { formatAddress } from '@/components/shared/AddressPicker';
import { AccountNoticeCard, DuesRefusalCard } from '@/components/shared/DuesNotice';
import { ChargeSummary } from '@/components/subscribe/ChargeSummary';
import { ScheduleSummary } from '@/components/subscribe/ScheduleSummary';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  InlineError,
  Separator,
  Sheet,
  Skeleton,
  SkeletonCard,
} from '@/components/ui';
import type { SubscriptionPurchase } from '@/lib/api/endpoints/subscriptions';
import { normalizeQuote } from '@/lib/api/normalize';
import { breakdownFor } from '@/lib/api/pricing';
import { isApiError } from '@/lib/api/types/common';
import type { CreateSubscriptionPayload } from '@/lib/api/types/subscription';
import { formatDayMonth } from '@/lib/deliveries';
import { accountNotice, duesRefusal, type DuesRefusal } from '@/lib/dues';
import { useRequireAuth } from '@/lib/hooks/useRequireAuth';
import { useSubscriptionDraft } from '@/lib/hooks/useSubscriptionDraft';
import {
  chargedTotal,
  submitGateway,
  effectiveMethod,
  isCashAllowedForAmount,
  MANUAL_GATEWAY,
  openWhatsApp,
  orderPaymentFee,
  paymentOptions,
  paymentResultHref,
  type PayMethod,
} from '@/lib/payments';
import {
  useAddresses,
  useCreateSubscription,
  useIsSignedIn,
  useOpenCheckout,
  usePaymentMethods,
  useProfile,
  useSubscriptionQuote,
} from '@/lib/query/hooks';
import { queryKeys } from '@/lib/query/keys';
import { slotWindow } from '@/lib/slots';
import { useAuthPromptStore, useCartStore } from '@/lib/store';
import {
  buildPurchasePayload,
  hasBoxes,
  mealsWithoutBox,
  purchaseKey,
  stepForRefusal,
  type BuilderStep,
} from '@/lib/subscriptionBuilder';
import { formatMoney } from '@/lib/utils';

/**
 * Subscription checkout: where each meal goes and how it is paid.
 *
 * The first step that needs an account. A visitor sees everything, and signing
 * in, registering or the e-mail code brings them back here with the draft
 * untouched (`resumeAfterLogin`, read by `AuthGate`).
 *
 * The price is the server's quote. It is sent along as `expected_total`, so a
 * price that changed meanwhile is shown again before anything is charged.
 */
export default function CheckoutScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const requireAuth = useRequireAuth();
  const signedIn = useIsSignedIn();
  const promptLogin = useAuthPromptStore((s) => s.prompt);

  const draft = useSubscriptionDraft();
  const { source, menu, boxes, quotePayload } = draft;
  const addressId = useCartStore((s) => s.addressId);
  const savedMealAddresses = useCartStore((s) => s.mealAddresses);
  const draftId = useCartStore((s) => s.draftId);
  const setAddress = useCartStore((s) => s.setAddress);
  const setMealAddress = useCartStore((s) => s.setMealAddress);
  const setBuilderStep = useCartStore((s) => s.setBuilderStep);
  const resumeAfterLogin = useCartStore((s) => s.resumeAfterLogin);

  const { data: addresses, isError: addressesFailed } = useAddresses();
  /** The meal whose address is being chosen. */
  const [mealSheet, setMealSheet] = useState<number | null>(null);
  /** Who the new address is for: every meal, or one. */
  const [addressFormFor, setAddressFormFor] = useState<'all' | number | null>(null);

  const [submitError, setSubmitError] = useState<unknown>(null);
  // A confirmed due puts the account on hold: the API refuses the purchase (403 dues_outstanding).
  const { data: profile, refetch: refetchProfile } = useProfile();

  const effectiveAddressId =
    addresses?.find((a) => a.id === addressId)?.id ??
    addresses?.find((a) => a.is_default)?.id ??
    addresses?.[0]?.id ??
    addressId;

  // An address deleted since it was picked no longer counts.
  const mealAddresses = Object.fromEntries(
    Object.entries(savedMealAddresses).filter(
      ([, id]) => !addresses || addresses.some((a) => a.id === id),
    ),
  );

  // Delivery is priced for where the meals go, so the quote says where.
  const elsewhere = (menu?.meals ?? [])
    .filter((meal) => mealAddresses[meal.id] && mealAddresses[meal.id] !== effectiveAddressId)
    .map((meal) => ({ slot_id: meal.id, address_id: mealAddresses[meal.id] }));
  const pricedPayload =
    quotePayload && signedIn && effectiveAddressId
      ? {
          ...quotePayload,
          address_id: effectiveAddressId,
          ...(elsewhere.length > 0 ? { addresses: elsewhere } : {}),
        }
      : quotePayload;
  const quoteQuery = useSubscriptionQuote(pricedPayload);
  // Null unless it prices exactly what is on screen.
  const quote = pricedPayload && !quoteQuery.isPlaceholderData ? quoteQuery.data : undefined;
  // Card (Moyasar), cash on delivery or bKash / Nagad (WhatsApp, confirmed by staff).
  const { data: paymentMethods } = usePaymentMethods();
  const [picked, setPicked] = useState<PayMethod | null>('card');
  const cashRestricted = !!profile?.account_standing?.cash_blocked;
  const options = paymentOptions({
    methods: paymentMethods,
    product: 'subscription',
    amount: quote?.pricing?.standard.total ?? quote?.price ?? 0,
    cashOverLimit: !isCashAllowedForAmount(quote?.pricing?.standard.total ?? quote?.price ?? 0),
    cashRestricted,
  });
  const chosen = effectiveMethod(picked, options);
  const holdNotice = profile?.account_standing?.hold ? accountNotice(profile.account_standing) : null;
  const [refusal, setRefusal] = useState<DuesRefusal | null>(null);
  const openCheckout = useOpenCheckout();

  // The card fee belongs to the last step: only once the address is settled (or the
  // list cannot be read, when the server uses the default one) and card is the method.
  const addressChosen =
    signedIn && (addressesFailed || !!addresses?.some((a) => a.id === effectiveAddressId));
  const needsAddress = signedIn && !!addresses && !addressChosen;
  const cardFee = addressChosen
    ? orderPaymentFee(chosen, quote, paymentMethods?.moyasar?.subscription_fee)
    : 0;
  // The server's figures for this address and method; none until there is an address.
  const breakdown = addressChosen && quote?.pricing ? breakdownFor(quote.pricing, chosen) : null;
  const unavailable = addressChosen && !!quote && quote.pricing === null;
  const charged = breakdown?.total ?? chargedTotal(quote?.price ?? 0, cardFee, quote?.card_total);

  const createSubscription = useCreateSubscription({
    onSuccess: async (purchase: SubscriptionPurchase) => {
      // Card: the plan is created once Moyasar confirms the payment. Open the gateway now.
      if (purchase.kind === 'checkout') {
        const paymentId = await openCheckout(purchase.checkoutUrl);
        if (paymentId !== null) router.replace(paymentResultHref(paymentId));
        return;
      }
      const subscription = purchase.subscription;
      // bKash / Nagad: nothing is paid yet — WhatsApp first, then the
      // subscription screen, which keeps the number and the order reference.
      if (subscription.payment?.gateway === MANUAL_GATEWAY) {
        toast.success(t('ordering.manual.subscriptionPlaced'));
        await openWhatsApp(subscription.payment.manual?.whatsapp_url);
        router.replace({
          pathname: '/subscriptions/[id]',
          params: { id: String(subscription.id) },
        });
        return;
      }

      // Cash: nothing starts until we accept the plan; the next screen says so.
      toast.success(t(subscription.awaiting_acceptance ? 'ordering.cod.planBooked' : 'ordering.checkout.success'));

      router.replace({
        pathname: '/subscriptions/[id]',
        params: { id: String(subscription.id) },
      });
    },
  });

  const editSchedule = (step: BuilderStep) => {
    setBuilderStep(step);
    // Back to the builder below this screen, or opened fresh after a sign-in.
    router.dismissTo('/subscribe' as Href);
  };

  if (!source) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('ordering.checkout.title')} variant="close" />
        <EmptyState
          title={t('ordering.checkout.emptyTitle')}
          description={t('ordering.checkout.emptyBody')}
          actionLabel={t('ordering.checkout.browsePlans')}
          onAction={() => router.replace('/(tabs)/plans')}
          className="flex-1 justify-center"
        />
      </SafeAreaView>
    );
  }

  const name = source.kind === 'plan' ? source.name : t('builder.ownPlan');
  const meals = menu?.meals ?? [];
  // Days that closed meanwhile, or allergies added by signing in, can reopen the schedule.
  const incomplete = !!menu && (!quotePayload || mealsWithoutBox(menu).length > 0);
  const canSubmit =
    !!quote &&
    addressChosen &&
    !unavailable &&
    !quoteQuery.isError &&
    !incomplete &&
    !holdNotice &&
    refusal?.kind !== 'dues_outstanding' &&
    !createSubscription.isPending;

  const problem = submitError ?? (quoteQuery.isError ? quoteQuery.error : null);
  const fix = isApiError(problem) ? stepForRefusal(problem.reason) : null;

  const submit = () => {
    if (!canSubmit || !quote || !quotePayload) return;
    setSubmitError(null);
    setRefusal(null);
    // Never submit without a chosen method: the server would fall back to its default.
    const choice = submitGateway(chosen, 'subscription');
    if (!choice.ok) {
      setSubmitError(t('ordering.choosePaymentMethod'));
      return;
    }

    const payload = buildPurchasePayload(quotePayload, {
      addressId: effectiveAddressId,
      slotIds: meals.map((meal) => meal.id),
      mealAddresses,
      expectedTotal: breakdown?.total ?? quote.price,
      gateway: choice.gateway as CreateSubscriptionPayload['gateway'],
    });

    createSubscription.mutate(
      { payload, idempotencyKey: purchaseKey(draftId, payload) },
      {
        onError: (error) => {
          const dues = duesRefusal(error);
          if (dues) {
            setRefusal(dues);
            void refetchProfile();
            toast.error(dues.message ?? t('ordering.checkout.failed'));
            return;
          }
          if (isApiError(error) && error.reason === 'price_changed' && error.details?.quote) {
            // Show the new price; the customer confirms it by paying again.
            queryClient.setQueryData(
              queryKeys.builder.quote(pricedPayload),
              normalizeQuote(error.details.quote as Record<string, unknown>),
            );
          } else if (isApiError(error) && stepForRefusal(error.reason)) {
            // The offer moved on: read it again, so the schedule shows what is left.
            void queryClient.invalidateQueries({ queryKey: queryKeys.builder.all() });
          }
          setSubmitError(error);
          toast.error(isApiError(error) ? error.message : t('ordering.checkout.failed'));
        },
      },
    );
  };

  const signIn = () => {
    resumeAfterLogin();
    promptLogin(t('ordering.authReason.startPlan'));
  };

  const addAddress = (target: 'all' | number) => {
    if (!signedIn) resumeAfterLogin();
    setMealSheet(null);
    requireAuth(() => setAddressFormFor(target), t('ordering.authReason.saveAddress'));
  };

  const sheetMeal = meals.find((meal) => meal.id === mealSheet);

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScreenHeader title={t('ordering.checkout.title')} subtitle={name} variant="close" />
      <OfflineBanner />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingVertical: 20, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {problem ? (
          <View className="mx-5 mb-4">
            <InlineError error={problem} />
            {fix ? (
              <Button
                testID="checkout-fix"
                label={fix === 'plans' ? t('builder.seeOtherPlans') : t(`builder.fix.${fix}`)}
                variant="outline"
                size="sm"
                className="mt-3"
                onPress={() =>
                  fix === 'plans' ? router.replace('/(tabs)/plans') : editSchedule(fix)
                }
              />
            ) : null}
          </View>
        ) : null}
        {refusal ? (
          <DuesRefusalCard refusal={refusal} className="mx-5 mb-4" />
        ) : holdNotice ? (
          <AccountNoticeCard notice={holdNotice} className="mx-5 mb-4" />
        ) : null}

        {boxes.isError && !menu ? (
          <ErrorState error={boxes.error} onRetry={boxes.refetch} retrying={boxes.isFetching} />
        ) : !menu ? (
          <View className="px-5">
            <SkeletonCard />
          </View>
        ) : incomplete ? (
          <View testID="checkout-incomplete" className="mx-5 rounded-2xl bg-warning-soft px-4 py-4">
            <Text className="text-sm font-semibold text-warning">
              {t('builder.checkout.incomplete')}
            </Text>
            <Button
              label={t('builder.checkout.finish')}
              size="sm"
              fullWidth={false}
              className="mt-3 self-start"
              onPress={() => editSchedule('days')}
            />
          </View>
        ) : (
          <>
            {draft.replaced > 0 ? (
              <View className="mx-5 mb-4 rounded-2xl bg-warning-soft px-4 py-3">
                <Text className="text-sm text-warning">
                  {t('builder.boxes.replaced', { count: draft.replaced })}
                </Text>
              </View>
            ) : null}

            <Card className="mx-5">
              <View className="p-5">
                <Text className="text-lg font-bold text-text-primary">{name}</Text>
                <Text className="mt-0.5 text-sm text-text-secondary">
                  {t('ordering.checkout.mealsPerDay', {
                    meals: t('common.units.meal', { count: meals.length }),
                    days: t('common.units.day', { count: draft.days }),
                  })}
                </Text>

                <Separator className="my-4" />

                <Row
                  label={t('builder.checkout.days')}
                  value={`${formatDayMonth(draft.dates[0])} – ${formatDayMonth(draft.dates[draft.dates.length - 1])}`}
                />
                <Row
                  label={t('ordering.checkout.meals')}
                  value={meals.map((meal) => meal.name).join(' · ')}
                />

                <Separator className="my-4" />

                <View className="flex-row items-center justify-between">
                  <Text className="text-base font-bold text-text-primary">
                    {t('builder.checkout.planPrice')}
                  </Text>
                  {quote ? (
                    <Text testID="checkout-plan-price" className="text-xl font-bold text-brand-700">
                      {formatMoney(quote.price)}
                    </Text>
                  ) : (
                    <Skeleton className="h-7 w-24" />
                  )}
                </View>
                <Text className="mt-1 text-xs text-text-muted">
                  {t('ordering.checkout.chargedOnce')}
                </Text>
              </View>
            </Card>

            {/* Where: one address for everything, and exceptions per meal */}
            <View className="mt-6 px-5">
              <Text className="mb-3 text-sm font-bold text-text-primary">
                {t('ordering.deliveryAddress')}
              </Text>
              <AddressPicker
                addresses={addresses ?? []}
                value={effectiveAddressId}
                onChange={setAddress}
                onAdd={() => addAddress('all')}
              />

              {signedIn && meals.length > 1 && (addresses ?? []).length > 0 ? (
                <View className="mt-4">
                  <Text className="text-sm font-bold text-text-primary">
                    {t('builder.checkout.perMeal')}
                  </Text>
                  <Text className="mb-2 mt-0.5 text-xs text-text-muted">
                    {t('builder.checkout.perMealHint')}
                  </Text>
                  <View className="overflow-hidden rounded-2xl border border-border">
                    {meals.map((meal, index) => {
                      const own = addresses?.find(
                        (a) => a.id === mealAddresses[meal.id] && a.id !== effectiveAddressId,
                      );
                      return (
                        <Pressable
                          key={meal.id}
                          testID={`meal-address-${meal.id}`}
                          accessibilityRole="button"
                          onPress={() => setMealSheet(meal.id)}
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
                              {own
                                ? (own.label ?? formatAddress(own))
                                : t('builder.checkout.sameAddress')}
                            </Text>
                          </View>
                          <Text className="text-xs font-bold text-brand-700">
                            {t('builder.checkout.changeAddress')}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </View>

            {options.length > 0 ? (
              <View className="mt-6 px-5">
                <Text className="mb-3 text-sm font-bold text-text-primary">
                  {t('ordering.order.howToPay')}
                </Text>
                <PaymentMethodPicker options={options} value={chosen} onChange={setPicked} />
              </View>
            ) : null}

            <View className="mt-6 px-5">
              <View className="mb-3 flex-row items-center justify-between">
                <Text className="text-sm font-bold text-text-primary">
                  {t('builder.checkout.schedule')}
                </Text>
                <Button
                  testID="edit-schedule"
                  label={t('common.actions.edit')}
                  variant="ghost"
                  size="sm"
                  fullWidth={false}
                  onPress={() => editSchedule(hasBoxes(menu) ? 'boxes' : 'days')}
                />
              </View>
              <Card>
                <ScheduleSummary menu={menu} dates={draft.dates} resolved={draft.resolved} />
              </Card>
            </View>
          </>
        )}
      </ScrollView>

      <View className="border-t border-border px-5 pb-6 pt-4">
        {unavailable ? (
          <View testID="checkout-unavailable" accessibilityRole="alert" className="mb-3 rounded-2xl bg-warning-soft px-4 py-3">
            <Text className="text-xs text-warning">{t('ordering.pricing.unavailable')}</Text>
          </View>
        ) : null}
        {quote && !incomplete ? (
          <ChargeSummary
            price={quote.price}
            fee={cardFee}
            total={charged}
            testID="checkout"
            breakdown={breakdown}
            note={addressChosen ? undefined : t('ordering.pricing.later')}
          />
        ) : null}
        {/* Signed out this opens the sign-in sheet and stops — see the same
            note in `order.tsx`: submitting straight after sign-in would race
            the `/addresses` fetch and create a subscription with no address. */}
        <Button
          testID="checkout-submit"
          label={
            !signedIn
              ? t('ordering.checkout.signInToStart')
              : needsAddress
                ? t('builder.checkout.addAddress')
                : t('ordering.checkout.subscribe', { amount: quote ? formatMoney(charged) : '…' })
          }
          size="lg"
          loading={createSubscription.isPending}
          disabled={signedIn && !needsAddress ? !canSubmit : false}
          onPress={!signedIn ? signIn : needsAddress ? () => addAddress('all') : submit}
        />
      </View>

      <Sheet
        open={sheetMeal !== undefined}
        onClose={() => setMealSheet(null)}
        title={t('builder.checkout.mealAddressTitle', { meal: sheetMeal?.name ?? '' })}
      >
        {sheetMeal ? (
          <View className="gap-3 pb-2">
            <Button
              testID="same-address"
              label={t('builder.checkout.useSameAddress')}
              variant="secondary"
              onPress={() => {
                setMealAddress(sheetMeal.id, null);
                setMealSheet(null);
              }}
            />
            <AddressPicker
              addresses={addresses ?? []}
              value={mealAddresses[sheetMeal.id] ?? effectiveAddressId}
              onChange={(id) => {
                setMealAddress(sheetMeal.id, id);
                setMealSheet(null);
              }}
              onAdd={() => addAddress(sheetMeal.id)}
            />
          </View>
        ) : null}
      </Sheet>

      <AddressFormSheet
        open={addressFormFor !== null}
        onClose={() => setAddressFormFor(null)}
        onSaved={(saved) =>
          typeof addressFormFor === 'number'
            ? setMealAddress(addressFormFor, saved.id)
            : setAddress(saved.id)
        }
      />
    </SafeAreaView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-start justify-between gap-3 py-1">
      <Text className="text-sm text-text-secondary">{label}</Text>
      <Text className="flex-1 text-end text-sm font-semibold text-text-primary">{value}</Text>
    </View>
  );
}

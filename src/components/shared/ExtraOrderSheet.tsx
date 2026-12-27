import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { toast } from 'sonner-native';

import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  InlineError,
  Sheet,
  Stepper,
} from '@/components/ui';
import { orderingClosedStatus, orderingState } from '@/lib/api/endpoints/ordering';
import { isApiError } from '@/lib/api/types/common';
import { uuidV4 } from '@/lib/id';
import { ORDERING_STATUS_KEY, useOrderingStatus } from '@/lib/query/hooks/useOrdering';
import type { Order } from '@/lib/api/types/order';
import { breakdownFor } from '@/lib/api/pricing';
import {
  effectiveMethod,
  isCashAllowedForAmount,
  MANUAL_GATEWAY,
  MOYASAR_GATEWAY,
  openWhatsApp,
  paymentOptions,
  paymentResultHref,
  submitGateway,
  type PayMethod,
} from '@/lib/payments';
import {
  useCreateExtraOrder,
  useCreateGuestOrder,
  useExtraOptions,
  useMenu,
  useOpenCheckout,
  useOrderQuote,
  usePackagesOnSale,
  usePaymentMethods,
  useProfile,
} from '@/lib/query/hooks';
import { cn, formatMoney, formatShortDate } from '@/lib/utils';

import { FoodImage } from './FoodImage';
import { FoodPicker } from './FoodPicker';
import { FilterChips } from './ListFilters';
import { MealExtras } from './MealExtras';
import { OrderingNotice } from './OrderingNotice';
import { PaymentMethodPicker } from './PaymentMethodPicker';
import { PriceBreakdown } from './PriceBreakdown';

type Pay = 'card' | 'manual';

/**
 * Guest portions: card (the API's default) or bKash / Nagad over WhatsApp, the
 * latter only while the server says so (`/payment-methods`). No cash on
 * delivery for guest portions.
 */
function usePaymentChoice() {
  const { data: methods } = usePaymentMethods();
  const manualOffered = !!methods?.manual.enabled;
  const manualLabel = methods?.manual.label ?? 'bKash / Nagad';
  const [pay, setPay] = useState<Pay>('card');

  return {
    manualOffered,
    manualLabel,
    /** What was ticked, with bKash dropped if it has since been switched off. */
    pay: pay === 'manual' && !manualOffered ? 'card' : pay,
    chooseManual: (next: boolean) => setPay(next ? 'manual' : 'card'),
    reset: () => setPay('card'),
  };
}

/** The request field for a choice. Card is Moyasar, named explicitly: the API takes the pay-first path only for it. */
function gatewayFor(pay: Pay) {
  return pay === 'manual' ? { gateway: MANUAL_GATEWAY } : { gateway: MOYASAR_GATEWAY };
}

/**
 * One Idempotency-Key per order attempt, as on the order screen.
 *
 * Retrying the same thing after a dropped response reuses the key, so the
 * server hands back the order it already made. Anything else gets a fresh
 * key: a new order after a success, or a changed basket after a failure.
 * (A key built from the basket itself made a second, identical order reuse
 * the first one's key, and so its payment: it was never confirmed.)
 */
function useAttemptKey(prefix: string) {
  const attempt = useRef<{ key: string; what: string | null }>({ key: `${prefix}-${uuidV4()}`, what: null });

  return {
    /** The key for sending `what`; a different `what` than last time starts a new attempt. */
    keyFor: (what: string) => {
      if (attempt.current.what !== null && attempt.current.what !== what) {
        attempt.current = { key: `${prefix}-${uuidV4()}`, what: null };
      }
      attempt.current.what = what;
      return attempt.current.key;
    },
    /** After a success or a dismissal: the next order is a new attempt. */
    next: () => {
      attempt.current = { key: `${prefix}-${uuidV4()}`, what: null };
    },
  };
}

interface ExtraProps {
  open: boolean;
  onClose: () => void;
  subscriptionId: number;
  /** The meal it was opened from; without one, the next open meal. */
  deliveryId?: number;
  /** For that meal, until the server's list of open meals has answered. */
  beforeCutoff?: boolean;
  /** Fires with the created order, for navigating to it. */
  onPlaced?: (order: Order) => void;
}

/**
 * Add paid extra food to a meal of an active plan.
 *
 * The day and meal come from `GET /subscriptions/{id}/extra-options` (only
 * meals still before cutoff), the food is any dish (add-ons first) or a meal
 * box, and the price is the server's quote for exactly what is picked. Card,
 * cash (the driver collects it with the meal) or bKash / Nagad, as enabled.
 *
 * Extras don't count against the subscription's weekly entitlement — they are
 * paid separately, which the copy says out loud so nobody assumes otherwise.
 */
export function ExtraOrderSheet({
  open,
  onClose,
  subscriptionId,
  deliveryId,
  beforeCutoff = true,
  onPlaced,
}: ExtraProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // Extras go with a planned meal: only the admin's switches count here, not the opening hours.
  const { data: ordering } = useOrderingStatus({ poll: open });
  const { dishesOff, boxesOff } = orderingState(ordering, { dishes: true, boxes: true });
  const optionsQuery = useExtraOptions(subscriptionId, open);
  const { data: menu } = useMenu();
  const { data: packages, isLoading: packagesLoading } = usePackagesOnSale();
  const createExtra = useCreateExtraOrder();

  const meals = optionsQuery.data?.deliveries ?? [];
  /** The meal the customer tapped, if they changed it. */
  const [chosenId, setChosenId] = useState<number | null>(null);
  const targetId = chosenId ?? deliveryId ?? meals[0]?.delivery_id;
  const meal = meals.find((m) => m.delivery_id === targetId);
  // The list holds only meals before cutoff; until it answers, trust the caller.
  const canOrder = optionsQuery.data ? !!meal : beforeCutoff && targetId !== undefined;
  const dates = [...new Set(meals.map((m) => m.date))];
  const selectedDate = meal?.date;

  /** menu_item_id → quantity. Only non-zero entries are sent. */
  const [picked, setPicked] = useState<Record<number, number>>({});
  /** package_id → quantity. */
  const [bundles, setBundles] = useState<Record<number, number>>({});

  const { data: methods } = usePaymentMethods();
  const { data: profile } = useProfile();
  const [method, setMethod] = useState<PayMethod | null>('card');
  const openCheckout = useOpenCheckout();
  const router = useRouter();
  const attempt = useAttemptKey('extra');

  const lines = useMemo(
    () =>
      Object.entries(picked)
        .map(([id, quantity]) => ({ menu_item_id: Number(id), quantity }))
        .filter((l) => l.quantity > 0),
    [picked],
  );

  const packageLines = useMemo(
    () =>
      Object.entries(bundles)
        .map(([id, quantity]) => ({ package_id: Number(id), quantity }))
        .filter((l) => l.quantity > 0),
    [bundles],
  );

  const lineCount = lines.length + packageLines.length;
  const switchedOff = (dishesOff && lines.length > 0) || (boxesOff && packageLines.length > 0);

  const quote = useOrderQuote(
    open && canOrder && targetId !== undefined && lineCount > 0
      ? { daily_delivery_id: targetId, items: lines, packages: packageLines }
      : null,
  );
  const cashAmount = quote.data?.standard.total ?? 0;
  const options = paymentOptions({
    methods,
    product: 'extra',
    amount: cashAmount,
    cashOverLimit: !isCashAllowedForAmount(cashAmount),
    cashRestricted: !!profile?.account_standing?.cash_blocked,
  });
  const chosen = effectiveMethod(method, options);
  const breakdown = lineCount > 0 && quote.data ? breakdownFor(quote.data, chosen) : null;

  /** What this attempt sends: the same basket again is a retry, anything else a new order. */
  const basket = `${targetId}-${chosen}-${[
    ...lines.map((l) => `i${l.menu_item_id}x${l.quantity}`),
    ...packageLines.map((l) => `p${l.package_id}x${l.quantity}`),
  ]
    .sort()
    .join('.')}`;

  const reset = () => {
    setPicked({});
    setBundles({});
    setChosenId(null);
    setMethod('card');
    attempt.next();
  };

  /**
   * Clear on the way out rather than in an effect watching `open`.
   *
   * Reopening must start clean — a leftover selection from a dismissed sheet
   * would silently re-charge for something the customer backed out of — but
   * doing that in an effect means a setState during render-commit, which
   * cascades an extra render on every close. The dismiss *is* the event, so
   * handle it here; the scrim, the hardware back button and the cancel path all
   * come through this one function.
   */
  const handleClose = () => {
    reset();
    createExtra.reset();
    onClose();
  };

  const submit = () => {
    if (!breakdown || !canOrder || switchedOff || targetId === undefined) return;
    const choice = submitGateway(chosen, 'extra');
    if (!choice.ok) return;
    const pay = chosen;

    createExtra.mutate(
      {
        payload: {
          daily_delivery_id: targetId,
          items: lines,
          packages: packageLines,
          gateway: choice.gateway,
        },
        idempotencyKey: attempt.keyFor(basket),
      },
      {
        onSuccess: async (placed) => {
          // Card: nothing is added until Moyasar confirms. Open the gateway now; the
          // picks stay if the customer backs out there.
          if (placed.kind === 'checkout') {
            const paymentId = await openCheckout(placed.checkoutUrl);
            if (paymentId === null) return;
            reset();
            onClose();
            router.replace(paymentResultHref(paymentId));
            return;
          }
          const order = placed.order;
          reset();
          onClose();
          toast.success(
            pay === 'manual'
              ? t('ordering.manual.extrasPlaced')
              : pay === 'cash'
                ? t('ordering.extras.addedCash')
                : t('ordering.extras.added'),
          );
          if (pay === 'manual') {
            // Nothing goes on the plate until staff see the money; the order
            // screen keeps the WhatsApp details if the hand-off fails.
            await openWhatsApp(order.payment?.manual?.whatsapp_url);
          }
          onPlaced?.(order);
        },
        onError: (e) => {
          const closed = orderingClosedStatus(e);
          if (closed) queryClient.setQueryData(ORDERING_STATUS_KEY, closed);
          toast.error(isApiError(e) ? e.message : t('ordering.extras.failed'));
        },
      },
    );
  };

  const amount = breakdown ? formatMoney(breakdown.total) : '';
  const noMeals = !!optionsQuery.data && meals.length === 0;

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      title={t('ordering.extras.title')}
      description={t('ordering.extras.description')}
      footer={
        <Button
          testID="extra-submit"
          label={
            lineCount === 0
              ? t('ordering.addons.addExtras')
              : !breakdown
                ? t('ordering.pricing.working')
                : chosen === 'manual'
                  ? t('ordering.manual.place', { amount })
                  : chosen === 'cash'
                    ? t('ordering.extras.addPayCash', { amount })
                    : t('ordering.extras.addAmount', { amount })
          }
          size="lg"
          loading={createExtra.isPending}
          disabled={!breakdown || !chosen || !canOrder || switchedOff}
          onPress={submit}
        />
      }
    >
      {!canOrder && !noMeals && !optionsQuery.isLoading ? (
        <View className="mb-4 rounded-2xl bg-warning-soft px-4 py-3">
          <Text className="text-xs text-warning">{t('ordering.extras.pastCutoff')}</Text>
        </View>
      ) : null}

      {createExtra.isError ? (
        <InlineError error={createExtra.error} className="mb-4" />
      ) : null}
      {optionsQuery.isError ? (
        <InlineError error={optionsQuery.error} className="mb-4" />
      ) : null}

      {noMeals ? (
        <EmptyState
          title={t('ordering.extras.noMealsTitle')}
          description={t('ordering.extras.noMealsBody')}
        />
      ) : (
        <View className="gap-5 pb-2">
          {dishesOff || boxesOff ? (
            <OrderingNotice status={ordering} kinds={{ dishes: dishesOff, boxes: boxesOff }} />
          ) : null}

          {meals.length > 0 ? (
            <View className="gap-2">
              <Text className="text-sm font-bold text-text-primary">{t('ordering.extras.pickDay')}</Text>
              <FilterChips
                chips={dates.map((date) => ({
                  key: date,
                  label: formatShortDate(date),
                  active: date === selectedDate,
                  onPress: () => setChosenId(meals.find((m) => m.date === date)!.delivery_id),
                }))}
              />
              <Text className="text-sm font-bold text-text-primary">{t('ordering.extras.pickMeal')}</Text>
              <FilterChips
                chips={meals
                  .filter((m) => m.date === selectedDate)
                  .map((m) => ({
                    key: `meal-${m.delivery_id}`,
                    label: m.slot_name,
                    active: m.delivery_id === targetId,
                    onPress: () => setChosenId(m.delivery_id),
                  }))}
              />
              {meal?.box_name || meal?.address ? (
                <Text className="text-xs text-text-muted">
                  {[meal.box_name, meal.address].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
            </View>
          ) : null}

          {meal && meal.extras.length > 0 ? (
            <View className="gap-2">
              <Text className="text-sm font-bold text-text-primary">{t('ordering.extras.onThisMeal')}</Text>
              <MealExtras extras={meal.extras} />
            </View>
          ) : null}

          <FoodPicker
            quantities={picked}
            disabled={!canOrder || dishesOff}
            onChange={(item, next) =>
              setPicked((prev) => {
                if (next <= 0) {
                  const { [item.id]: _removed, ...rest } = prev;
                  return rest;
                }
                return { ...prev, [item.id]: next };
              })
            }
          />

          {!packagesLoading && (packages?.length ?? 0) > 0 ? (
            <View className="gap-3">
              <Text className="text-sm font-bold text-text-primary">
                {t('ordering.extras.packages')}
              </Text>
              {packages!.map((pkg) => {
                const quantity = bundles[pkg.id] ?? 0;
                const saves =
                  pkg.a_la_carte_price !== null && pkg.a_la_carte_price > pkg.price;

                return (
                  <View
                    key={pkg.id}
                    className={cn(
                      'gap-2 rounded-2xl border p-3',
                      quantity > 0 ? 'border-brand-500 bg-brand-50' : 'border-border',
                    )}
                  >
                    <View className="flex-row items-start gap-3">
                      <FoodImage
                        uri={pkg.image_url}
                        glyph="🍱"
                        glyphSize="sm"
                        className="h-12 w-12 rounded-xl"
                      />
                      <View className="flex-1">
                        <Text numberOfLines={1} className="text-sm font-bold text-text-primary">
                          {pkg.name}
                        </Text>
                        <Text numberOfLines={2} className="mt-0.5 text-xs text-text-muted">
                          {pkg.items
                            .map((i) =>
                              i.quantity > 1
                                ? t('ordering.itemQty', { qty: i.quantity, name: i.name })
                                : i.name,
                            )
                            .join(' · ')}
                        </Text>
                        <View className="mt-1 flex-row items-center gap-2">
                          <Text className="text-xs font-semibold text-brand-500">
                            {formatMoney(pkg.price)}
                          </Text>
                          {saves ? (
                            <Badge
                              label={t('ordering.save', {
                                amount: formatMoney(pkg.a_la_carte_price! - pkg.price),
                              })}
                              variant="free"
                            />
                          ) : null}
                        </View>
                      </View>

                      {quantity > 0 ? (
                        <Stepper
                          size="sm"
                          value={quantity}
                          min={1}
                          label={t('ordering.a11y.quantity', { name: pkg.name })}
                          disabled={!canOrder || boxesOff}
                          onChange={(next) =>
                            setBundles((prev) => {
                              if (next <= 0) {
                                const { [pkg.id]: _removed, ...rest } = prev;
                                return rest;
                              }
                              return { ...prev, [pkg.id]: next };
                            })
                          }
                        />
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('ordering.a11y.add', { name: pkg.name })}
                          disabled={!canOrder || boxesOff}
                          onPress={() => setBundles((prev) => ({ ...prev, [pkg.id]: 1 }))}
                          className={cn(
                            'rounded-xl bg-surface-muted px-3 py-2 active:opacity-70',
                            (!canOrder || boxesOff) && 'opacity-40',
                          )}
                        >
                          <Text className="text-xs font-bold text-text-primary">
                            {t('common.actions.add')}
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          {/* Only once there is something to pay for. */}
          {lineCount > 0 ? (
            <View className="gap-3 border-t border-border pt-5">
              {menu ? (
                <Text className="text-xs text-text-muted">
                  {[
                    ...lines.map((l) =>
                      t('ordering.itemQty', {
                        qty: l.quantity,
                        name: menu.find((i) => i.id === l.menu_item_id)?.name ?? '',
                      }),
                    ),
                    ...packageLines.map((l) =>
                      t('ordering.itemQty', {
                        qty: l.quantity,
                        name: packages?.find((p) => p.id === l.package_id)?.name ?? '',
                      }),
                    ),
                  ].join(t('ordering.listSeparator'))}
                </Text>
              ) : null}
              {options.length > 0 ? (
                <>
                  <Text className="text-sm font-bold text-text-primary">{t('ordering.payment')}</Text>
                  <PaymentMethodPicker options={options} value={chosen} onChange={setMethod} />
                </>
              ) : null}
              {quote.isError ? <InlineError error={quote.error} /> : null}
              {breakdown ? (
                <PriceBreakdown breakdown={breakdown} itemsLabel={t('ordering.items')} testID="extra" />
              ) : null}
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

interface GuestProps {
  open: boolean;
  onClose: () => void;
  deliveryId: number;
  beforeCutoff: boolean;
  onPlaced?: (order: Order) => void;
}

/**
 * Extra portions of the same day's meal, for people eating with the customer.
 *
 * `POST /orders/guest` copies the delivery's own items ×N rather than taking a
 * item list — so there is exactly one thing to choose here. The API caps N at
 * 10 (`guests_count` → `min:1,max:10`).
 */
export function GuestOrderSheet({
  open,
  onClose,
  deliveryId,
  beforeCutoff,
  onPlaced,
}: GuestProps) {
  const { t } = useTranslation();
  const [guests, setGuests] = useState(1);
  const payment = usePaymentChoice();
  const openCheckout = useOpenCheckout();
  const router = useRouter();
  const pay = payment.pay;
  const attempt = useAttemptKey('guest');
  const createGuest = useCreateGuestOrder();

  /** Reset on dismissal, not in an effect — see `ExtraOrderSheet`. */
  const handleClose = () => {
    setGuests(1);
    payment.reset();
    attempt.next();
    createGuest.reset();
    onClose();
  };

  const submit = () => {
    if (!beforeCutoff) return;

    createGuest.mutate(
      {
        payload: {
          daily_delivery_id: deliveryId,
          guests_count: guests,
          ...gatewayFor(pay),
        },
        idempotencyKey: attempt.keyFor(`${deliveryId}-${pay}-${guests}`),
      },
      {
        onSuccess: async (placed) => {
          // Card: the guest portions are added once Moyasar confirms the payment.
          if (placed.kind === 'checkout') {
            const paymentId = await openCheckout(placed.checkoutUrl);
            if (paymentId === null) return;
            payment.reset();
            attempt.next();
            onClose();
            router.replace(paymentResultHref(paymentId));
            return;
          }
          const order = placed.order;
          payment.reset();
          attempt.next();
          onClose();
          toast.success(
            pay === 'manual'
              ? t('ordering.manual.guestPlaced')
              : t('ordering.guest.added', { count: guests }),
          );
          if (pay === 'manual') {
            await openWhatsApp(order.payment?.manual?.whatsapp_url);
          }
          onPlaced?.(order);
        },
        onError: (e) =>
          toast.error(isApiError(e) ? e.message : t('ordering.guest.failed')),
      },
    );
  };

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      title={t('ordering.guest.title')}
      description={t('ordering.guest.description')}
      footer={
        <Button
          label={
            pay === 'manual'
              ? t('ordering.manual.placeNoAmount')
              : t('ordering.guest.addPortions', { count: guests })
          }
          size="lg"
          loading={createGuest.isPending}
          disabled={!beforeCutoff}
          onPress={submit}
        />
      }
    >
      {!beforeCutoff ? (
        <View className="mb-4 rounded-2xl bg-warning-soft px-4 py-3">
          <Text className="text-xs text-warning">
            {t('ordering.guest.pastCutoff')}
          </Text>
        </View>
      ) : null}

      {createGuest.isError ? (
        <InlineError error={createGuest.error} className="mb-4" />
      ) : null}

      <View className="flex-row items-center justify-between rounded-2xl border border-border px-4 py-4">
        <View className="flex-1">
          <Text className="text-sm font-bold text-text-primary">{t('ordering.guest.guests')}</Text>
          <Text className="mt-0.5 text-xs text-text-muted">
            {t('ordering.guest.hint', { max: 10 })}
          </Text>
        </View>

        <Stepper
          value={guests}
          min={1}
          max={10}
          label={t('ordering.guest.count')}
          disabled={!beforeCutoff}
          onChange={(next) => setGuests(Math.max(1, Math.min(10, next)))}
        />
      </View>

      <Badge
        label={t('ordering.guest.chargedSeparately')}
        variant="muted"
        className="mt-4"
      />

      {payment.manualOffered ? (
        <View className="mt-5 gap-3 border-t border-border pt-5">
          <Text className="text-sm font-bold text-text-primary">{t('ordering.payment')}</Text>
          <Checkbox
            checked={pay === 'manual'}
            onChange={payment.chooseManual}
            disabled={!beforeCutoff}
            label={t('ordering.manual.label', { method: payment.manualLabel })}
            description={t('ordering.manual.hintExtras')}
          />
        </View>
      ) : null}
    </Sheet>
  );
}

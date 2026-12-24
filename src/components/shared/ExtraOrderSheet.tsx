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
  SkeletonText,
  Stepper,
} from '@/components/ui';
import { isApiError } from '@/lib/api/types/common';
import { uuidV4 } from '@/lib/id';
import type { Order } from '@/lib/api/types/order';
import {
  chargedTotal,
  MANUAL_GATEWAY,
  MOYASAR_GATEWAY,
  orderPaymentFee,
  openWhatsApp,
  paymentResultHref,
} from '@/lib/payments';
import {
  useAddonCatalogue,
  useCreateExtraOrder,
  useCreateGuestOrder,
  useOpenCheckout,
  usePackagesOnSale,
  usePaymentMethods,
} from '@/lib/query/hooks';
import { cn, formatMoney } from '@/lib/utils';

import { FoodImage } from './FoodImage';

type Pay = 'card' | 'manual';

/**
 * Card (the API's default) or bKash / Nagad over WhatsApp. bKash is offered
 * only while the server says so (`/payment-methods`).
 *
 * No cash on delivery here: extras and guest portions ride on the plan's
 * car-route plate, and car stops never ask the rider to collect money, so it
 * would go out unpaid. The API refuses `cash` for both.
 */
function usePaymentChoice() {
  const { data: methods } = usePaymentMethods();
  const manualOffered = !!methods?.manual.enabled;
  const manualLabel = methods?.manual.label ?? 'bKash / Nagad';
  const [pay, setPay] = useState<Pay>('card');

  return {
    manualOffered,
    manualLabel,
    /** The flat card processing fee the server adds once to an order paid by card. */
    cardFee: orderPaymentFee('card', null, methods?.moyasar?.order_fee),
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
  deliveryId: number;
  /** False once the day's cutoff has passed — the API refuses either order. */
  beforeCutoff: boolean;
  /** Fires with the created order, for navigating to it. */
  onPlaced?: (order: Order) => void;
}

/**
 * Add paid extras to a meal that is already scheduled.
 *
 * `POST /orders/extra` attaches lines to an existing `DailyDelivery`, which is
 * why this is a sheet over the meal rather than a screen of its own: the date,
 * slot and address are all the delivery's already, and the only decision left
 * is what to add.
 *
 * Two kinds of line go in the same basket. **Packages** are bundles at a flat
 * price — "Rice + Egg + Dal, 50 SAR" — charged once and only exploded into
 * their component dishes on the delivery the kitchen packs. **Single items**
 * are the `addons_only` catalogue: the endpoint would accept any menu item, but
 * offering the whole menu here would blur the line with the instant-order flow,
 * which is where a customer goes to buy a full meal outside their plan.
 *
 * Neither counts against the subscription's weekly entitlement — extras are
 * paid separately, which the copy says out loud so nobody assumes otherwise.
 */
export function ExtraOrderSheet({
  open,
  onClose,
  deliveryId,
  beforeCutoff,
  onPlaced,
}: ExtraProps) {
  const { t } = useTranslation();
  const { data: addons, isLoading } = useAddonCatalogue();
  const { data: packages, isLoading: packagesLoading } = usePackagesOnSale();
  const createExtra = useCreateExtraOrder();

  /** menu_item_id → quantity. Only non-zero entries are sent. */
  const [picked, setPicked] = useState<Record<number, number>>({});
  /** package_id → quantity. */
  const [bundles, setBundles] = useState<Record<number, number>>({});
  /** Card is the default; bKash / Nagad is a deliberate choice. */
  const payment = usePaymentChoice();
  const openCheckout = useOpenCheckout();
  const router = useRouter();
  const attempt = useAttemptKey('extra');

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
    setPicked({});
    setBundles({});
    payment.reset();
    attempt.next();
    createExtra.reset();
    onClose();
  };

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

  const total = useMemo(() => {
    const itemPrice = new Map((addons ?? []).map((a) => [a.id, a.base_price]));
    const bundlePrice = new Map((packages ?? []).map((p) => [p.id, p.price]));

    return (
      lines.reduce((sum, l) => sum + (itemPrice.get(l.menu_item_id) ?? 0) * l.quantity, 0) +
      packageLines.reduce((sum, l) => sum + (bundlePrice.get(l.package_id) ?? 0) * l.quantity, 0)
    );
  }, [lines, packageLines, addons, packages]);

  const lineCount = lines.length + packageLines.length;

  const useManual = payment.pay === 'manual';
  const pay: Pay = useManual ? 'manual' : 'card';

  /** What this attempt sends: the same basket again is a retry, anything else a new order. */
  const basket = `${deliveryId}-${pay}-${[
    ...lines.map((l) => `i${l.menu_item_id}x${l.quantity}`),
    ...packageLines.map((l) => `p${l.package_id}x${l.quantity}`),
  ]
    .sort()
    .join('.')}`;

  const submit = () => {
    if (lineCount === 0 || !beforeCutoff) return;
    const idempotencyKey = attempt.keyFor(basket);

    createExtra.mutate(
      {
        payload: {
          daily_delivery_id: deliveryId,
          items: lines,
          packages: packageLines,
          ...gatewayFor(pay),
        },
        idempotencyKey,
      },
      {
        onSuccess: async (placed) => {
          // Card: nothing is added until Moyasar confirms. Open the gateway now; the
          // picks stay if the customer backs out there.
          if (placed.kind === 'checkout') {
            const paymentId = await openCheckout(placed.checkoutUrl);
            if (paymentId === null) return;
            setPicked({});
            setBundles({});
            payment.reset();
            attempt.next();
            onClose();
            router.replace(paymentResultHref(paymentId));
            return;
          }
          const order = placed.order;
          setPicked({});
          setBundles({});
          payment.reset();
          attempt.next();
          onClose();
          toast.success(
            pay === 'manual' ? t('ordering.manual.extrasPlaced') : t('ordering.extras.added'),
          );
          if (pay === 'manual') {
            // Nothing goes on the plate until staff see the money; the order
            // screen keeps the WhatsApp details if the hand-off fails.
            await openWhatsApp(order.payment?.manual?.whatsapp_url);
          }
          onPlaced?.(order);
        },
        onError: (e) =>
          toast.error(isApiError(e) ? e.message : t('ordering.extras.failed')),
      },
    );
  };

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      title={t('ordering.extras.title')}
      description={t('ordering.extras.description')}
      footer={
        <Button
          label={
            lineCount === 0
              ? t('ordering.addons.addExtras')
              : useManual
                ? t('ordering.manual.place', { amount: formatMoney(total) })
                : t('ordering.extras.addAmount', {
                    // Card: the server adds its processing fee once; shown so the label matches the charge.
                    amount: formatMoney(chargedTotal(total, payment.cardFee)),
                  })
          }
          size="lg"
          loading={createExtra.isPending}
          disabled={lineCount === 0 || !beforeCutoff}
          onPress={submit}
        />
      }
    >
      {!beforeCutoff ? (
        <View className="mb-4 rounded-2xl bg-warning-soft px-4 py-3">
          <Text className="text-xs text-warning">
            {t('ordering.extras.pastCutoff')}
          </Text>
        </View>
      ) : null}

      {createExtra.isError ? (
        <InlineError error={createExtra.error} className="mb-4" />
      ) : null}

      {isLoading || packagesLoading ? (
        <SkeletonText lines={6} />
      ) : (addons?.length ?? 0) === 0 && (packages?.length ?? 0) === 0 ? (
        <EmptyState
          title={t('ordering.extras.emptyTitle')}
          description={t('ordering.extras.emptyBody')}
        />
      ) : (
        <View className="gap-5 pb-2">
          {(packages?.length ?? 0) > 0 ? (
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
                          disabled={!beforeCutoff}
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
                          disabled={!beforeCutoff}
                          onPress={() => setBundles((prev) => ({ ...prev, [pkg.id]: 1 }))}
                          className={cn(
                            'rounded-xl bg-surface-muted px-3 py-2 active:opacity-70',
                            !beforeCutoff && 'opacity-40',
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

          {(addons?.length ?? 0) > 0 ? (
            <Text className="text-sm font-bold text-text-primary">
              {t('ordering.extras.singleItems')}
            </Text>
          ) : null}

          {(addons ?? []).map((addon) => {
            const quantity = picked[addon.id] ?? 0;

            return (
              <View
                key={addon.id}
                className={cn(
                  'flex-row items-center gap-3 rounded-2xl border p-3',
                  quantity > 0 ? 'border-brand-500 bg-brand-50' : 'border-border',
                )}
              >
                <FoodImage
                  uri={addon.image_url}
                  glyphSize="sm"
                  className="h-12 w-12 rounded-xl"
                />

                <View className="flex-1">
                  <Text numberOfLines={1} className="text-sm font-bold text-text-primary">
                    {addon.name}
                  </Text>
                  <Text className="mt-0.5 text-xs font-semibold text-brand-500">
                    {formatMoney(addon.base_price)}
                  </Text>
                </View>

                {quantity > 0 ? (
                  <Stepper
                    size="sm"
                    value={quantity}
                    min={1}
                    label={t('ordering.a11y.quantity', { name: addon.name })}
                    disabled={!beforeCutoff}
                    onChange={(next) =>
                      setPicked((prev) => {
                        if (next <= 0) {
                          const { [addon.id]: _removed, ...rest } = prev;
                          return rest;
                        }
                        return { ...prev, [addon.id]: next };
                      })
                    }
                  />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('ordering.a11y.add', { name: addon.name })}
                    disabled={!beforeCutoff}
                    onPress={() => setPicked((prev) => ({ ...prev, [addon.id]: 1 }))}
                    className={cn(
                      'rounded-xl bg-surface-muted px-3 py-2 active:opacity-70',
                      !beforeCutoff && 'opacity-40',
                    )}
                  >
                    <Text className="text-xs font-bold text-text-primary">
                            {t('common.actions.add')}
                          </Text>
                  </Pressable>
                )}
              </View>
            );
          })}

          {/* Only once there is something to pay for, and only when there is a
              choice: card alone needs no question. */}
          {lineCount > 0 && payment.manualOffered ? (
            <View className="gap-3 border-t border-border pt-5">
              <Text className="text-sm font-bold text-text-primary">{t('ordering.payment')}</Text>
              <Checkbox
                checked={useManual}
                onChange={payment.chooseManual}
                disabled={!beforeCutoff}
                label={t('ordering.manual.label', { method: payment.manualLabel })}
                description={t('ordering.manual.hintExtras')}
              />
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

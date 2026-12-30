import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import {
  AddressFormSheet,
  AddressPicker,
  DayStrip,
  MealAddressPicker,
  NextCycleCard,
  OfflineBanner,
  PaymentMethodPicker,
  ScreenHeader,
} from '@/components/shared';
import { AccountNoticeCard, DuesRefusalCard } from '@/components/shared/DuesNotice';
import { ChargeSummary } from '@/components/subscribe/ChargeSummary';
import { Button, Card, EmptyState, ErrorState, InlineError, Separator, Skeleton } from '@/components/ui';
import { breakdownFor } from '@/lib/api/pricing';
import { isApiError } from '@/lib/api/types/common';
import type { NextCycle, Subscription } from '@/lib/api/types/subscription';
import { accountNotice, duesRefusal, type DuesRefusal } from '@/lib/dues';
import { useFormatters } from '@/lib/i18n/format';
import { uuidV4 } from '@/lib/id';
import {
  chargedTotal,
  submitGateway,
  effectiveMethod,
  isCashAllowedForAmount,
  isPayable,
  MANUAL_GATEWAY,
  openWhatsApp,
  orderPaymentFee,
  paymentOptions,
  paymentResultHref,
  type PayMethod,
} from '@/lib/payments';
import {
  useAddresses,
  useOpenCheckout,
  usePaymentMethods,
  useProfile,
  useRenewal,
  useRenewSubscription,
} from '@/lib/query/hooks';
import { blockedKey, renewalRefusal } from '@/lib/renewal';
import { cn, formatLongDate, formatMoney } from '@/lib/utils';

/** How far ahead a restart's first day can be picked. */
const RESTART_DAYS = 21;

/**
 * Renew a running plan, or restart one that ended (completed or cancelled).
 *
 * One tap with everything pre-filled from the plan: same plan, same address,
 * the next cycle starting the day after this one ends. The customer may switch
 * plan (length) or address, or send one meal somewhere else; a restart also picks its first day. Every date and
 * the pay-before deadline come from the server, which recomputes them for the
 * chosen plan: nothing here is derived from the calendar.
 *
 * Paid like buying a plan: card (Moyasar), cash on delivery, or bKash / Nagad
 * over WhatsApp. A second renewal is refused by the server (409
 * `renewal_exists`); the one already open is shown instead.
 */
export default function RenewPlanScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { formatDate } = useFormatters();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [planId, setPlanId] = useState<number | undefined>(undefined);
  const renew = useRenewSubscription(id ?? '');
  // One key per visit: a double tap or a retry is the same renewal and payment.
  const [idempotencyKey] = useState(() => `renew-${id}-${uuidV4()}`);

  const { data: addresses, isError: addressesFailed } = useAddresses();
  // Where the next cycle goes, once changed here: one address, and per meal its own
  // one or null (with the rest). Until then the server keeps this cycle's addresses.
  const [where, setWhere] = useState<{ addressId: number; own: Record<number, number | null> } | null>(null);
  // One deleted since it was chosen no longer counts.
  const saved = (addr: number | null | undefined) =>
    addr != null && (!addresses || addresses.some((a) => a.id === addr)) ? addr : null;
  const fallbackId = addresses?.find((a) => a.is_default)?.id ?? addresses?.[0]?.id ?? null;
  const addressId = where ? (saved(where.addressId) ?? fallbackId) : null;
  const mealRows =
    where && addressId !== null
      ? Object.entries(where.own).map(([slot, own]) => ({ slot_id: Number(slot), address_id: saved(own) ?? addressId }))
      : undefined;
  // Priced by the server for the chosen address; until one is chosen, for the plan's own.
  const { data: ctx, isLoading, isFetching, isPlaceholderData, isError, error, refetch } = useRenewal(
    id,
    planId,
    addressId ?? undefined,
    mealRows,
  );
  /** Who the new address is for: every meal, or one. */
  const [addressFormFor, setAddressFormFor] = useState<'all' | number | null>(null);
  const [chosenStart, setChosenStart] = useState<string | null>(null);
  const [existing, setExisting] = useState<Subscription | null>(null);
  const [submitError, setSubmitError] = useState<unknown>(null);

  const { data: profile, refetch: refetchProfile } = useProfile();
  const holdNotice = profile?.account_standing?.hold ? accountNotice(profile.account_standing) : null;
  const [refusal, setRefusal] = useState<DuesRefusal | null>(null);

  const { data: paymentMethods } = usePaymentMethods();
  const [picked, setPicked] = useState<PayMethod | null>('card');
  const openCheckout = useOpenCheckout();

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('account.renewal.title')} />
        <View className="gap-3 p-5">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </View>
      </SafeAreaView>
    );
  }

  if (isError || !ctx) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('account.renewal.title')} />
        <ErrorState error={error} onRetry={refetch} className="flex-1 justify-center" />
      </SafeAreaView>
    );
  }

  const title = ctx.restart ? t('account.renewal.restartTitle') : t('account.renewal.title');
  const toPlan = (subId: number) =>
    router.replace({ pathname: '/subscriptions/[id]', params: { id: String(subId) } });

  // Already renewed (or the double-renewal lock answered): show that one.
  const open = existing ?? ctx.renewal;
  if (open) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t('account.renewal.alreadyTitle')} />
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
          <NextCycleCard cycle={asNextCycle(open)} />
          <Button label={t('account.renewal.toPlan')} variant="outline" onPress={() => toPlan(ctx.subscription_id)} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (!ctx.can_renew) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={title} />
        <EmptyState
          title={t(`account.renewal.blocked.${blockedKey(ctx.blocked_reason)}`)}
          actionLabel={t('account.renewal.browsePlans')}
          onAction={() => router.replace('/(tabs)/plans')}
          className="flex-1 justify-center"
        />
      </SafeAreaView>
    );
  }

  const selected = ctx.plans.find((p) => p.id === ctx.selected_plan_id) ?? null;
  const minStart = ctx.proposed_start ?? '';
  // A restart may begin later than the server's earliest day, never earlier.
  const startDate = ctx.restart && chosenStart && chosenStart >= minStart ? chosenStart : minStart;
  const effectiveAddressId =
    addressId ?? saved(ctx.address_id) ?? fallbackId;
  const deadline = ctx.deadline_at
    ? formatDate(ctx.deadline_at, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    : null;
  const blockedByDues = !!holdNotice || refusal?.kind === 'dues_outstanding';
  // Without a readable list the server uses the default address.
  const addressChosen = effectiveAddressId !== null || !!addressesFailed;
  const own = Object.fromEntries(
    ctx.meals.map((m) => [m.id, saved(where ? where.own[m.id] : m.address_id)]),
  );
  const setMain = (id: number) => setWhere({ addressId: id, own });
  const setMeal = (mealId: number, id: number | null) => {
    if (effectiveAddressId !== null) {
      setWhere({ addressId: effectiveAddressId, own: { ...own, [mealId]: id } });
    }
  };
  // Neither the plan nor the account has a default: say which address is meant.
  if (ctx.address_id === null && addressId === null && effectiveAddressId !== null) {
    setMain(effectiveAddressId);
  }
  // The previous answer stays on screen while another is fetched: not its price.
  const pricing = isPlaceholderData ? undefined : ctx.pricing;
  const unavailable = effectiveAddressId !== null && pricing === null;
  const canSubmit =
    !!startDate && addressChosen && !!selected && !renew.isPending && !isFetching && !blockedByDues && !unavailable;

  const options = paymentOptions({
    methods: paymentMethods,
    product: 'subscription',
    amount: pricing?.standard.total ?? ctx.price,
    cashOverLimit: !isCashAllowedForAmount(pricing?.standard.total ?? ctx.price),
    cashRestricted: !!profile?.account_standing?.cash_blocked,
  });
  const chosen = effectiveMethod(picked, options);
  const needsAddress = !!addresses && !addressChosen;
  // Only for card, and only once the address is settled. The server prices it again.
  const cardFee = addressChosen
    ? orderPaymentFee(chosen, null, paymentMethods?.moyasar?.subscription_fee)
    : 0;
  const breakdown = addressChosen && pricing ? breakdownFor(pricing, chosen) : null;
  const charged = breakdown?.total ?? chargedTotal(ctx.price, cardFee);

  const submit = () => {
    if (!canSubmit) return;
    setSubmitError(null);
    setRefusal(null);
    // Never submit without a chosen method: the server would fall back to its default.
    const choice = submitGateway(chosen, 'subscription');
    if (!choice.ok) {
      setSubmitError(t('ordering.choosePaymentMethod'));
      return;
    }

    renew.mutate(
      {
        payload: {
          plan_id: ctx.selected_plan_id ?? undefined,
          address_id: effectiveAddressId,
          ...(mealRows?.length ? { addresses: mealRows } : {}),
          ...(ctx.restart && startDate !== minStart ? { start_date: startDate } : {}),
          gateway: choice.gateway as 'moyasar' | 'cash' | 'manual',
        },
        idempotencyKey,
      },
      {
        onSuccess: async (purchase) => {
          // Card: the next cycle is created once the gateway confirms the payment.
          if (purchase.kind === 'checkout') {
            const paymentId = await openCheckout(purchase.checkoutUrl);
            if (paymentId !== null) {
              router.replace(paymentResultHref(paymentId));
            }
            return;
          }
          const renewal = purchase.subscription;
          // bKash / Nagad: nothing is paid yet — WhatsApp, then the plan,
          // whose next-cycle card keeps the number and the reference.
          if (renewal.payment?.gateway === MANUAL_GATEWAY) {
            toast.success(t('account.renewal.placedManual'));
            await openWhatsApp(renewal.payment.manual?.whatsapp_url);
            toPlan(ctx.subscription_id);
            return;
          }
          if (isPayable(renewal.payment)) {
            const paymentId = await openCheckout(renewal.payment.checkout_url);
            if (paymentId !== null) {
              router.replace(paymentResultHref(paymentId));
              return;
            }
          } else {
            toast.success(
              ctx.restart
                ? t('account.renewal.restarted')
                : t('account.renewal.renewed', { date: formatLongDate(renewal.start_date) }),
            );
          }
          // A restart is its own plan from now on; a renewal shows on this one.
          toPlan(ctx.restart && renewal.status === 'active' ? renewal.id : ctx.subscription_id);
        },
        onError: (e) => {
          const dues = duesRefusal(e);
          if (dues) {
            setRefusal(dues);
            void refetchProfile();
            toast.error(dues.message ?? t('account.renewal.failed'));
            return;
          }
          const r = renewalRefusal(e);
          if (r.code === 'renewal_exists' && r.renewal) {
            setExisting(r.renewal);
            return;
          }
          setSubmitError(e);
          toast.error(isApiError(e) ? e.message : t('account.renewal.failed'));
        },
      },
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScreenHeader title={title} variant="close" />
      <OfflineBanner />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingVertical: 20, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text className="mb-4 px-5 text-sm text-text-secondary">
          {ctx.restart ? t('account.renewal.restartIntro') : t('account.renewal.intro')}
        </Text>

        {submitError ? <InlineError error={submitError} className="mx-5 mb-4" /> : null}
        {refusal ? (
          <DuesRefusalCard refusal={refusal} className="mx-5 mb-4" />
        ) : holdNotice ? (
          <AccountNoticeCard notice={holdNotice} className="mx-5 mb-4" />
        ) : null}

        {/* 1 — Plan (and so length): the same one pre-selected. */}
        <View className="px-5">
          <Text className="mb-1 text-sm font-bold text-text-primary">{t('account.renewal.plan')}</Text>
          {!ctx.current_plan_available ? (
            <Text className="mb-2 text-xs text-warning">{t('account.renewal.planGone')}</Text>
          ) : null}
          <View className="gap-2" accessibilityRole="radiogroup">
            {ctx.plans.map((p) => {
              const on = p.id === ctx.selected_plan_id;
              return (
                <Pressable
                  key={p.id}
                  testID={`renew-plan-${p.id}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setPlanId(p.id)}
                  className={cn(
                    'flex-row items-center justify-between rounded-2xl border-2 px-4 py-3',
                    on ? 'border-brand-500 bg-brand-50' : 'border-border bg-surface',
                  )}
                >
                  <View className="flex-1">
                    <Text className="text-sm font-bold text-text-primary">{p.name}</Text>
                    <Text className="text-xs text-text-secondary">
                      {t('common.units.day', { count: p.duration_days })}
                      {p.is_custom ? ` · ${t('builder.ownPlan')}` : ''}
                      {p.is_current ? ` · ${t('account.renewal.samePlan')}` : ''}
                    </Text>
                  </View>
                  <Text className="text-sm font-bold text-brand-700">{formatMoney(p.price)}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* 2 — When: fixed for a renewal, a choice for a restart. */}
        <View className="mt-6">
          <Text className="mb-1 px-5 text-sm font-bold text-text-primary">{t('account.renewal.start')}</Text>
          {ctx.restart ? (
            <>
              <Text className="mb-3 px-5 text-xs text-text-muted">{t('account.renewal.restartStartHint')}</Text>
              <DayStrip value={startDate} onChange={setChosenStart} from={minStart} days={RESTART_DAYS} />
            </>
          ) : (
            <Text testID="renew-start" className="px-5 text-sm text-text-primary">
              {t('account.renewal.startsOn', {
                start: formatLongDate(minStart),
                end: ctx.proposed_end ? formatLongDate(ctx.proposed_end) : '—',
              })}
            </Text>
          )}
          {deadline && startDate === minStart ? (
            <View testID="renew-deadline" className="mx-5 mt-3 rounded-2xl bg-warning-soft px-4 py-3">
              <Text className="text-xs text-warning">{t('account.renewal.deadline', { deadline })}</Text>
            </View>
          ) : null}
        </View>

        {/* 3 — Address */}
        <View className="mt-6 px-5">
          <Text className="mb-3 text-sm font-bold text-text-primary">{t('ordering.deliveryAddress')}</Text>
          <AddressPicker
            addresses={addresses ?? []}
            value={effectiveAddressId}
            onChange={setMain}
            onAdd={() => setAddressFormFor('all')}
          />
          <MealAddressPicker
            meals={ctx.meals}
            addresses={addresses ?? []}
            mainId={effectiveAddressId}
            own={own}
            onChange={setMeal}
            onAdd={setAddressFormFor}
            className="mt-4"
          />
        </View>

        {/* 4 — Payment: card by default; bKash / Nagad when offered. */}
        {options.length > 0 ? (
          <View className="mt-6 px-5">
            <Text className="mb-3 text-sm font-bold text-text-primary">
              {t('ordering.order.howToPay')}
            </Text>
            <PaymentMethodPicker options={options} value={chosen} onChange={setPicked} />
          </View>
        ) : null}

        {/* Summary */}
        <View className="mt-6 px-5">
          <Card>
            <View className="p-5">
              <Text className="text-base font-bold text-text-primary">{t('account.renewal.summary')}</Text>
              <Text className="mt-1 text-xs text-text-secondary">
                {selected
                  ? t('account.renewal.summaryDates', {
                      start: formatLongDate(startDate),
                      days: t('common.units.day', { count: selected.duration_days }),
                    })
                  : '—'}
              </Text>
              <Separator className="my-4" />
              <View className="flex-row items-center justify-between">
                <Text className="text-base font-bold text-text-primary">{t('builder.checkout.planPrice')}</Text>
                <Text className="text-xl font-bold text-brand-500">{formatMoney(ctx.price)}</Text>
              </View>
            </View>
          </Card>
        </View>
      </ScrollView>

      <View className="border-t border-border px-5 pb-6 pt-4">
        {unavailable ? (
          <View testID="renew-unavailable" accessibilityRole="alert" className="mb-3 rounded-2xl bg-warning-soft px-4 py-3">
            <Text className="text-xs text-warning">{t('ordering.pricing.unavailable')}</Text>
          </View>
        ) : null}
        <ChargeSummary
          price={ctx.price}
          fee={cardFee}
          total={charged}
          testID="renew"
          breakdown={breakdown}
          note={isPlaceholderData ? t('ordering.pricing.working') : undefined}
        />
        <Button
          testID="renew-submit"
          label={
            needsAddress
              ? t('builder.checkout.addAddress')
              : ctx.restart
                ? t('account.renewal.restartFor', { amount: formatMoney(charged) })
                : t('account.renewal.renewFor', { amount: formatMoney(charged) })
          }
          size="lg"
          loading={renew.isPending}
          disabled={needsAddress ? false : !canSubmit}
          onPress={needsAddress ? () => setAddressFormFor('all') : submit}
        />
      </View>

      <AddressFormSheet
        open={addressFormFor !== null}
        onClose={() => setAddressFormFor(null)}
        onSaved={(saved) =>
          typeof addressFormFor === 'number' ? setMeal(addressFormFor, saved.id) : setMain(saved.id)
        }
      />
    </SafeAreaView>
  );
}

/** An open renewal as the next-cycle card shows it. */
function asNextCycle(s: Subscription): NextCycle {
  return {
    id: s.id,
    order_number: s.order_number,
    status: s.status,
    plan: s.plan ? { id: s.plan.id, name: s.plan.name, duration_days: s.plan.duration_days } : null,
    start_date: s.start_date,
    end_date: s.end_date,
    price_paid: s.price_paid,
    awaiting_acceptance: s.awaiting_acceptance,
    cash_to_collect: s.cash_to_collect,
    payment: s.payment,
  };
}

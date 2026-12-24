import { useRouter, type Href } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  KitchenVideosRail,
  OfflineBanner,
  PlanCard,
  PromoCarousel,
  PromoCodeStrip,
} from '@/components/shared';
import { PlanJourney } from '@/components/subscribe/PlanJourney';
import { Button, Card, ErrorState, SkeletonCard } from '@/components/ui';
import type { Plan } from '@/lib/api/types/catalog';
import { FAQS, HOW_IT_WORKS } from '@/lib/constants/marketing';
import {
  FALLBACK_HOME_LAYOUT,
  useBuilderOptions,
  useFeaturedPlanId,
  useHomeLayout,
  usePlans,
} from '@/lib/query/hooks';
import { useCartStore } from '@/lib/store';
import { cn, formatMoney } from '@/lib/utils';

/** The two questions people ask before subscribing: skipping, and changing meals. */
const PLAN_FAQS = FAQS.slice(1, 3);

const perDayOf = (plan: Plan) => (plan.duration_days > 0 ? plan.price / plan.duration_days : 0);

/** The lowest price per day; null with nothing to compare it to. */
function bestValueOf(plans: Plan[]): number | null {
  const priced = plans.filter((p) => perDayOf(p) > 0);
  if (priced.length < 2) return null;
  const cheapest = priced.reduce((best, p) => (perDayOf(p) < perDayOf(best) ? p : best));
  return priced.some((p) => perDayOf(p) > perDayOf(cheapest)) ? cheapest.id : null;
}

/**
 * Plans tab.
 *
 * The guided questions come first — allergies, meals, days, type.
 * Every active plan is listed below them for who does not want to customise;
 * one that may hold food the customer avoids is marked. Everything here works without an account; signing in waits until
 * checkout. Below it: the admin's offers, how a subscription works, the kitchen
 * on video and the questions people always ask.
 *
 * If the questions cannot be loaded, the plain list of plans takes their place.
 */
export default function PlansScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const options = useBuilderOptions();
  const { data: cmsLayout, refetch: refetchHome } = useHomeLayout();
  const layout = cmsLayout ?? FALLBACK_HOME_LAYOUT;

  const source = useCartStore((s) => s.source);
  const scroll = useRef<ScrollView>(null);
  const { data: featuredId } = useFeaturedPlanId();
  const { refetch: refetchPlans } = usePlans();

  const openPlan = (plan: Plan) =>
    router.push({ pathname: '/plan/[id]', params: { id: String(plan.id) } });

  const onRefresh = () => {
    options.refetch();
    refetchPlans();
    refetchHome();
  };

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['top', 'left', 'right']}>
      <OfflineBanner />

      <ScrollView
        ref={scroll}
        className="flex-1"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={
          <RefreshControl
            refreshing={options.isFetching && !options.isLoading}
            onRefresh={onRefresh}
          />
        }
      >
        <View className="px-5 pt-4">
          <Text className="text-2xl font-bold text-text-primary">{t('catalog.plans.title')}</Text>
          <Text className="mt-1 text-sm text-text-secondary">{t('catalog.plans.subtitle')}</Text>
        </View>

        {source ? (
          <Card
            testID="continue-draft"
            onPress={() => router.push('/subscribe' as Href)}
            className="mx-5 mt-4 border-brand-500 bg-brand-50"
          >
            <View className="flex-row items-center gap-3 p-4">
              <View className="flex-1">
                <Text className="text-sm font-bold text-text-primary">
                  {t('builder.draft.title')}
                </Text>
                <Text numberOfLines={1} className="mt-0.5 text-xs text-text-secondary">
                  {source.kind === 'plan' ? source.name : t('builder.ownPlan')}
                </Text>
              </View>
              <Text className="text-sm font-bold text-brand-700">
                {t('common.actions.continue')}
              </Text>
            </View>
          </Card>
        ) : null}

        <View className="mb-8 mt-5">
          {options.data ? (
            <PlanJourney
              options={options.data}
              onMakeOwn={() => scroll.current?.scrollTo({ y: 0, animated: true })}
              footer={(plans) =>
                plans.length > 1 ? (
                  <ComparePlans
                    plans={plans}
                    bestValueId={bestValueOf(plans)}
                    featuredId={featuredId ?? null}
                    onOpen={openPlan}
                  />
                ) : null
              }
            />
          ) : options.isLoading ? (
            <View className="px-5">
              <SkeletonCard />
            </View>
          ) : (
            <PlainPlans
              error={options.error}
              retrying={options.isFetching}
              onRetry={options.refetch}
              onOpen={openPlan}
            />
          )}
        </View>

        {/* The admin's current offers — the same banners Home shows. */}
        <PromoCarousel banners={layout.promoBanners} heading={layout.promoHeading} />
        <PromoCodeStrip
          codes={layout.promoCodes}
          heading={layout.promoCodesContent?.heading}
          subheading={layout.promoCodesContent?.subheading}
          className="mb-5"
        />

        <HowItWorks />

        <KitchenVideosRail
          className="mt-8"
          title={t('catalog.plans.kitchenTitle')}
          subtitle={t('catalog.plans.kitchenSubtitle')}
          limit={5}
        />

        <PlanFaq />

        <View className="mt-8 px-5">
          <Card className="bg-surface-secondary">
            <View className="p-5">
              <Text className="text-base font-bold text-text-primary">
                {t('catalog.plans.notReady.title')}
              </Text>
              <Text className="mt-1 text-sm leading-5 text-text-secondary">
                {t('catalog.plans.notReady.body')}
              </Text>
              <Button
                label={t('catalog.plans.notReady.cta')}
                variant="outline"
                className="mt-4 bg-surface"
                onPress={() => router.push('/(tabs)/foods')}
              />
            </View>
          </Card>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** The questions could not be loaded: say so, and still show what is on sale. */
function PlainPlans({
  error,
  retrying,
  onRetry,
  onOpen,
}: {
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
  onOpen: (plan: Plan) => void;
}) {
  const { data: plans } = usePlans();
  return (
    <View>
      <ErrorState error={error} onRetry={onRetry} retrying={retrying} />
      <View className="gap-5 px-5">
        {(plans ?? []).map((plan) => (
          <PlanCard key={plan.id} plan={plan} onPress={onOpen} />
        ))}
      </View>
    </View>
  );
}

function SectionHeading({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <View className="mb-3">
      <Text className="text-xs font-bold uppercase tracking-wider text-brand-500">{eyebrow}</Text>
      <Text className="mt-1 text-lg font-bold text-text-primary">{title}</Text>
    </View>
  );
}

/** Every plan in one table: length, price per day and the total. */
function ComparePlans({
  plans,
  bestValueId,
  featuredId,
  onOpen,
}: {
  plans: Plan[];
  bestValueId: number | null;
  featuredId: number | null;
  onOpen: (plan: Plan) => void;
}) {
  const { t } = useTranslation();
  return (
    <View className="mt-8 px-5">
      <SectionHeading
        eyebrow={t('catalog.plans.compare.eyebrow')}
        title={t('catalog.plans.compare.title')}
      />

      <Card>
        <View className="flex-row bg-surface-muted px-4 py-2.5">
          <Text className="flex-1 text-[11px] font-bold uppercase text-text-muted">
            {t('catalog.plans.compare.plan')}
          </Text>
          <Text className="w-12 text-end text-[11px] font-bold uppercase text-text-muted">
            {t('catalog.plans.compare.days')}
          </Text>
          <Text className="w-20 text-end text-[11px] font-bold uppercase text-text-muted">
            {t('catalog.plans.compare.perDay')}
          </Text>
          <Text className="w-24 text-end text-[11px] font-bold uppercase text-text-muted">
            {t('catalog.plans.compare.total')}
          </Text>
        </View>

        {plans.map((plan, index) => {
          const tag =
            plan.id === featuredId
              ? t('catalog.plans.compare.popular')
              : plan.id === bestValueId
                ? t('catalog.plan.bestValue')
                : null;
          return (
            <Pressable
              key={plan.id}
              accessibilityRole="button"
              accessibilityLabel={t('catalog.plans.compare.rowA11y', {
                name: plan.name,
                days: t('common.units.day', { count: plan.duration_days }),
                perDay: formatMoney(perDayOf(plan)),
                total: formatMoney(plan.price),
              })}
              onPress={() => onOpen(plan)}
              className={cn(
                'flex-row items-center px-4 py-3 active:bg-surface-muted',
                index > 0 && 'border-t border-border',
              )}
            >
              <View className="flex-1 pe-2">
                <Text numberOfLines={1} className="text-sm font-bold text-text-primary">
                  {plan.name}
                </Text>
                {plan.short_description ? (
                  <Text numberOfLines={1} className="mt-0.5 text-[11px] text-text-muted">
                    {plan.short_description}
                  </Text>
                ) : null}
                {tag ? (
                  <Text className="mt-0.5 text-[11px] font-semibold text-brand-500">{tag}</Text>
                ) : null}
              </View>
              <Text className="w-12 text-end text-sm text-text-secondary">
                {plan.duration_days}
              </Text>
              <Text
                className={cn(
                  'w-20 text-end text-sm',
                  plan.id === bestValueId ? 'font-bold text-success' : 'text-text-secondary',
                )}
              >
                {formatMoney(perDayOf(plan))}
              </Text>
              <Text className="w-24 text-end text-sm font-bold text-text-primary">
                {formatMoney(plan.price)}
              </Text>
            </Pressable>
          );
        })}
      </Card>
    </View>
  );
}

function HowItWorks() {
  const { t } = useTranslation();
  return (
    <View className="mt-8 px-5">
      <SectionHeading
        eyebrow={t('home.howItWorks.eyebrow')}
        title={t('catalog.plans.howItWorksTitle')}
      />

      <View className="flex-row flex-wrap gap-3">
        {HOW_IT_WORKS.map((step) => (
          <Card key={step.n} className="w-[48%]">
            <View className="p-4">
              <View className="h-8 w-8 items-center justify-center rounded-full bg-brand-50">
                <Text className="text-xs font-bold text-brand-700">{step.n}</Text>
              </View>
              <Text className="mt-3 text-sm font-bold text-text-primary">{t(step.title)}</Text>
              <Text numberOfLines={4} className="mt-1 text-[11px] leading-4 text-text-secondary">
                {t(step.body)}
              </Text>
            </View>
          </Card>
        ))}
      </View>
    </View>
  );
}

function PlanFaq() {
  const [open, setOpen] = useState<number | null>(null);
  const { t } = useTranslation();

  return (
    <View className="mt-8 px-5">
      <SectionHeading eyebrow={t('home.faq.eyebrow')} title={t('catalog.plans.faqTitle')} />

      <View className="gap-2">
        {PLAN_FAQS.map((faq, index) => {
          const expanded = open === index;
          return (
            <Pressable
              key={faq.q}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setOpen(expanded ? null : index)}
              className="rounded-2xl border border-border bg-surface px-4 py-3.5 active:opacity-80"
            >
              <View className="flex-row items-center gap-3">
                <Text className="flex-1 text-sm font-bold text-text-primary">{t(faq.q)}</Text>
                <Text className="text-base text-text-muted">{expanded ? '−' : '+'}</Text>
              </View>
              {expanded ? (
                <Text className="mt-2 text-xs leading-5 text-text-secondary">{t(faq.a)}</Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

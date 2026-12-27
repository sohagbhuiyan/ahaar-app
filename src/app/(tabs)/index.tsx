import { Fragment, useCallback, useState } from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AhaarLogo,
  BannerSlider,
  CartButton,
  CategoryRail,
  ClosingCta,
  DeliveryCoverage,
  FaqSection,
  FoodCard,
  HomeHero,
  HowItWorksSection,
  KitchenVideosRail,
  LanguageSwitcher,
  LocationSheet,
  NotificationBell,
  OfflineBanner,
  PackageCard,
  PlanCard,
  PlanTrustStrip,
  PROMO_ASPECT,
  PromoCarousel,
  PromoCodeStrip,
  RenewPromptCard,
  SubscriptionProgressCard,
  SubscriptionSummaryCard,
  TestimonialsSection,
  WhyAhaarSection,
} from '@/components/shared';
import {
  Avatar,
  Button,
  EmptyState,
  Skeleton,
  SkeletonCard,
  StaggerItem,
} from '@/components/ui';
import type {
  CatalogSectionContent,
  CtaContent,
  FaqContent,
  HeadingContent,
  HeroContent,
  HomeSection,
  PromoContent,
  TestimonialsContent,
} from '@/lib/api/types/home';
import {
  FALLBACK_HOME_LAYOUT,
  useCategoryTiles,
  useCurrentSubscription,
  useFeaturedPlanId,
  useFirstLocationPrompt,
  useMenu,
  useHomeLayout,
  useIsSignedIn,
  useMediaVideos,
  usePackages,
  usePlans,
  useProfile,
  useTodaysDelivery,
} from '@/lib/query/hooks';
import { useAuthPromptStore, useCurrentUser, useFilterStore } from '@/lib/store';
import { MakeOwnCard } from '@/components/subscribe/MakeYourOwn';
import { orderingState } from '@/lib/api/endpoints/ordering';
import { useAddMealBox } from '@/lib/hooks/useAddMealBox';
import { useOrderingStatus } from '@/lib/query/hooks/useOrdering';
import { cmsHeading, cmsText } from '@/lib/cms';
import { homeBlocks } from '@/lib/homeOrder';
import { todayISO } from '@/lib/utils';

/**
 * Home.
 *
 * Several independent queries run in parallel — each renders as it lands, so a
 * slow one never blocks the rest of the screen. Today's delivery is derived
 * from the cached delivery list rather than fetched separately, so Home and the
 * Menu tab can't disagree about what is arriving today.
 *
 * Readable signed out. The subscription-shaped parts simply don't render
 * without a session (their queries are disabled), and what remains is the
 * public catalogue plus an invitation — no wall, no redirect.
 *
 * ── Layout ──────────────────────────────────────────────────────────────────
 * Two halves. The top is pinned and is this customer's own: the greeting and,
 * for a running (active or paused) plan, one compact progress card — day X of
 * Y, meals delivered, the next delivery, one hint, today's meals folded inside.
 * Nothing the admin does can move it, because it is not marketing. Signed out
 * (or without a plan) there is no card, and the slider leads.
 *
 * Everything below comes from `GET /home?platform=app` — the same admin panel
 * (Content → Layout & Copy, "Mobile app"): which sections appear, in what
 * order, and their copy. Seeded order: the banner slider, meal plans, dishes
 * (meal boxes pinned behind them), then hero, categories, kitchen videos and
 * the pitch. See `homeBlocks` for where the non-CMS blocks ride.
 *
 * The CMS is additive, never load-bearing: `FALLBACK_HOME_LAYOUT` and an older
 * API both yield a complete screen from shipped copy, so an API problem costs
 * the promos, not the shop.
 */
export default function HomeScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const today = todayISO();

  const signedIn = useIsSignedIn();
  const promptLogin = useAuthPromptStore((s) => s.prompt);
  const addMealBox = useAddMealBox();
  const { off: boxesOff } = orderingState(useOrderingStatus({ poll: true }).data, { dishes: false, boxes: true });

  const sessionUser = useCurrentUser();
  const { data: profile } = useProfile();

  const {
    data: subscription,
    isLoading: subLoading,
    isFetching: subFetching,
    refetch: refetchSub,
  } = useCurrentSubscription();

  // Plural: a subscription covers every meal its plan serves, so "today" is up
  // to three deliveries, in time-of-day order.
  const { deliveries: todaysMeals, data: subscriptionDeliveries } = useTodaysDelivery(
    subscription?.id,
    today,
  );
  // The progress card is for a plan that is running; a paused one still is.
  const runningSubscription =
    subscription && (subscription.status === 'active' || subscription.status === 'paused')
      ? subscription
      : null;

  const { data: plans, isLoading: plansLoading, refetch: refetchPlans } = usePlans();
  const { data: packages, refetch: refetchPackages } = usePackages();
  const categories = useCategoryTiles();
  const { data: featuredId } = useFeaturedPlanId();
  const { data: foods, refetch: refetchFoods } = useMenu();
  const { refetch: refetchVideos } = useMediaVideos();

  const { data: cmsLayout, refetch: refetchHome } = useHomeLayout();
  const layout = cmsLayout ?? FALLBACK_HOME_LAYOUT;

  // Where the food goes. Managed from the Account tab ("Delivery location");
  // Home only offers it once a session (and after each sign-in) while nothing
  // is set, so a first order is never blocked on finding the setting.
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  const openLocationSheet = useCallback(() => setLocationSheetOpen(true), []);
  useFirstLocationPrompt(openLocationSheet);

  const displayName = profile?.name ?? sessionUser?.name ?? '';
  const firstName = displayName.split(' ')[0];

  const onRefresh = () => {
    refetchSub();
    refetchPlans();
    refetchFoods();
    refetchHome();
    refetchPackages();
    refetchVideos();
  };

  /**
   * Open the Foods tab already filtered to a category.
   *
   * The filter store is the same one the Foods screen's chip row drives, so the
   * chip for this category is highlighted on arrival and clearing it there
   * behaves exactly as it would if the customer had tapped it themselves.
   * An older search or filter is dropped first, or the category could look empty.
   */
  const openCategory = (slug: string) => {
    const filters = useFilterStore.getState();
    filters.reset();
    filters.setCategory(slug);
    router.push('/(tabs)/foods');
  };

  const blocks = homeBlocks(layout.sections);

  /** Meal boxes — bundles from /admin/catalog/packages, bought outright. */
  const mealBoxes =
    packages && packages.length > 0 ? (
      <View className="mt-6">
        <SectionHeader
          title={t('home.mealBoxes.title')}
          subtitle={t('home.mealBoxes.subtitle')}
          actionLabel={t('common.actions.seeAll')}
          onAction={() => router.push('/packages')}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 12, paddingHorizontal: 20 }}
          style={{ flexGrow: 0 }}
        >
          {packages.map((pkg, index) => (
            <StaggerItem key={pkg.id} index={index}>
              <PackageCard
                pkg={pkg}
                className="w-64"
                onAdd={addMealBox}
                addOff={boxesOff}
                onPress={() =>
                  router.push({
                    pathname: '/package/[id]',
                    params: { id: String(pkg.id) },
                  })
                }
              />
            </StaggerItem>
          ))}
        </ScrollView>
      </View>
    ) : null;

  const renderSection = (section: HomeSection) => {
    switch (section.type) {
      case 'hero':
        return <HomeHero content={section.content as HeroContent | null} className="mt-6" />;

      // The app's own slider: pictures and short videos, auto-advancing.
      case 'promo_app':
        return (
          <BannerSlider
            banners={section.banners}
            heading={cmsText((section.content as PromoContent | null)?.heading) || null}
            aspectRatio={PROMO_ASPECT.promo_app}
            className="mt-4"
          />
        );

      case 'promo_top':
      case 'promo_mid':
        return (
          <PromoCarousel
            banners={section.banners}
            heading={cmsText((section.content as PromoContent | null)?.heading) || null}
            aspectRatio={PROMO_ASPECT[section.type]}
            className="mt-6"
          />
        );

      case 'promo_codes': {
        const content = section.content as HeadingContent | null;
        return (
          <PromoCodeStrip
            codes={section.codes}
            heading={content?.heading}
            subheading={content?.subheading}
            className="mt-6"
          />
        );
      }

      // Explore by category — the admin's own categories, each opening the
      // Foods tab filtered to it. The coarser choice before the dish rail: pick
      // a craving, then pick a dish.
      case 'category_showcase': {
        if (categories.length === 0) return null;
        const copy = cmsHeading(section.content as HeadingContent | null, {
          title: t('home.categories.title'),
          subtitle: t('home.categories.subtitle'),
        });
        return (
          <View className="mt-6">
            <SectionHeader
              {...copy}
              actionLabel={t('common.actions.seeAll')}
              onAction={() => router.push('/(tabs)/foods')}
            />
            <CategoryRail categories={categories} onSelect={openCategory} />
          </View>
        );
      }

      // Popular dishes — the fastest route to an order.
      case 'featured_menu': {
        const content = section.content as CatalogSectionContent | null;
        const items = (foods ?? []).slice(0, content?.limit ?? 6);
        if (items.length === 0) return null;
        const copy = cmsHeading(content, { title: t('home.popularDishes.title') });
        return (
          <View className="mt-6">
            <SectionHeader
              {...copy}
              actionLabel={t('common.actions.seeAll')}
              onAction={() => router.push('/(tabs)/foods')}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 12, paddingHorizontal: 20 }}
              style={{ flexGrow: 0 }}
            >
              {items.map((item) => (
                <FoodCard
                  key={item.id}
                  item={item}
                  layout="grid"
                  className="w-44"
                  onPress={() => router.push(`/food/${item.id}`)}
                />
              ))}
            </ScrollView>
          </View>
        );
      }

      // Kitchen videos — two by default; "See all" opens the Media tab. Renders
      // nothing until the kitchen has posted one.
      case 'media_videos': {
        const content = section.content as CatalogSectionContent | null;
        const copy = cmsHeading(content, {
          title: t('home.kitchen.title'),
          subtitle: t('home.kitchen.subtitle'),
        });
        return (
          <KitchenVideosRail
            layout="stack"
            {...copy}
            limit={content?.limit ?? 2}
            className="mt-6"
          />
        );
      }

      case 'plans': {
        const content = section.content as CatalogSectionContent | null;
        const promoted = (plans ?? []).slice(0, content?.limit ?? 2);
        const copy = cmsHeading(content, { title: t('home.popularPlans.title') });
        return (
          <View className="mt-6">
            <SectionHeader
              {...copy}
              actionLabel={t('common.actions.seeAll')}
              onAction={() => router.push('/(tabs)/plans')}
            />

            <View className="gap-4 px-5">
              {plansLoading ? (
                <>
                  <SkeletonCard />
                  <SkeletonCard />
                </>
              ) : promoted.length === 0 ? (
                <EmptyState
                  title={t('home.popularPlans.emptyTitle')}
                  description={t('home.popularPlans.emptyDescription')}
                />
              ) : (
                promoted.map((plan) => (
                  <PlanCard
                    key={plan.id}
                    plan={plan}
                    featured={plan.id === featuredId}
                    onPress={() =>
                      router.push({
                        pathname: '/plan/[id]',
                        params: { id: String(plan.id) },
                      })
                    }
                  />
                ))
              )}
            </View>

            <MakeOwnCard
              onPress={() => router.push('/(tabs)/plans')}
              className="mx-5 mt-4"
            />

            {promoted.length > 0 ? <PlanTrustStrip className="mt-5 px-5" /> : null}
          </View>
        );
      }

      case 'how_it_works':
        return (
          <HowItWorksSection content={section.content as HeadingContent | null} className="mt-8" />
        );

      case 'why_us':
        return (
          <WhyAhaarSection content={section.content as HeadingContent | null} className="mt-8" />
        );

      case 'testimonials':
        return (
          <TestimonialsSection
            content={section.content as TestimonialsContent | null}
            className="mt-8"
          />
        );

      case 'faq':
        return <FaqSection content={section.content as FaqContent | null} className="mt-8" />;

      case 'cta':
        return <ClosingCta content={section.content as CtaContent | null} className="mt-8" />;

      default:
        return null;
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['top', 'left', 'right']}>
      {/* Sticky top bar: outside the ScrollView, flush under the safe area.
          Brand at the start; basket, language and the bell at the end (right,
          or left in Arabic: the row mirrors with RTL). The delivery location
          lives in the Account tab. */}
      <View
        testID="home-header"
        className="h-14 flex-row items-center gap-2 border-b border-border bg-surface pl-4 pr-3"
      >
        <AhaarLogo height={46} />
        <View className="flex-1" />
        <CartButton />
        <LanguageSwitcher />
        <NotificationBell />
      </View>
      <OfflineBanner />

      <ScrollView
        className="flex-1 bg-surface-muted"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={
          <RefreshControl refreshing={subFetching && !subLoading} onRefresh={onRefresh} />
        }
      >
        {/* Greeting */}
        <Animated.View
          entering={FadeInDown.duration(400)}
          className="flex-row items-center justify-between px-5 pb-4 pt-4"
        >
          <View className="flex-1">
            <Text className="text-sm text-text-secondary">
              {firstName
                ? t(greetingKeyForNow(), { name: firstName })
                : t('home.greeting.welcome')}
            </Text>
            <Text className="text-2xl font-bold text-text-primary">
              {t('home.greeting.headline')}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={signedIn ? t('home.yourAccount') : t('common.actions.signIn')}
            onPress={() =>
              signedIn
                ? router.push('/profile')
                : promptLogin(t('home.prompt.profile'))
            }
            className="active:opacity-70"
          >
            <Avatar name={displayName} size="md" />
          </Pressable>
        </Animated.View>

        {/* This customer's plan, compact. Nothing for guests or non-subscribers:
            the slider and the plans right below it are their invitation. */}
        {signedIn && subLoading ? (
          <View className="px-5">
            <Skeleton className="h-28 w-full" />
          </View>
        ) : runningSubscription ? (
          <Animated.View entering={FadeInDown.delay(120).duration(400)} className="px-5">
            <SubscriptionProgressCard
              subscription={runningSubscription}
              deliveries={subscriptionDeliveries}
              todaysMeals={todaysMeals}
              today={today}
              onOpen={() =>
                router.push({
                  pathname: '/subscriptions/[id]',
                  params: { id: String(runningSubscription.id) },
                })
              }
              onOpenToday={() => router.push('/deliveries')}
            />
            {/* From 3 days before the end: one tap to keep the meals coming. */}
            <RenewPromptCard subscription={runningSubscription} compact className="mt-3" />
          </Animated.View>
        ) : subscription?.status === 'pending' ? (
          // Awaiting payment: still worth surfacing, with the way to finish it.
          <View className="px-5">
            <SubscriptionSummaryCard subscription={subscription}>
              <Button
                label={t('common.actions.manage')}
                variant="outline"
                size="sm"
                onPress={() => router.push('/subscriptions')}
              />
            </SubscriptionSummaryCard>
          </View>
        ) : subscription && (subscription.status === 'completed' || subscription.status === 'cancelled') ? (
          // Back from a trip: restart the last plan in one tap.
          <View className="px-5">
            <RenewPromptCard subscription={subscription} compact />
          </View>
        ) : null}

        {/* Everything below follows the admin's app layout. */}
        {blocks.map((block) => (
          <Fragment key={block.key}>
            {block.kind === 'section'
              ? renderSection(block.section)
              : block.kind === 'meal_boxes'
                ? mealBoxes
                : <DeliveryCoverage className="mt-8" />}
          </Fragment>
        ))}
      </ScrollView>

      <LocationSheet
        open={locationSheetOpen}
        onClose={() => setLocationSheetOpen(false)}
      />
    </SafeAreaView>
  );
}

/** "Good morning" / "Good afternoon" / "Good evening" key, by the device clock. */
function greetingKeyForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'home.greeting.morning';
  if (hour < 17) return 'home.greeting.afternoon';
  return 'home.greeting.evening';
}

function SectionHeader({
  eyebrow,
  title,
  subtitle,
  actionLabel,
  onAction,
}: {
  /** Optional CMS label above the title. Empty string renders nothing. */
  eyebrow?: string;
  title: string;
  /** Optional CMS sub-heading. Empty string renders nothing. */
  subtitle?: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <View className="mb-3 px-5">
      {eyebrow ? (
        <Text className="text-xs font-bold uppercase tracking-wider text-brand-500">
          {eyebrow}
        </Text>
      ) : null}
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 text-lg font-bold text-text-primary">{title}</Text>
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}>
          <Text className="text-sm font-bold text-brand-500">{actionLabel}</Text>
        </Pressable>
      </View>
      {subtitle ? (
        <Text className="mt-0.5 text-sm text-text-secondary">{subtitle}</Text>
      ) : null}
    </View>
  );
}

import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { FoodImage, OfflineBanner, ScreenHeader } from "@/components/shared";
import { BoxDetails, type OpenBox } from "@/components/subscribe/BoxDetails";
import { DishList } from "@/components/subscribe/BoxOption";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Separator,
  Skeleton,
  SkeletonText,
} from "@/components/ui";
import type {
  PlanBoxDay,
  PlanScheduleDay,
  PlanScheduleItem,
} from "@/lib/api/types/catalog";
import { isNotFound } from "@/lib/api/types/common";
import { boxSuits } from "@/lib/constants/diet";
import { planUnavailable } from "@/lib/plans";
import { usePlan, useProfile } from "@/lib/query/hooks";
import { slotWindow } from "@/lib/slots";
import { useCartStore } from "@/lib/store";
import { allAllergies } from "@/lib/subscriptionBuilder";
import { cn, formatMoney, isoWeekdayForDate, todayISO } from "@/lib/utils";

const DESCRIPTION_PREVIEW_LENGTH = 100;

/**
 * Plan detail — the whole repeating week, before committing to it.
 *
 * `GET /plans/{id}` is the only endpoint that returns `schedule` and `quotas`
 * (the listing loads `slots` alone), so this is the screen that can answer the
 * two questions a subscriber actually has: what arrives on a Tuesday, and how
 * often may I have the fish.
 *
 * Public: no session needed to read any of it. The sign-in ask comes at
 * checkout, which is where money starts changing hands.
 */
export default function PlanDetailScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data: plan, isLoading, isError, error, refetch } = usePlan(id);
  const choosePlan = useCartStore((s) => s.choosePlan);

  // Open on today's weekday when the plan serves it — the customer's most
  // likely reference point — otherwise the first day it does serve.
  const todayWeekday = isoWeekdayForDate(todayISO());
  const [openDay, setOpenDay] = useState<number | null>(null);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);

  // Memoised so the empty-array fallback isn't a fresh identity on every
  // render, which would defeat the `activeDay` memo below.
  const schedule = useMemo(() => plan?.schedule ?? [], [plan]);

  // A plan of meal boxes shows the boxes on offer; its `schedule` would only
  // name the first one.
  const boxMenu = plan?.box_menu?.length ? plan.box_menu : null;

  const activeDay = useMemo(() => {
    if (schedule.length === 0) return null;
    if (openDay !== null) {
      return schedule.find((d) => d.day_number === openDay) ?? schedule[0];
    }
    return schedule.find((d) => d.day_number === todayWeekday) ?? schedule[0];
  }, [schedule, openDay, todayWeekday]);

  const onSubscribe = () => {
    if (!plan) return;
    choosePlan({
      kind: "plan",
      planId: plan.id,
      name: plan.name,
      days: plan.duration_days,
    });
    router.push("/subscribe" as Href);
  };

  const openDish = (menuItemId: number) =>
    router.push({ pathname: "/food/[id]", params: { id: String(menuItemId) } });

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t("catalog.planDetail.title")} />
        <View className="gap-4 p-5">
          <Skeleton className="h-40 w-full" />
          <SkeletonText lines={5} />
        </View>
      </SafeAreaView>
    );
  }

  if (isError || !plan) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t("catalog.planDetail.title")} />
        {isNotFound(error) ? (
          // Unpublished (or deleted) since it was listed — not a failure, so
          // no "try again", just a way back to what is on offer.
          <EmptyState
            title={t("catalog.planDetail.notFoundTitle")}
            description={t("catalog.planDetail.notFoundDescription")}
            actionLabel={t("home.invite.browsePlans")}
            onAction={() => router.replace("/(tabs)/plans")}
            className="flex-1 justify-center"
          />
        ) : (
          <ErrorState
            error={error}
            onRetry={refetch}
            className="flex-1 justify-center"
          />
        )}
      </SafeAreaView>
    );
  }

  const perDay = plan.duration_days > 0 ? plan.price / plan.duration_days : 0;
  // `slots` is `whenLoaded` on the resource: absent means the API wasn't asked,
  // which is not the same as "this plan serves no meals".
  const mealCount = plan.slots?.length ?? 0;
  const description = plan.description ?? "";
  const isTruncatable = description.length > DESCRIPTION_PREVIEW_LENGTH;

  const getPreview = (text: string) => {
    const sliced = text.slice(0, DESCRIPTION_PREVIEW_LENGTH);
    const lastSpace = sliced.lastIndexOf(" ");
    // word er majhkhane jeno na kate
    return (lastSpace > 0 ? sliced.slice(0, lastSpace) : sliced)
      .trimEnd()
      .replace(/[.,;:!?।-]+$/, "");
  };

  const toggleLabel = descriptionExpanded
    ? t("common.actions.showLess")
    : t("common.actions.showMore");

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScreenHeader
        title={plan.name}
        subtitle={t("common.units.day", { count: plan.duration_days })}
      />
      <OfflineBanner />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        <FoodImage
          uri={plan.image_url}
          label={plan.name}
          glyphSize="lg"
          className="h-48 w-full"
          testID="plan-hero"
        />

        <View className="px-5 pt-5">
          {/* The card's one-liner, so the plan reads the same here as where it
              was picked. */}
          {plan.short_description ? (
            <Text
              testID="plan-short-description"
              className="mb-3 text-base font-semibold leading-6 text-brand-700"
            >
              {plan.short_description}
            </Text>
          ) : null}

          <View className="flex-row items-stretch gap-0.5">
            <View className="flex-1 justify-center">
              <Text className="text-2xl font-bold text-text-primary">
                {formatMoney(plan.price)}
              </Text>
            </View>

            <View className="flex-[1.7] flex-row overflow-hidden rounded-xl border border-border bg-surface">
              <GlanceStat
                value={String(plan.duration_days)}
                label={t("catalog.plan.stat.days", {
                  count: plan.duration_days,
                })}
              />
              <GlanceStat
                value={mealCount > 0 ? String(mealCount) : "—"}
                label={t("catalog.planDetail.mealsADay", { count: mealCount })}
              />
              <GlanceStat
                value={formatMoney(perDay).replace("SAR ", "")}
                label={t("common.units.perDay")}
                last
              />
            </View>
          </View>

          {plan.description ? (
            <View className="mt-3">
              <Text
                testID="plan-description"
                className="text-sm leading-5 text-text-secondary"
              >
                {descriptionExpanded || !isTruncatable
                  ? description
                  : `${getPreview(description)}… `}
                {descriptionExpanded && isTruncatable ? " " : null}

                {isTruncatable ? (
                  <Text
                    testID="plan-description-toggle"
                    accessibilityRole="button"
                    accessibilityLabel={toggleLabel}
                    accessibilityState={{ expanded: descriptionExpanded }}
                    onPress={() =>
                      setDescriptionExpanded((expanded) => !expanded)
                    }
                    suppressHighlighting
                    className="text-sm font-semibold text-brand-700"
                  >
                    {toggleLabel}
                  </Text>
                ) : null}
              </Text>
            </View>
          ) : null}

          {/* Meals covered. Absent `slots` means the API wasn't asked — say
              nothing rather than claim the plan covers none. */}
          {plan.slots && plan.slots.length > 0 ? (
            <View className="mt-2 flex-row flex-wrap gap-2">
              {plan.slots.map((slot) => (
                <Badge
                  key={slot.id}
                  label={[slot.name, slotWindow(slot)]
                    .filter(Boolean)
                    .join(" · ")}
                  variant="brand"
                />
              ))}
            </View>
          ) : null}

          {/* <View className="mt-4 rounded-2xl bg-surface-muted px-4 py-3">
            <Text className="text-xs text-text-secondary">
              {mealCount > 1 ? (
                <Trans
                  i18nKey="catalog.planDetail.coversAll"
                  count={mealCount}
                  values={{
                    days: t("common.units.day", { count: plan.duration_days }),
                  }}
                  components={{ b: <Text className="font-bold" /> }}
                />
              ) : (
                <Trans
                  i18nKey="catalog.planDetail.coversEvery"
                  values={{
                    days: t("common.units.day", { count: plan.duration_days }),
                  }}
                  components={{ b: <Text className="font-bold" /> }}
                />
              )}
            </Text>
          </View> */}
        </View>

        {/* The week */}
        {boxMenu ? (
          <BoxMenu days={boxMenu} today={todayWeekday} />
        ) : schedule.length > 0 ? (
          <View className="mt-0">
            <Text className="mb-3 px-5 text-lg font-bold text-text-primary">
              {t("catalog.planDetail.eachDay")}
            </Text>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
              style={{ flexGrow: 0 }}
            >
              {schedule.map((day) => {
                const active = day.day_number === activeDay?.day_number;
                return (
                  <Pressable
                    key={day.day_number}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => setOpenDay(day.day_number)}
                    className={cn(
                      "rounded-2xl px-4 py-2",
                      active ? "bg-brand-500" : "bg-surface-muted",
                    )}
                  >
                    <Text
                      className={cn(
                        "text-sm font-bold",
                        active ? "text-text-inverse" : "text-text-secondary",
                      )}
                    >
                      {/* day_number is an ISO weekday (1 = Monday). */}
                      {t(`common.weekdays.short.${day.day_number}`, {
                        defaultValue: day.day_name,
                      })}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {activeDay ? (
              <DaySchedule day={activeDay} onOpenDish={openDish} />
            ) : null}
          </View>
        ) : null}

        {/* Weekly limits */}
        {plan.quotas && plan.quotas.length > 0 ? (
          <View className="mt-6 px-5">
            <Text className="mb-1 text-lg font-bold text-text-primary">
              {t("catalog.planDetail.weeklyLimits")}
            </Text>
            <Text className="mb-3 text-xs text-text-muted">
              {t("catalog.planDetail.weeklyLimitsHint")}
            </Text>

            <Card>
              <View className="p-5">
                {plan.quotas.map((quota, index) => (
                  <View key={quota.menu_item_id}>
                    {index > 0 ? <Separator className="my-3" /> : null}
                    <View className="flex-row items-center justify-between gap-3">
                      <Text className="flex-1 text-sm font-semibold text-text-primary">
                        {quota.menu_item?.name ??
                          t("home.today.itemFallback", {
                            id: quota.menu_item_id,
                          })}
                      </Text>
                      <Text className="text-sm text-text-secondary">
                        {quota.default_count === null
                          ? t("catalog.planDetail.perWeek", {
                              limit: quota.weekly_limit,
                            })
                          : t("catalog.planDetail.used", {
                              used: quota.default_count,
                              limit: quota.weekly_limit,
                            })}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </Card>
          </View>
        ) : null}
      </ScrollView>

      <View className="border-t border-border px-5 pb-6 pt-4">
        {planUnavailable(plan) ? (
          // The food stays on show above; nothing here can be ordered yet.
          <View
            testID="plan-unavailable"
            className="rounded-2xl bg-warning-soft px-4 py-3"
          >
            <Text className="text-center text-sm font-bold text-text-primary">
              {plan.coming_soon
                ? t("common.states.comingSoon")
                : t("catalog.plan.notAvailable")}
            </Text>
            <Text className="mt-0.5 text-center text-xs text-text-muted">
              {t("catalog.plan.unavailableHint")}
            </Text>
          </View>
        ) : (
          <Button
            label={t("catalog.planDetail.subscribeWithPrice", {
              price: formatMoney(plan.price),
            })}
            size="lg"
            onPress={onSubscribe}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

/**
 * The meal boxes to choose from, per weekday and meal. Boxes with a food this
 * customer avoids are left out here too, as they will be when choosing.
 */
function BoxMenu({ days, today }: { days: PlanBoxDay[]; today: number }) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<number | null>(null);
  const [inside, setInside] = useState<OpenBox | null>(null);
  const day = days.find((d) => d.day_number === (picked ?? today)) ?? days[0];
  const answered = useCartStore((s) => s.answers.allergies);
  const { data: profile } = useProfile();
  const avoid = allAllergies(
    answered,
    profile?.dietary_preferences?.avoid_allergens,
  );
  const hidden = day.slots.reduce(
    (n, slot) => n + slot.boxes.filter((box) => !boxSuits(box, avoid)).length,
    0,
  );

  return (
    <View className="mt-2">
      <Text className="px-5 text-lg font-bold text-text-primary">
        {t("catalog.planDetail.boxesTitle")}
      </Text>
      <Text className="mb-2 mt-0.5 px-5 text-xs text-text-muted">
        {t("catalog.planDetail.boxesHint")}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
        style={{ flexGrow: 0 }}
      >
        {days.map((d) => {
          const active = d.day_number === day.day_number;
          return (
            <Pressable
              key={d.day_number}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setPicked(d.day_number)}
              className={cn(
                "rounded-2xl px-4 py-2.5",
                active ? "bg-brand-500" : "bg-surface-muted",
              )}
            >
              <Text
                className={cn(
                  "text-sm font-bold",
                  active ? "text-text-inverse" : "text-text-secondary",
                )}
              >
                {t(`common.weekdays.short.${d.day_number}`, {
                  defaultValue: d.day_name,
                })}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {day.slots.map((slot) => (
        <View key={slot.slot_id} className="mt-2 px-5">
          <Text className="mb-2 text-sm font-bold text-text-primary">
            {slot.slot?.name ??
              t("catalog.planDetail.mealFallback", { id: slot.slot_id })}
          </Text>
          <View className="gap-1.5">
            {slot.boxes.every((box) => !boxSuits(box, avoid)) ? (
              <Text className="text-sm text-text-muted">
                {t("builder.inside.noneSuit")}
              </Text>
            ) : null}
            {slot.boxes
              .filter((box) => boxSuits(box, avoid))
              .map((box) => (
                <Card key={box.id}>
                  <View className="flex-row gap-1.5 p-1.5">
                    <FoodImage
                      uri={box.image_url}
                      glyph="🍱"
                      className="h-16 w-16 rounded-2xl"
                    />
                    <View className="flex-1">
                      <Text className="text-sm font-bold text-text-primary">
                        {box.name}
                      </Text>
                      <DishList items={box.items} className="mt-1" />
                      {/* <AllergenLine
                        allergens={box.allergens}
                        declared={box.allergens_declared}
                        className="mt-1.5"
                      /> */}
                      <Button
                        testID={`inside-${box.id}`}
                        label={t("builder.inside.open")}
                        accessibilityLabel={t("builder.inside.openLabel", {
                          box: box.name,
                        })}
                        variant="ghost"
                        className="-mb-1 rounded-none border-t border-brand-200"
                        size="sm"
                        fullWidth={false}
                        onPress={() =>
                          setInside({ box, when: slot.slot?.name })
                        }
                      />
                    </View>
                  </View>
                </Card>
              ))}
          </View>
        </View>
      ))}
      {hidden > 0 ? (
        <Text
          testID="plan-boxes-hidden"
          className="mt-4 px-5 text-xs text-text-muted"
        >
          {t("builder.inside.hidden", { count: hidden })}
        </Text>
      ) : null}
      <BoxDetails open={inside} onClose={() => setInside(null)} />
    </View>
  );
}

/** One weekday: each meal slot, what's included and what may be added. */
function DaySchedule({
  day,
  onOpenDish,
}: {
  day: PlanScheduleDay;
  onOpenDish: (menuItemId: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <View className="mt-4 gap-3 px-5">
      {day.slots.map((slot) => (
        <Card key={slot.slot_id}>
          <View className="p-5">
            <View className="flex-row items-center justify-between gap-3">
              <Text className="text-sm font-bold text-text-primary">
                {slot.slot?.name ??
                  t("catalog.planDetail.mealFallback", { id: slot.slot_id })}
              </Text>
              {slot.slot ? (
                <Text className="text-xs text-text-muted">
                  {slotWindow(slot.slot)}
                </Text>
              ) : null}
            </View>

            <View className="mt-3 gap-2">
              {slot.items.length === 0 ? (
                <Text className="text-sm text-text-muted">
                  {t("catalog.planDetail.nothingScheduled")}
                </Text>
              ) : (
                slot.items.map((item) => (
                  <ScheduleLine key={item.id} item={item} onOpen={onOpenDish} />
                ))
              )}
            </View>

            {slot.addons.length > 0 ? (
              <>
                <Separator className="my-4" />
                <Text className="text-xs font-bold uppercase text-text-muted">
                  {t("catalog.planDetail.availableToAdd")}
                </Text>
                <Text className="mt-1 text-xs text-text-muted">
                  {t("catalog.planDetail.addonHint")}
                </Text>
                <View className="mt-2 gap-2">
                  {slot.addons.map((item) => (
                    <ScheduleLine
                      key={item.id}
                      item={item}
                      optional
                      onOpen={onOpenDish}
                    />
                  ))}
                </View>
              </>
            ) : null}
          </View>
        </Card>
      ))}
    </View>
  );
}

/**
 * One dish in a meal, with its picture — the same `image_url` the dish carries
 * on the menu, so a customer recognises it here and there. Tapping it opens the
 * dish for its description, allergens and gallery.
 */
function ScheduleLine({
  item,
  optional = false,
  onOpen,
}: {
  item: PlanScheduleItem;
  optional?: boolean;
  onOpen: (menuItemId: number) => void;
}) {
  const { t } = useTranslation();
  const name =
    item.menu_item?.name ??
    t("home.today.itemFallback", { id: item.menu_item_id });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        item.quantity > 1 ? `${name} ×${item.quantity}` : name
      }
      // Nothing to open without the dish itself behind the line.
      disabled={!item.menu_item}
      onPress={() => onOpen(item.menu_item_id)}
      className="flex-row items-center gap-3 rounded-2xl bg-surface-muted py-2 pl-2 pr-4 active:opacity-80"
    >
      <FoodImage
        uri={item.menu_item?.image_url}
        glyphSize="sm"
        className="h-10 w-10 rounded-xl"
        testID={`plan-dish-image-${item.id}`}
      />

      <Text numberOfLines={2} className="flex-1 text-sm text-text-primary">
        {name}
        {item.quantity > 1 ? (
          <Text className="font-bold"> ×{item.quantity}</Text>
        ) : null}
      </Text>

      {optional ? (
        <Text className="text-xs font-semibold text-brand-500">
          {item.menu_item
            ? formatMoney(item.menu_item.base_price)
            : t("common.states.optional")}
        </Text>
      ) : item.is_addon ? (
        <Badge label={t("catalog.food.addon")} variant="brand" />
      ) : null}
    </Pressable>
  );
}

/** One cell of the plan's at-a-glance strip. */
function GlanceStat({
  value,
  label,
  last = false,
}: {
  value: string;
  label: string;
  last?: boolean;
}) {
  return (
    <View
      className={cn(
        "flex-1 items-center justify-center  py-0.5",
        !last && "border-r border-border",
      )}
    >
      <Text className="text-sm font-bold text-text-primary">{value}</Text>
      <Text
        numberOfLines={2}
        className="-mt-0.5 text-center text-[10px] leading-3 text-text-secondary"
      >
        {label}
      </Text>
    </View>
  );
}

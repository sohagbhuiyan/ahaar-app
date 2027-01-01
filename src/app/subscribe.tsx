import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { toast } from "sonner-native";

import { OfflineBanner, ScreenHeader } from "@/components/shared";
import { FoodImage } from "@/components/shared/FoodImage";
import { AllergyQuestion } from "@/components/subscribe/AllergyQuestion";
import { BoxDetails, type OpenBox } from "@/components/subscribe/BoxDetails";
import { BoxOption, DishList } from "@/components/subscribe/BoxOption";
import { ChoiceChip } from "@/components/subscribe/ChoiceChip";
import { MonthCalendar } from "@/components/subscribe/MonthCalendar";
import { ScheduleSummary } from "@/components/subscribe/ScheduleSummary";
import {
  AnimatedAmount,
  Button,
  Card,
  Celebration,
  EmptyState,
  ErrorState,
  InlineError,
  PressableScale,
  ProgressBar,
  Sheet,
  Skeleton,
  SkeletonCard,
  StaggerItem,
  StepTransition,
} from "@/components/ui";
import type { BuilderBoxes, MealBox } from "@/lib/api/types/builder";
import { isApiError } from "@/lib/api/types/common";
import {
  addDays,
  formatDayHeading,
  formatDayMonth,
  weekdayShort,
} from "@/lib/deliveries";
import { useSubscriptionDraft } from "@/lib/hooks/useSubscriptionDraft";
import { useBuilderOptions, useSubscriptionQuote } from "@/lib/query/hooks";
import { slotWindow } from "@/lib/slots";
import { useCartStore } from "@/lib/store";
import {
  choiceKey,
  choosableDays,
  dayPool,
  fittingPresets,
  hasBoxes,
  hiddenOn,
  mealsOn,
  mealsWithoutBox,
  openWeekdays,
  presetDates,
  stepForRefusal,
  swapCandidates,
  swapDays,
  toggleDate,
  validBuilderStep,
  withChanges,
  type BoxChoices,
  type BuilderStep,
} from "@/lib/subscriptionBuilder";
import { cn, formatMoney, todayISO } from "@/lib/utils";

/**
 * Building the schedule: which days, which box for each meal, then a look at
 * the whole thing with its price.
 *
 * Serves an admin's plan and the customer's own alike. Everything chosen is in
 * the draft store, so leaving and coming back continues where it stopped.
 */
export default function SubscribeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const draft = useSubscriptionDraft();
  const { source, answers, menu, days, dates, boxes } = draft;

  const wanted = useCartStore((s) => s.builderStep);
  const setStep = useCartStore((s) => s.setBuilderStep);
  const answer = useCartStore((s) => s.answer);
  const { data: options } = useBuilderOptions();
  /** Every box was just decided: the review opens with a small celebration. */
  const [justFinished, setJustFinished] = useState(false);

  if (!source || days === 0) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <ScreenHeader title={t("builder.title")} />
        <EmptyState
          title={t("ordering.checkout.emptyTitle")}
          description={t("ordering.checkout.emptyBody")}
          actionLabel={t("ordering.checkout.browsePlans")}
          onAction={() => router.replace("/(tabs)/plans")}
          className="flex-1 justify-center"
        />
      </SafeAreaView>
    );
  }

  const withBoxes = menu ? hasBoxes(menu) : true;
  const step = validBuilderStep(wanted, {
    allergies: answers.allergies,
    dates: dates.length,
    days,
    boxes: withBoxes,
  });
  const tabs: BuilderStep[] = withBoxes
    ? ["days", "boxes", "review"]
    : ["days", "review"];
  // No weekday left on the menu: say so instead of an empty calendar.
  const nothingCooked = menu !== undefined && openWeekdays(menu).length === 0;
  const blocked =
    menu && (source.kind === "custom" || nothingCooked)
      ? mealsWithoutBox(menu)
      : [];

  const go = (next: BuilderStep) => {
    setJustFinished(false);
    setStep(next);
  };

  const goBack = () => {
    const previous = tabs[tabs.indexOf(step) - 1];
    if (previous) go(previous);
    else if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/plans");
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScreenHeader
        title={source.kind === "plan" ? source.name : t("builder.ownPlan")}
        subtitle={t("common.units.day", { count: days })}
        onBack={goBack}
      />
      <OfflineBanner />

      {step !== "allergies" ? (
        <View className="flex-row gap-2 px-5 pb-3">
          {tabs.map((tab, index) => {
            const reachable = tab === "days" || dates.length === days;
            return (
              <Pressable
                key={tab}
                testID={`builder-tab-${tab}`}
                accessibilityRole="tab"
                accessibilityState={{
                  selected: tab === step,
                  disabled: !reachable,
                }}
                disabled={!reachable}
                onPress={() => go(tab)}
                className="min-h-11 flex-1 justify-center"
              >
                <ProgressBar value={index <= tabs.indexOf(step) ? 1 : 0} />
                <Text
                  className={cn(
                    "mt-1.5 text-center text-xs font-semibold",
                    tab === step ? "text-brand-700" : "text-text-muted",
                  )}
                >
                  {t(`builder.steps.${tab}`)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {step === "allergies" ? (
        <ScrollView contentContainerStyle={{ padding: 20 }}>
          <Text
            accessibilityRole="header"
            className="text-xl font-bold text-text-primary"
          >
            {t("builder.allergies.title")}
          </Text>
          <Text className="mb-2 mt-1 text-sm leading-5 text-text-secondary">
            {t("builder.allergies.body")}
          </Text>
          <AllergyQuestion
            allergens={options?.allergens}
            value={null}
            saved={draft.savedAllergies}
            onDone={(allergies) => answer({ allergies })}
          />
        </ScrollView>
      ) : boxes.isError ? (
        <ErrorState
          error={boxes.error}
          onRetry={boxes.refetch}
          retrying={boxes.isFetching}
        />
      ) : !menu ? (
        <View className="px-5">
          <SkeletonCard />
        </View>
      ) : blocked.length > 0 || nothingCooked ? (
        <EmptyState
          title={t("builder.boxes.noneTitle")}
          description={
            blocked.length === 0
              ? t("builder.boxes.noDay")
              : t(
                  blocked.some((meal) => meal.hidden > 0)
                    ? "builder.boxes.noneSafe"
                    : "builder.boxes.noneYet",
                  {
                    meals: blocked
                      .map(
                        (b) =>
                          menu.meals.find((meal) => meal.id === b.slotId)?.name,
                      )
                      .join(", "),
                  },
                )
          }
          actionLabel={t("builder.seeOtherPlans")}
          onAction={() => router.replace("/(tabs)/plans")}
          className="flex-1 justify-center"
        />
      ) : (
        <StepTransition index={tabs.indexOf(step)} className="flex-1">
          {step === "days" ? (
            <DaysStep
              menu={menu}
              dates={dates}
              days={days}
              onDone={() => go(withBoxes ? "boxes" : "review")}
            />
          ) : step === "boxes" ? (
            <BoxesStep
              menu={menu}
              dates={dates}
              resolved={draft.resolved}
              replaced={draft.replaced}
              onDone={() => {
                setJustFinished(true);
                setStep("review");
              }}
            />
          ) : (
            <ReviewStep
              draft={draft}
              menu={menu}
              celebrate={justFinished}
              onFix={go}
            />
          )}
        </StepTransition>
      )}
    </SafeAreaView>
  );
}

function Footer({ children }: { children: React.ReactNode }) {
  return (
    <View className="border-t border-border bg-surface px-5 pb-4 pt-3">
      {children}
    </View>
  );
}

// ── Days ─────────────────────────────────────────────────────────────────────

function DaysStep({
  menu,
  dates,
  days,
  onDone,
}: {
  menu: BuilderBoxes;
  dates: string[];
  days: number;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const setDates = useCartStore((s) => s.setDates);
  const { first_date: first, last_date: last } = menu;
  const complete = dates.length === days;
  const open = openWeekdays(menu);
  const closed = [1, 2, 3, 4, 5, 6, 7].filter((day) => !open.includes(day));

  if (!first || !last) {
    return (
      <EmptyState
        title={t("builder.days.noneOpen")}
        className="flex-1 justify-center"
      />
    );
  }

  // Normally a month from today. A longer subscription gets the days it needs.
  const longPlan = last > addDays(todayISO(), 31);

  const toggle = (date: string) => {
    if (complete && !dates.includes(date)) {
      toast.info(t("builder.days.full", { count: days }));
      return;
    }
    setDates(toggleDate(dates, date, days));
  };

  return (
    <>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
      >
        <Text
          accessibilityRole="header"
          className="text-xl font-bold text-text-primary"
        >
          {t("builder.days.pickTitle", { count: days })}
        </Text>
        <Text className="mb-4 mt-1 text-sm leading-5 text-text-secondary">
          {t("builder.days.pickBody")}{" "}
          {t(longPlan ? "builder.days.windowLong" : "builder.days.window", {
            date: formatDayMonth(last),
          })}
        </Text>
        {closed.length > 0 ? (
          <Text
            testID="closed-days"
            className="mb-4 text-sm leading-5 text-warning"
          >
            {t("builder.days.closed", {
              days: closed
                .map((day) => t(`common.weekdays.long.${day}`))
                .join(", "),
            })}
          </Text>
        ) : null}

        <Text className="mb-2 text-xs font-bold text-text-muted">
          {t("builder.days.quick")}
        </Text>
        <View className="mb-4 flex-row flex-wrap gap-2">
          {fittingPresets({ first, last }, days, open).map((preset) => (
            <ChoiceChip
              key={preset}
              testID={`preset-${preset}`}
              label={t(`builder.days.presets.${preset}`)}
              selected={false}
              onPress={() =>
                setDates(presetDates(preset, { first, last }, days, open))
              }
            />
          ))}
          {dates.length > 0 ? (
            <ChoiceChip
              testID="dates-clear"
              label={t("builder.days.clear")}
              selected={false}
              onPress={() => setDates([])}
            />
          ) : null}
        </View>

        <MonthCalendar
          value={dates}
          onToggle={toggle}
          first={first}
          last={last}
          weekdays={open}
        />
      </ScrollView>

      <Footer>
        <Celebration active={complete} className="mb-2">
          <Text
            testID="dates-count"
            accessibilityLiveRegion="polite"
            className={cn(
              "text-center text-sm font-semibold",
              complete ? "text-success" : "text-text-secondary",
            )}
          >
            {t("builder.days.chosen", { chosen: dates.length, total: days })}
            {dates.length > 0
              ? ` · ${formatDayMonth(dates[0])} – ${formatDayMonth(dates[dates.length - 1])}`
              : ""}
          </Text>
        </Celebration>
        <ProgressBar
          testID="dates-progress"
          value={dates.length / days}
          className="mb-3"
        />
        <Button
          testID="days-done"
          label={
            complete
              ? t("common.actions.continue")
              : t("builder.days.remaining", { count: days - dates.length })
          }
          size="lg"
          disabled={!complete}
          onPress={onDone}
        />
      </Footer>
    </>
  );
}

// ── Boxes ────────────────────────────────────────────────────────────────────

function BoxesStep({
  menu,
  dates,
  resolved,
  replaced,
  onDone,
}: {
  menu: BuilderBoxes;
  dates: string[];
  resolved: BoxChoices;
  replaced: number;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const choices = useCartStore((s) => s.choices);
  const setChoices = useCartStore((s) => s.setChoices);
  const [openIndex, setOpenIndex] = useState(0);
  const [swapSlot, setSwapSlot] = useState<number | null>(null);
  const [inside, setInside] = useState<OpenBox | null>(null);

  const week = choosableDays(dates);
  const index = Math.min(openIndex, week.length - 1);
  const { weekday, dates: onDates } = week[index];
  const next = week[index + 1];
  const boxById = new Map(menu.boxes.map((box) => [box.id, box]));
  const dayName = (day: number) => t(`common.weekdays.long.${day}`);
  const repeats = dates.length > week.length;

  /** What is cooked for this meal on this weekday, and nothing else. */
  const boxesFor = (slotId: number): MealBox[] =>
    dayPool(menu, slotId, weekday)
      .map((id) => boxById.get(id))
      .filter((box): box is MealBox => box !== undefined);

  const swapMeal = menu.meals.find((meal) => meal.id === swapSlot);
  const partnersOf = (slotId: number) =>
    swapCandidates(menu, dates, resolved, slotId, weekday);

  return (
    <>
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            gap: 8,
            paddingHorizontal: 20,
            paddingBottom: 12,
          }}
        >
          {week.map((day, n) => (
            <PressableScale
              key={day.weekday}
              testID={`box-day-${day.weekday}`}
              selected={n === index}
              pressedScale={0.94}
              accessibilityRole="tab"
              accessibilityState={{ selected: n === index }}
              accessibilityLabel={day.dates.map(formatDayHeading).join(", ")}
              onPress={() => setOpenIndex(n)}
              className={cn(
                "min-w-20 rounded-2xl border",
                n === index
                  ? "border-brand-500 bg-brand-500"
                  : "border-border bg-surface",
              )}
              contentClassName="items-center px-3 py-2"
            >
              <Text
                className={cn(
                  "text-sm font-bold",
                  n === index ? "text-text-inverse" : "text-text-primary",
                )}
              >
                {weekdayShort(day.dates[0])}
              </Text>
              <Text
                className={cn(
                  "text-[11px]",
                  n === index ? "text-white/90" : "text-text-muted",
                )}
              >
                {formatDayMonth(day.dates[0])}
                {day.dates.length > 1 ? ` +${day.dates.length - 1}` : ""}
              </Text>
            </PressableScale>
          ))}
        </ScrollView>
      </View>

      <ScrollView key={weekday} contentContainerStyle={{ paddingBottom: 24 }}>
        {replaced > 0 ? <ReplacedNotice count={replaced} /> : null}

        <View className="mb-2 px-5">
          <Text className="text-sm leading-5 text-text-secondary">
            {t("builder.boxes.dayMenu", { day: dayName(weekday) })}
          </Text>
          {repeats ? (
            <Text
              testID="day-dates"
              className="mt-1 text-xs leading-5 text-text-muted"
            >
              {t("builder.boxes.onDates", {
                dates: onDates.map(formatDayMonth).join(", "),
              })}
            </Text>
          ) : null}
        </View>

        {mealsOn(menu, weekday).map((meal) => (
          <View key={meal.id} className="mb-6">
            <View className="mb-3 flex-row items-center justify-between gap-3 px-5">
              <View className="flex-1">
                <Text
                  accessibilityRole="header"
                  className="text-lg font-bold text-text-primary"
                >
                  {meal.name}
                </Text>
                <Text className="text-xs text-text-muted">
                  {slotWindow(meal)}
                </Text>
              </View>
              {partnersOf(meal.id).length > 0 ? (
                <Button
                  testID={`swap-meal-${meal.id}`}
                  label={t("builder.boxes.swapDays")}
                  variant="outline"
                  size="sm"
                  fullWidth={false}
                  onPress={() => setSwapSlot(meal.id)}
                />
              ) : null}
            </View>
            <ChosenBox
              box={boxById.get(resolved[choiceKey(weekday, meal.id)])}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 12, paddingHorizontal: 20 }}
            >
              {boxesFor(meal.id).map((box, order) => {
                const selected =
                  resolved[choiceKey(weekday, meal.id)] === box.id;
                const choose = () =>
                  setChoices({
                    ...choices,
                    [choiceKey(weekday, meal.id)]: box.id,
                  });
                return (
                  <StaggerItem key={box.id} index={order}>
                    <BoxOption
                      testID={`box-${meal.id}-${box.id}`}
                      box={box}
                      selected={selected}
                      onPress={choose}
                      onDetails={() =>
                        setInside({
                          box,
                          when: `${dayName(weekday)} · ${meal.name}`,
                          selected,
                          onChoose: choose,
                        })
                      }
                    />
                  </StaggerItem>
                );
              })}
            </ScrollView>
            {hiddenOn(menu, meal.id, weekday) > 0 ? (
              <Text className="mt-2 px-5 text-xs text-text-muted">
                {t("builder.inside.hidden", {
                  count: hiddenOn(menu, meal.id, weekday),
                })}
              </Text>
            ) : null}
          </View>
        ))}

        {repeats ? (
          <Text className="px-5 text-center text-xs leading-5 text-text-secondary">
            {t("builder.boxes.repeats", { count: dates.length })}
          </Text>
        ) : null}
      </ScrollView>

      <Footer>
        <Button
          testID="boxes-next"
          label={
            next
              ? t("builder.boxes.nextDay", { day: dayName(next.weekday) })
              : t("builder.boxes.review")
          }
          size="lg"
          onPress={() => (next ? setOpenIndex(index + 1) : onDone())}
        />
        {next ? (
          <Button
            testID="boxes-review"
            label={t("builder.boxes.skipToReview")}
            variant="ghost"
            size="sm"
            className="mt-1"
            onPress={onDone}
          />
        ) : null}
      </Footer>

      <BoxDetails open={inside} onClose={() => setInside(null)} />

      <Sheet
        open={swapMeal !== undefined}
        onClose={() => setSwapSlot(null)}
        title={t("builder.swap.title", {
          meal: swapMeal?.name ?? "",
          day: dayName(weekday),
        })}
        description={t("builder.swap.body")}
      >
        <View className="gap-2 pb-2">
          {swapMeal
            ? partnersOf(swapMeal.id).map((day) => {
                const box = boxById.get(resolved[choiceKey(day, swapMeal.id)]);
                return (
                  <Pressable
                    key={day}
                    testID={`swap-with-${day}`}
                    accessibilityRole="button"
                    onPress={() => {
                      setChoices(
                        withChanges(
                          choices,
                          resolved,
                          swapDays(resolved, swapMeal.id, weekday, day),
                        ),
                      );
                      setSwapSlot(null);
                    }}
                    className="rounded-2xl border border-border bg-surface p-4 active:bg-surface-muted"
                  >
                    <Text className="text-xs font-semibold text-text-muted">
                      {dayName(day)}
                    </Text>
                    <Text className="mt-0.5 text-sm font-bold text-text-primary">
                      {box?.name}
                    </Text>
                    <DishList items={box?.items ?? []} className="mt-1" />
                  </Pressable>
                );
              })
            : null}
        </View>
      </Sheet>
    </>
  );
}

/** The box taken for a meal, by name: its card may be further along the row. */
function ChosenBox({ box }: { box?: MealBox }) {
  const { t } = useTranslation();
  if (!box) return null;
  return (
    <View
      testID="chosen-box"
      accessibilityLiveRegion="polite"
      className="mx-5 mb-2 flex-row items-center gap-3 rounded-2xl border border-brand-500 bg-brand-50 p-2"
    >
      <FoodImage
        uri={box.image_url}
        glyph="🍱"
        glyphSize="sm"
        className="h-8 w-8 rounded-xl"
      />
      <View className="flex-1">
        <Text className="text-xs font-semibold text-brand-700">
          ✓ {t("builder.boxes.yours")}
        </Text>
        <Text numberOfLines={2} className="text-sm font-bold text-text-primary">
          {box.name}
        </Text>
      </View>
    </View>
  );
}

function ReplacedNotice({ count }: { count: number }) {
  const { t } = useTranslation();
  return (
    <View className="mx-5 mb-4 rounded-2xl bg-warning-soft px-4 py-3">
      <Text className="text-sm text-warning">
        {t("builder.boxes.replaced", { count })}
      </Text>
    </View>
  );
}

// ── Review ───────────────────────────────────────────────────────────────────

function ReviewStep({
  draft,
  menu,
  celebrate,
  onFix,
}: {
  draft: ReturnType<typeof useSubscriptionDraft>;
  menu: BuilderBoxes;
  celebrate: boolean;
  onFix: (step: BuilderStep) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const quote = useSubscriptionQuote(draft.quotePayload);
  const refusal = isApiError(quote.error) ? quote.error.reason : null;
  const fix = stepForRefusal(refusal);

  return (
    <>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <View className="px-5">
          <Celebration active={celebrate} onMount className="self-start">
            <Text
              accessibilityRole="header"
              className="text-xl font-bold text-text-primary"
            >
              {t("builder.review.title")}
            </Text>
          </Celebration>
          <Text className="mb-4 mt-1 text-sm leading-5 text-text-secondary">
            {t("builder.review.body")}
          </Text>
        </View>

        {draft.replaced > 0 ? <ReplacedNotice count={draft.replaced} /> : null}

        {quote.isError ? (
          <View className="mx-5 mb-4">
            <InlineError error={quote.error} />
            <Button
              testID="fix-refusal"
              label={
                fix === "plans"
                  ? t("builder.seeOtherPlans")
                  : fix
                    ? t(`builder.fix.${fix}`)
                    : t("common.actions.retry")
              }
              variant="outline"
              size="sm"
              className="mt-3"
              onPress={() => {
                if (fix === "plans") router.replace("/(tabs)/plans");
                else if (fix) onFix(fix);
                void draft.boxes.refetch();
                if (!fix) void quote.refetch();
              }}
            />
          </View>
        ) : null}

        <Card className="mx-5">
          <ScheduleSummary
            menu={menu}
            dates={draft.dates}
            resolved={draft.resolved}
          />
        </Card>

        {!hasBoxes(menu) && draft.source?.kind === "plan" ? (
          <Button
            label={t("builder.review.seeMenu")}
            variant="ghost"
            size="sm"
            className="mt-3"
            onPress={() =>
              draft.source?.kind === "plan" &&
              router.push({
                pathname: "/plan/[id]",
                params: { id: String(draft.source.planId) },
              })
            }
          />
        ) : null}
      </ScrollView>

      <Footer>
        <View className="mb-3 flex-row items-end justify-between gap-3">
          <Text className="text-sm font-semibold text-text-secondary">
            {t("ordering.total")}
          </Text>
          {quote.data ? (
            <View className="items-end">
              <AnimatedAmount amount={formatMoney(quote.data.price)}>
                <Text
                  testID="quote-price"
                  className="text-xl font-bold text-brand-700"
                >
                  {formatMoney(quote.data.price)}
                </Text>
              </AnimatedAmount>
              <Text className="text-xs text-text-muted">
                {t("builder.results.perDay", {
                  amount: formatMoney(quote.data.price_per_day),
                })}
              </Text>
            </View>
          ) : quote.isError ? null : (
            <Skeleton className="h-7 w-24" />
          )}
        </View>
        <Button
          testID="to-checkout"
          label={t("builder.review.checkout")}
          size="lg"
          disabled={!quote.data || quote.isError}
          loading={quote.isLoading}
          onPress={() => router.push("/checkout" as Href)}
        />
      </Footer>
    </>
  );
}

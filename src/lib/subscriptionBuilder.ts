/**
 * Building a subscription: the answers, the delivery dates and the meal boxes.
 *
 * Pure logic, shared by the Plans tab, the schedule builder and checkout. The
 * server checks and prices everything again (`SubscriptionBuilder` in the
 * backend); these rules exist so the screens show the same schedule while the
 * customer is still choosing.
 *
 * The one rule to know: boxes are chosen for the first seven *delivery days*,
 * then they repeat. The 8th chosen date serves day 1 again, whatever weekday
 * it falls on.
 */
import type {
  BoxSelection,
  BuilderBoxes,
  BuilderOptions,
  BuilderType,
  CustomPlanInput,
  PlanChoiceInput,
  QuotePayload,
} from './api/types/builder';
import type { CreateSubscriptionPayload } from './api/types/subscription';
import { addDays } from './deliveries';
import { isoWeekdayForDate } from './utils';

/** Delivery days chosen by the customer before the pattern repeats. */
export const PATTERN_DAYS = 7;

// ── The guided questions ─────────────────────────────────────────────────────

export interface Answers {
  /** Null = not asked yet; [] = "no allergies". */
  allergies: string[] | null;
  slotIds: number[];
  days: number | null;
  /** classic / premium / luxury */
  type: string | null;
}

export const NO_ANSWERS: Answers = { allergies: null, slotIds: [], days: null, type: null };

export const QUESTIONS = ['allergies', 'meals', 'days', 'type'] as const;
export type Question = (typeof QUESTIONS)[number];
export type JourneyStep = Question | 'results';

/** Whether an answer is still one the kitchen offers. */
function isAnswered(question: Question, answers: Answers, options: BuilderOptions): boolean {
  switch (question) {
    case 'allergies':
      return answers.allergies !== null;
    case 'meals':
      return (
        answers.slotIds.length > 0 &&
        answers.slotIds.every((id) => options.meals.some((meal) => meal.id === id))
      );
    case 'days':
      return isValidDayCount(answers.days, options);
    case 'type':
      return options.types.some((type) => type.slug === answers.type && type.available);
  }
}

export function isValidDayCount(days: number | null, options: BuilderOptions): days is number {
  return (
    days !== null &&
    Number.isInteger(days) &&
    days >= options.days.min &&
    days <= options.days.max
  );
}

/** The first question without a valid answer, or the results. */
export function nextStep(answers: Answers, options: BuilderOptions): JourneyStep {
  return QUESTIONS.find((question) => !isAnswered(question, answers, options)) ?? 'results';
}

/**
 * The step to show: the one asked for, unless a question before it is open
 * (a draft restored after the offer changed, for example).
 */
export function validStep(
  wanted: JourneyStep,
  answers: Answers,
  options: BuilderOptions,
): JourneyStep {
  const open = nextStep(answers, options);
  const order: readonly JourneyStep[] = [...QUESTIONS, 'results'];
  return order.indexOf(wanted) <= order.indexOf(open) ? wanted : open;
}

/** Price of one day of a type for this many meals; null = not on sale. */
export function typePricePerDay(type: BuilderType, meals: number): number | null {
  return type.price_per_day[String(Math.max(1, meals))] ?? null;
}

/** What the customer avoids: today's answer plus what their profile says. */
export function allAllergies(answer: string[] | null, saved: string[] | undefined): string[] {
  return [...new Set([...(answer ?? []), ...(saved ?? [])])].sort();
}

// ── What is being bought ─────────────────────────────────────────────────────

export type PlanSource =
  | { kind: 'plan'; planId: number; name: string; days: number }
  /** The customer's own: meals, days and type come from the answers. */
  | { kind: 'custom' };

export function isSameSource(a: PlanSource | null, b: PlanSource): boolean {
  if (a === null || a.kind !== b.kind) return false;
  return a.kind === 'custom' || (b.kind === 'plan' && a.planId === b.planId);
}

export function sourceDays(source: PlanSource, answers: Answers): number {
  return source.kind === 'plan' ? source.days : (answers.days ?? 0);
}

function customInput(answers: Answers): CustomPlanInput | null {
  if (!answers.type || !answers.days || answers.slotIds.length === 0) return null;
  return {
    type: answers.type,
    slot_ids: [...answers.slotIds].sort((a, b) => a - b),
    days: answers.days,
  };
}

/** Null when the customer's own subscription still misses an answer. */
export function planInput(source: PlanSource, answers: Answers): PlanChoiceInput | null {
  if (source.kind === 'plan') return { plan_id: source.planId };
  const custom = customInput(answers);
  return custom ? { custom } : null;
}

/** The `GET /subscription-builder/matches` query; null until all is answered. */
export function matchesQuery(answers: Answers, allergies: string[]) {
  const custom = customInput(answers);
  return custom && answers.allergies !== null ? { ...custom, avoid_allergens: allergies } : null;
}

/** The `GET /subscription-builder/boxes` query. */
export function boxesQuery(source: PlanSource, answers: Answers, allergies: string[]) {
  if (source.kind === 'plan') return { plan_id: source.planId, avoid_allergens: allergies };
  const custom = customInput(answers);
  return custom ? { ...custom, avoid_allergens: allergies } : null;
}

// ── Delivery dates ───────────────────────────────────────────────────────────

/** Which of the seven chosen days the n-th delivery (from 0) serves. */
export function patternDay(index: number): number {
  return (index % PATTERN_DAYS) + 1;
}

/** Days the customer chooses boxes for. */
export function patternLength(days: number): number {
  return Math.min(PATTERN_DAYS, days);
}

/**
 * Add or remove a date. A full selection stays as it is: replacing a day the
 * customer picked, without being asked to, would be a surprise.
 */
export function toggleDate(dates: string[], date: string, max: number): string[] {
  if (dates.includes(date)) return dates.filter((d) => d !== date);
  return dates.length >= max ? dates : [...dates, date].sort();
}

/** Dates that can still be booked, never more than were bought. */
export function bookableDates(
  dates: string[],
  range: { first: string | null; last: string | null },
  max: number,
): string[] {
  return [...new Set(dates)]
    .filter((d) => (!range.first || d >= range.first) && (!range.last || d <= range.last))
    .sort()
    .slice(0, max);
}

/** ISO weekdays: 1 = Monday … 7 = Sunday. */
export const DATE_PRESETS = {
  everyDay: [1, 2, 3, 4, 5, 6, 7],
  /** The Saudi working week. */
  workDays: [7, 1, 2, 3, 4],
  noFriday: [6, 7, 1, 2, 3, 4],
} as const;
export type DatePreset = keyof typeof DATE_PRESETS;

/** The first `count` dates on the preset's weekdays; fewer when the range ends. */
export function presetDates(
  preset: DatePreset,
  range: { first: string; last: string },
  count: number,
): string[] {
  const weekdays: readonly number[] = DATE_PRESETS[preset];
  const dates: string[] = [];
  for (let date = range.first; date <= range.last && dates.length < count; date = addDays(date, 1)) {
    if (weekdays.includes(isoWeekdayForDate(date))) dates.push(date);
  }
  return dates;
}

/** The presets that fill the subscription exactly before the booking window ends. */
export function fittingPresets(range: { first: string; last: string }, days: number): DatePreset[] {
  return (Object.keys(DATE_PRESETS) as DatePreset[]).filter(
    (preset) => presetDates(preset, range, days).length === days,
  );
}

/** `YYYY-MM` plus a number of months. */
export function addMonths(month: string, count: number): string {
  const [year, number] = month.split('-').map(Number);
  const total = year * 12 + (number - 1) + count;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** A month as rows of seven, Sunday first; null outside the month. */
export function monthGrid(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const cells: (string | null)[] = Array.from({ length: isoWeekdayForDate(first) % 7 }, () => null);
  for (let date = first; date.startsWith(month); date = addDays(date, 1)) cells.push(date);
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// ── Meal boxes ───────────────────────────────────────────────────────────────

/** `"day:slotId"` → box id. The day is a pattern day (1..7), never a weekday. */
export type BoxChoices = Record<string, number>;

export const choiceKey = (day: number, slotId: number) => `${day}:${slotId}`;

/** An older plan with a dish menu has nothing to choose. */
export function hasBoxes(menu: BuilderBoxes): boolean {
  return menu.options.length > 0;
}

/** Every box the plan offers for a meal, on whichever weekday. */
export function mealPool(menu: BuilderBoxes, slotId: number): number[] {
  return [
    ...new Set(menu.options.filter((o) => o.slot_id === slotId).flatMap((o) => o.box_ids)),
  ];
}

/** The boxes on the menu for a meal on this date; all of them if that weekday has none. */
export function dayPool(menu: BuilderBoxes, slotId: number, date: string): number[] {
  const weekday = isoWeekdayForDate(date);
  const today = menu.options
    .filter((o) => o.slot_id === slotId && (o.day_number === null || o.day_number === weekday))
    .flatMap((o) => o.box_ids);
  return today.length > 0 ? [...new Set(today)] : mealPool(menu, slotId);
}

/** The box a meal gets when the customer picks none, as the server fills it in. */
function defaultBox(menu: BuilderBoxes, slotId: number, day: number, date: string): number | null {
  const pool = dayPool(menu, slotId, date);
  if (pool.length === 0) return null;
  // The customer's own subscription varies its defaults; a plan follows its menu.
  const anyDay = menu.options.some((o) => o.slot_id === slotId && o.day_number === null);
  return pool[anyDay ? (day - 1) % pool.length : 0];
}

/** Meals no box fits, with how many were left out for allergies. */
export function mealsWithoutBox(menu: BuilderBoxes): { slotId: number; hidden: number }[] {
  if (!hasBoxes(menu)) return [];
  return menu.meals
    .filter((meal) => mealPool(menu, meal.id).length === 0)
    .map((meal) => ({
      slotId: meal.id,
      hidden: Math.max(
        0,
        ...menu.options.filter((o) => o.slot_id === meal.id).map((o) => o.hidden_count),
      ),
    }));
}

/**
 * The box of every meal of the chosen days: the customer's pick while it is
 * still on offer, else the default.
 */
export function resolveChoices(
  menu: BuilderBoxes,
  dates: string[],
  choices: BoxChoices,
): BoxChoices {
  const resolved: BoxChoices = {};
  if (!hasBoxes(menu)) return resolved;

  dates.slice(0, PATTERN_DAYS).forEach((date, index) => {
    const day = index + 1;
    for (const meal of menu.meals) {
      const key = choiceKey(day, meal.id);
      const picked = choices[key];
      const box = mealPool(menu, meal.id).includes(picked)
        ? picked
        : defaultBox(menu, meal.id, day, date);
      if (box !== null) resolved[key] = box;
    }
  });
  return resolved;
}

/** How many of the customer's picks are gone or no longer safe for them. */
export function droppedChoices(menu: BuilderBoxes, days: number, choices: BoxChoices): number {
  if (!hasBoxes(menu)) return 0;
  return Object.entries(choices).filter(([key, box]) => {
    const [day, slotId] = key.split(':').map(Number);
    return (
      day <= patternLength(days) &&
      menu.meals.some((meal) => meal.id === slotId) &&
      !mealPool(menu, slotId).includes(box)
    );
  }).length;
}

/** Only what the customer changed, so untouched meals keep following the menu. */
export function withChanges(
  choices: BoxChoices,
  resolved: BoxChoices,
  next: BoxChoices,
): BoxChoices {
  const changed = Object.entries(next).filter(([key, box]) => resolved[key] !== box);
  return { ...choices, ...Object.fromEntries(changed) };
}

/** Two days trade their box for one meal. Pass resolved choices. */
export function swapDays(
  choices: BoxChoices,
  slotId: number,
  dayA: number,
  dayB: number,
): BoxChoices {
  const [a, b] = [choiceKey(dayA, slotId), choiceKey(dayB, slotId)];
  if (choices[a] === undefined || choices[b] === undefined) return choices;
  return { ...choices, [a]: choices[b], [b]: choices[a] };
}

/** "Same as day 2": every meal of `from`, also on `to`. Pass resolved choices. */
export function copyDay(
  choices: BoxChoices,
  slotIds: number[],
  from: number,
  to: number,
): BoxChoices {
  const next = { ...choices };
  for (const slotId of slotIds) {
    const box = choices[choiceKey(from, slotId)];
    if (box !== undefined) next[choiceKey(to, slotId)] = box;
  }
  return next;
}

export interface ScheduledDay {
  date: string;
  /** Which of the seven chosen days it serves. */
  day: number;
  isRepeat: boolean;
  /** `boxId` is null on an older plan with a dish menu. */
  meals: { slotId: number; boxId: number | null }[];
}

/** The whole subscription, day by day: the chosen days, then the repeats. */
export function expandSchedule(
  dates: string[],
  slotIds: number[],
  resolved: BoxChoices,
): ScheduledDay[] {
  return dates.map((date, index) => {
    const day = patternDay(index);
    return {
      date,
      day,
      isRepeat: index >= PATTERN_DAYS,
      meals: slotIds.map((slotId) => ({
        slotId,
        boxId: resolved[choiceKey(day, slotId)] ?? null,
      })),
    };
  });
}

// ── The builder's own steps ──────────────────────────────────────────────────

export const BUILDER_STEPS = ['allergies', 'days', 'boxes', 'review'] as const;
export type BuilderStep = (typeof BUILDER_STEPS)[number];

/** The builder step to show: never past something that is still open. */
export function validBuilderStep(
  wanted: BuilderStep,
  state: { allergies: string[] | null; dates: number; days: number; boxes: boolean },
): BuilderStep {
  if (state.allergies === null) return 'allergies';
  if (state.dates !== state.days) return wanted === 'allergies' ? 'allergies' : 'days';
  // Nothing to choose on a plan with a dish menu.
  return wanted === 'boxes' && !state.boxes ? 'review' : wanted;
}

// ── Payloads ─────────────────────────────────────────────────────────────────

export function toSelections(resolved: BoxChoices): BoxSelection[] {
  return Object.entries(resolved)
    .map(([key, packageId]) => {
      const [day, slotId] = key.split(':').map(Number);
      return { day, slot_id: slotId, package_id: packageId };
    })
    .sort((a, b) => a.day - b.day || a.slot_id - b.slot_id);
}

/** Null while something is still open, so no half-made subscription is priced. */
export function buildQuotePayload(input: {
  source: PlanSource | null;
  answers: Answers;
  allergies: string[];
  dates: string[];
  resolved: BoxChoices;
}): QuotePayload | null {
  const { source, answers, allergies, dates, resolved } = input;
  if (!source) return null;
  const plan = planInput(source, answers);
  if (!plan || dates.length === 0 || dates.length !== sourceDays(source, answers)) return null;
  return {
    ...plan,
    delivery_dates: dates,
    selections: toSelections(resolved),
    avoid_allergens: allergies,
  };
}

export function buildPurchasePayload(
  quote: QuotePayload,
  input: {
    addressId: number | null;
    slotIds: number[];
    /** Slot id → the address this meal goes to instead. */
    mealAddresses: Record<string, number>;
    expectedTotal: number;
    gateway: CreateSubscriptionPayload['gateway'];
  },
): CreateSubscriptionPayload {
  const elsewhere = input.slotIds
    .map((slotId) => ({ slot_id: slotId, address_id: input.mealAddresses[slotId] }))
    .filter((row) => row.address_id !== undefined && row.address_id !== input.addressId);

  return {
    ...quote,
    address_id: input.addressId,
    ...(elsewhere.length > 0 ? { addresses: elsewhere } : {}),
    expected_total: input.expectedTotal,
    gateway: input.gateway,
  };
}

/**
 * The same purchase tried again keeps its key, so a lost answer cannot buy it
 * twice; a changed one gets its own.
 */
export function purchaseKey(draftId: string, payload: CreateSubscriptionPayload): string {
  const text = JSON.stringify(payload);
  // FNV-1a. Only has to tell a customer's own attempts apart.
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return `sub-${draftId}-${(hash >>> 0).toString(36)}`;
}

// ── Refusals ─────────────────────────────────────────────────────────────────

/** Where the customer can put right what the server refused, by `reason`. */
export function stepForRefusal(reason: string | null | undefined): BuilderStep | 'plans' | null {
  switch (reason) {
    case 'dates_invalid':
    case 'date_closed':
      return 'days';
    case 'selection_invalid':
    case 'box_unavailable':
    case 'allergy_conflict':
      return 'boxes';
    case 'plan_unavailable':
    case 'type_unavailable':
    case 'meal_unavailable':
    case 'days_invalid':
    case 'no_suitable_box':
      return 'plans';
    default:
      return null;
  }
}

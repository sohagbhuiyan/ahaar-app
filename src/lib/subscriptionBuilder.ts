/**
 * Building a subscription: the answers, the delivery dates and the meal boxes.
 *
 * Pure logic, shared by the Plans tab, the schedule builder and checkout. The
 * server checks and prices everything again (`SubscriptionBuilder` in the
 * backend); these rules exist so the screens show the same schedule while the
 * customer is still choosing.
 *
 * The one rule to know: the admin decides which boxes are cooked on each weekday
 * and meal, and the customer takes one of those. The week then repeats: every
 * Monday serves the Monday choice.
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

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

/** The weekdays something suitable is cooked on: no delivery can fall on another. */
export function openWeekdays(menu: BuilderBoxes): number[] {
  return menu.open_weekdays ?? EVERY_DAY;
}

/** The weekdays among the chosen dates, in the order they come, each with its dates. */
export function choosableDays(dates: string[]): { weekday: number; dates: string[] }[] {
  const days = new Map<number, string[]>();
  for (const date of dates) {
    const weekday = isoWeekdayForDate(date);
    days.set(weekday, [...(days.get(weekday) ?? []), date]);
  }
  return [...days].map(([weekday, on]) => ({ weekday, dates: on }));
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
  open: number[] = EVERY_DAY,
): string[] {
  return [...new Set(dates)]
    .filter((d) => (!range.first || d >= range.first) && (!range.last || d <= range.last))
    .filter((d) => open.includes(isoWeekdayForDate(d)))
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

/** The first `count` dates on the preset's weekdays that are cooked on; fewer when the range ends. */
export function presetDates(
  preset: DatePreset,
  range: { first: string; last: string },
  count: number,
  open: number[] = EVERY_DAY,
): string[] {
  const weekdays: number[] = DATE_PRESETS[preset].filter((day) => open.includes(day));
  const dates: string[] = [];
  for (let date = range.first; date <= range.last && dates.length < count; date = addDays(date, 1)) {
    if (weekdays.includes(isoWeekdayForDate(date))) dates.push(date);
  }
  return dates;
}

/** The presets that fill the subscription exactly before the booking window ends. */
export function fittingPresets(
  range: { first: string; last: string },
  days: number,
  open: number[] = EVERY_DAY,
): DatePreset[] {
  const seen = new Set<string>();
  return (Object.keys(DATE_PRESETS) as DatePreset[]).filter((preset) => {
    // With closed weekdays two presets can come to the same: offer it once.
    const weekdays = DATE_PRESETS[preset].filter((day) => open.includes(day)).sort().join();
    if (seen.has(weekdays) || presetDates(preset, range, days, open).length !== days) return false;
    seen.add(weekdays);
    return true;
  });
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

/** `"weekday:slotId"` → box id. ISO weekday, 1 = Monday; the same every week. */
export type BoxChoices = Record<string, number>;

export const choiceKey = (weekday: number, slotId: number) => `${weekday}:${slotId}`;

/** An older plan with a dish menu has nothing to choose. */
export function hasBoxes(menu: BuilderBoxes): boolean {
  return menu.options.length > 0;
}

const optionsFor = (menu: BuilderBoxes, slotId: number, weekday: number) =>
  menu.options.filter(
    (o) => o.slot_id === slotId && (o.day_number === null || o.day_number === weekday),
  );

/** What the kitchen cooks for a meal on a weekday. Nothing else can be chosen. */
export function dayPool(menu: BuilderBoxes, slotId: number, weekday: number): number[] {
  return [...new Set(optionsFor(menu, slotId, weekday).flatMap((o) => o.box_ids))];
}

/** Boxes left out for the customer's allergies at a meal on a weekday. */
export function hiddenOn(menu: BuilderBoxes, slotId: number, weekday: number): number {
  return Math.max(0, ...optionsFor(menu, slotId, weekday).map((o) => o.hidden_count));
}

/** The meals served on a weekday: a plan may have, say, no breakfast on Fridays. */
export function mealsOn(menu: BuilderBoxes, weekday: number) {
  return menu.meals.filter((meal) => dayPool(menu, meal.id, weekday).length > 0);
}

/** Meals no box fits on any day, with how many were left out for allergies. */
export function mealsWithoutBox(menu: BuilderBoxes): { slotId: number; hidden: number }[] {
  if (!hasBoxes(menu)) return [];
  return menu.meals
    .filter((meal) => EVERY_DAY.every((day) => dayPool(menu, meal.id, day).length === 0))
    .map((meal) => ({
      slotId: meal.id,
      hidden: Math.max(0, ...EVERY_DAY.map((day) => hiddenOn(menu, meal.id, day))),
    }));
}

/**
 * The box of every meal of the chosen weekdays: the customer's pick while it is
 * on that day's menu, else one of that day's boxes, going round them for variety.
 */
export function resolveChoices(
  menu: BuilderBoxes,
  dates: string[],
  choices: BoxChoices,
): BoxChoices {
  const resolved: BoxChoices = {};
  choosableDays(dates).forEach(({ weekday }, index) => {
    for (const meal of mealsOn(menu, weekday)) {
      const key = choiceKey(weekday, meal.id);
      const pool = dayPool(menu, meal.id, weekday);
      resolved[key] = pool.includes(choices[key]) ? choices[key] : pool[index % pool.length];
    }
  });
  return resolved;
}

/** How many of the customer's picks left that day's menu or are no longer safe for them. */
export function droppedChoices(menu: BuilderBoxes, dates: string[], choices: BoxChoices): number {
  if (!hasBoxes(menu)) return 0;
  const chosen = choosableDays(dates).map((day) => day.weekday);
  return Object.entries(choices).filter(([key, box]) => {
    const [weekday, slotId] = key.split(':').map(Number);
    return (
      chosen.includes(weekday) &&
      menu.meals.some((meal) => meal.id === slotId) &&
      !dayPool(menu, slotId, weekday).includes(box)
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

/** Two weekdays trade their box for one meal. Pass resolved choices. */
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

/**
 * The weekdays a meal can trade with: another box there, and each of the two is
 * also on the other day's menu. Pass resolved choices.
 */
export function swapCandidates(
  menu: BuilderBoxes,
  dates: string[],
  resolved: BoxChoices,
  slotId: number,
  weekday: number,
): number[] {
  const own = resolved[choiceKey(weekday, slotId)];
  return choosableDays(dates)
    .map((day) => day.weekday)
    .filter((day) => {
      const other = resolved[choiceKey(day, slotId)];
      return (
        day !== weekday &&
        own !== undefined &&
        other !== undefined &&
        other !== own &&
        dayPool(menu, slotId, day).includes(own) &&
        dayPool(menu, slotId, weekday).includes(other)
      );
    });
}

export interface ScheduledDay {
  date: string;
  weekday: number;
  /** The same weekday came before, so this day serves the same boxes. */
  isRepeat: boolean;
  /** `boxId` is null on an older plan with a dish menu. */
  meals: { slotId: number; boxId: number | null }[];
}

/** The whole subscription, date by date: each weekday serves the same boxes every week. */
export function expandSchedule(
  dates: string[],
  menu: BuilderBoxes,
  resolved: BoxChoices,
): ScheduledDay[] {
  const seen = new Set<number>();
  return dates.map((date) => {
    const weekday = isoWeekdayForDate(date);
    const isRepeat = seen.has(weekday);
    seen.add(weekday);
    const meals = hasBoxes(menu) ? mealsOn(menu, weekday) : menu.meals;
    return {
      date,
      weekday,
      isRepeat,
      meals: meals.map((meal) => ({
        slotId: meal.id,
        boxId: resolved[choiceKey(weekday, meal.id)] ?? null,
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
      const [weekday, slotId] = key.split(':').map(Number);
      return { weekday, slot_id: slotId, package_id: packageId };
    })
    .sort((a, b) => a.weekday - b.weekday || a.slot_id - b.slot_id);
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

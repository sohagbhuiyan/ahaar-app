import type { BuilderBoxes, BuilderOptions, MealBox } from '@/lib/api/types/builder';
import {
  allAllergies,
  bookableDates,
  buildPurchasePayload,
  buildQuotePayload,
  copyDay,
  dayPool,
  droppedChoices,
  fittingPresets,
  expandSchedule,
  mealsWithoutBox,
  monthGrid,
  nextStep,
  NO_ANSWERS,
  patternDay,
  presetDates,
  purchaseKey,
  resolveChoices,
  stepForRefusal,
  swapDays,
  toggleDate,
  validBuilderStep,
  validStep,
  withChanges,
  type Answers,
} from '@/lib/subscriptionBuilder';

const LUNCH = 1;
const DINNER = 2;
const slot = (id: number, name: string) => ({ id, name }) as BuilderBoxes['meals'][number];
const box = (id: number) => ({ id, name: `Box ${id}`, items: [] }) as unknown as MealBox;

/** The customer's own: any box on any day. */
const own: BuilderBoxes = {
  meals: [slot(LUNCH, 'Lunch'), slot(DINNER, 'Dinner')],
  boxes: [box(10), box(11), box(12), box(20)],
  options: [
    { day_number: null, slot_id: LUNCH, box_ids: [10, 11, 12], hidden_count: 0 },
    { day_number: null, slot_id: DINNER, box_ids: [20], hidden_count: 1 },
  ],
  first_date: '2026-12-24',
  last_date: '2027-03-31',
};

/** A plan: box 10 on Mondays, 11 on every other weekday. */
const plan: BuilderBoxes = {
  ...own,
  meals: [slot(LUNCH, 'Lunch')],
  options: [1, 2, 3, 4, 5, 6, 7].map((day) => ({
    day_number: day,
    slot_id: LUNCH,
    box_ids: [day === 1 ? 10 : 11],
    hidden_count: 0,
  })),
};

const options: BuilderOptions = {
  allergens: ['fish'],
  meals: own.meals,
  types: [
    { slug: 'classic', name: 'Classic', description: null, min_items: null, max_items: null, price_per_day: { '1': 7, '2': 13 }, available: true },
    { slug: 'luxury', name: 'Luxury', description: null, min_items: null, max_items: null, price_per_day: { '1': null }, available: false },
  ],
  days: { presets: [5, 7], min: 3, max: 60 },
};
const complete: Answers = { allergies: [], slotIds: [LUNCH], days: 7, type: 'classic' };

const run = (count: number, from = 24) =>
  presetDates('everyDay', { first: `2026-12-${from}`, last: '2027-03-31' }, count);

describe('the questions', () => {
  it('asks them in order, allergies first', () => {
    expect(nextStep(NO_ANSWERS, options)).toBe('allergies');
    expect(nextStep({ ...NO_ANSWERS, allergies: [] }, options)).toBe('meals');
    expect(nextStep({ ...complete, days: null }, options)).toBe('days');
    expect(nextStep({ ...complete, type: null }, options)).toBe('type');
    expect(nextStep(complete, options)).toBe('results');
  });

  it('asks again when an answer is no longer on offer', () => {
    expect(nextStep({ ...complete, slotIds: [99] }, options)).toBe('meals');
    expect(nextStep({ ...complete, days: 2 }, options)).toBe('days');
    expect(nextStep({ ...complete, type: 'luxury' }, options)).toBe('type');
  });

  it('lets a finished journey reopen any question, but never skips an open one', () => {
    expect(validStep('meals', complete, options)).toBe('meals');
    expect(validStep('results', { ...complete, days: null }, options)).toBe('days');
  });

  it('adds the allergies saved in the profile', () => {
    expect(allAllergies(['fish'], ['eggs', 'fish'])).toEqual(['eggs', 'fish']);
    expect(allAllergies(null, undefined)).toEqual([]);
  });
});

describe('delivery dates', () => {
  it('adds, removes and sorts, and never goes over the number bought', () => {
    expect(toggleDate(['2026-12-28'], '2026-12-25', 2)).toEqual(['2026-12-25', '2026-12-28']);
    expect(toggleDate(['2026-12-25', '2026-12-28'], '2026-12-25', 2)).toEqual(['2026-12-28']);
    expect(toggleDate(['2026-12-25', '2026-12-28'], '2026-12-30', 2)).toEqual(['2026-12-25', '2026-12-28']);
  });

  it('fills whole patterns, skipping the days left out', () => {
    // 24 December 2026 is a Thursday.
    expect(presetDates('workDays', { first: '2026-12-24', last: '2027-01-31' }, 3)).toEqual([
      '2026-12-24',
      '2026-12-27',
      '2026-12-28',
    ]);
    expect(presetDates('noFriday', { first: '2026-12-24', last: '2026-12-26' }, 9)).toEqual([
      '2026-12-24',
      '2026-12-26',
    ]);
  });

  it('offers a preset only when it fills the subscription inside the window', () => {
    // Thursday 24 December, bookable for 30 days.
    const month = { first: '2026-12-24', last: '2027-01-23' };
    expect(fittingPresets(month, 7)).toEqual(['everyDay', 'workDays', 'noFriday']);
    expect(fittingPresets(month, 24)).toEqual(['everyDay', 'noFriday']);
    expect(fittingPresets(month, 30)).toEqual(['everyDay']);
    expect(fittingPresets({ first: '2026-12-24', last: '2027-02-21' }, 60)).toEqual(['everyDay']);
  });

  it('drops dates that closed, and any beyond the number bought', () => {
    const range = { first: '2026-12-24', last: '2026-12-31' };
    expect(bookableDates(['2026-12-23', '2026-12-25', '2027-01-01'], range, 5)).toEqual(['2026-12-25']);
    expect(bookableDates(['2026-12-26', '2026-12-25'], range, 1)).toEqual(['2026-12-25']);
  });

  it('lays a month out from Sunday', () => {
    const weeks = monthGrid('2027-02');
    expect(weeks[0]).toEqual([null, '2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06']);
    expect(weeks.flat().filter(Boolean)).toHaveLength(28);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
  });
});

describe('meal boxes', () => {
  it('repeats the first seven delivery days: 12 days are 7 and then 5', () => {
    expect(Array.from({ length: 12 }, (_, i) => patternDay(i))).toEqual([1, 2, 3, 4, 5, 6, 7, 1, 2, 3, 4, 5]);

    const schedule = expandSchedule(run(12), [LUNCH], resolveChoices(own, run(12), { '1:1': 12 }));
    expect(schedule).toHaveLength(12);
    expect(schedule[7]).toMatchObject({ day: 1, isRepeat: true, meals: [{ slotId: LUNCH, boxId: 12 }] });
    expect(schedule[6].isRepeat).toBe(false);
  });

  it("fills open meals the way the server does: by weekday, or varied for one's own", () => {
    // Thursday, Friday, …, Monday is the fifth day.
    expect(resolveChoices(plan, run(5), {})).toEqual({ '1:1': 11, '2:1': 11, '3:1': 11, '4:1': 11, '5:1': 10 });
    expect(resolveChoices(own, run(4), {})).toMatchObject({ '1:1': 10, '2:1': 11, '3:1': 12, '4:1': 10, '4:2': 20 });
    expect(dayPool(plan, LUNCH, '2026-12-28')).toEqual([10]);
  });

  it('keeps choices by delivery day when the dates change', () => {
    const choices = { '2:1': 10 };
    expect(resolveChoices(plan, run(3), choices)['2:1']).toBe(10);
    expect(resolveChoices(plan, run(3, 26), choices)['2:1']).toBe(10);
  });

  it('replaces a box that is gone and says how many', () => {
    const choices = { '1:1': 999, '2:1': 11, '6:1': 999 };
    expect(resolveChoices(own, run(3), choices)['1:1']).toBe(10);
    expect(droppedChoices(own, 3, choices)).toBe(1);
  });

  it('swaps two days for one meal only, and remembers just those', () => {
    const resolved = resolveChoices(own, run(3), {});
    const swapped = swapDays(resolved, LUNCH, 1, 3);
    expect(swapped).toEqual({ ...resolved, '1:1': 12, '3:1': 10 });
    expect(withChanges({}, resolved, swapped)).toEqual({ '1:1': 12, '3:1': 10 });
    expect(swapDays(resolved, LUNCH, 1, 9)).toBe(resolved);
  });

  it('copies every meal of a day', () => {
    const resolved = { '1:1': 12, '1:2': 20, '2:1': 10, '2:2': 21 };
    expect(copyDay(resolved, [LUNCH, DINNER], 1, 2)).toEqual({ '1:1': 12, '1:2': 20, '2:1': 12, '2:2': 20 });
  });

  it('reports a meal without any box, with what allergies hid', () => {
    const empty: BuilderBoxes = {
      ...own,
      options: [own.options[0], { day_number: null, slot_id: DINNER, box_ids: [], hidden_count: 2 }],
    };
    expect(mealsWithoutBox(empty)).toEqual([{ slotId: DINNER, hidden: 2 }]);
    // An older dish menu has no boxes at all, which is fine.
    expect(mealsWithoutBox({ ...own, options: [] })).toEqual([]);
  });
});

describe('the builder steps', () => {
  const state = { allergies: [], dates: 7, days: 7, boxes: true };

  it('goes no further than what is finished', () => {
    expect(validBuilderStep('review', state)).toBe('review');
    expect(validBuilderStep('review', { ...state, dates: 6 })).toBe('days');
    expect(validBuilderStep('review', { ...state, allergies: null })).toBe('allergies');
  });

  it('skips the boxes on a plan with a dish menu', () => {
    expect(validBuilderStep('boxes', { ...state, boxes: false })).toBe('review');
  });

  it('knows where a refusal can be put right', () => {
    expect(stepForRefusal('date_closed')).toBe('days');
    expect(stepForRefusal('allergy_conflict')).toBe('boxes');
    expect(stepForRefusal('no_suitable_box')).toBe('plans');
    expect(stepForRefusal('price_changed')).toBeNull();
  });
});

describe('payloads', () => {
  const dates = run(3);
  const quote = buildQuotePayload({
    source: { kind: 'custom' },
    answers: { ...complete, slotIds: [DINNER, LUNCH], days: 3 },
    allergies: ['fish'],
    dates,
    resolved: { '2:1': 11, '1:2': 20, '1:1': 10 },
  })!;

  it('prices the own subscription with exact dates and a box per delivery day', () => {
    expect(quote).toEqual({
      custom: { type: 'classic', slot_ids: [LUNCH, DINNER], days: 3 },
      delivery_dates: dates,
      selections: [
        { day: 1, slot_id: LUNCH, package_id: 10 },
        { day: 1, slot_id: DINNER, package_id: 20 },
        { day: 2, slot_id: LUNCH, package_id: 11 },
      ],
      avoid_allergens: ['fish'],
    });
  });

  it('sends a plan by id, and nothing until every date is picked', () => {
    const input = {
      source: { kind: 'plan', planId: 4, name: 'Trial', days: 3 } as const,
      answers: { ...NO_ANSWERS, allergies: [] },
      allergies: [],
      resolved: {},
    };
    expect(buildQuotePayload({ ...input, dates })).toEqual({
      plan_id: 4,
      delivery_dates: dates,
      selections: [],
      avoid_allergens: [],
    });
    expect(buildQuotePayload({ ...input, dates: dates.slice(1) })).toBeNull();
  });

  it('only sends the meals that go somewhere else', () => {
    const base = { addressId: 7, slotIds: [LUNCH, DINNER], expectedTotal: 39, gateway: 'cash' as const };
    expect(buildPurchasePayload(quote, { ...base, mealAddresses: { [LUNCH]: 7 } }).addresses).toBeUndefined();
    expect(buildPurchasePayload(quote, { ...base, mealAddresses: { [DINNER]: 8, 99: 8 } })).toMatchObject({
      address_id: 7,
      addresses: [{ slot_id: DINNER, address_id: 8 }],
      expected_total: 39,
      gateway: 'cash',
    });
  });

  it('keeps the key for a retry and changes it with the purchase', () => {
    const payload = buildPurchasePayload(quote, {
      addressId: 7,
      slotIds: [LUNCH],
      mealAddresses: {},
      expectedTotal: 39,
      gateway: 'moyasar',
    });
    expect(purchaseKey('draft', payload)).toBe(purchaseKey('draft', { ...payload }));
    expect(purchaseKey('draft', { ...payload, expected_total: 40 })).not.toBe(purchaseKey('draft', payload));
    expect(purchaseKey('other', payload)).not.toBe(purchaseKey('draft', payload));
  });
});

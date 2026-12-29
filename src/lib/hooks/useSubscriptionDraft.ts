import { useMemo } from 'react';

import { useBuilderBoxes, useProfile } from '@/lib/query/hooks';
import { useCartStore } from '@/lib/store';
import {
  allAllergies,
  bookableDates,
  boxesQuery,
  buildQuotePayload,
  droppedChoices,
  openWeekdays,
  resolveChoices,
  sourceDays,
} from '@/lib/subscriptionBuilder';

/**
 * The saved draft read against what the kitchen offers right now: dates that
 * can still be booked, and a box for every chosen meal.
 *
 * The builder and checkout both use it, so what was reviewed is what is bought.
 */
export function useSubscriptionDraft() {
  const source = useCartStore((s) => s.source);
  const answers = useCartStore((s) => s.answers);
  const savedDates = useCartStore((s) => s.dates);
  const choices = useCartStore((s) => s.choices);

  // Allergies in the profile always count: the server adds them at purchase.
  const { data: profile } = useProfile();
  const savedAllergies = profile?.dietary_preferences?.avoid_allergens;
  const allergies = useMemo(
    () => allAllergies(answers.allergies, savedAllergies),
    [answers.allergies, savedAllergies],
  );

  const params = useMemo(
    () => (source && answers.allergies !== null ? boxesQuery(source, answers, allergies) : null),
    [source, answers, allergies],
  );
  const boxes = useBuilderBoxes(params);
  const menu = boxes.data;

  const days = source ? sourceDays(source, answers) : 0;
  const dates = useMemo(
    () =>
      menu
        ? bookableDates(
            savedDates,
            { first: menu.first_date, last: menu.last_date },
            days,
            openWeekdays(menu),
          )
        : [],
    [menu, savedDates, days],
  );
  const resolved = useMemo(
    () => (menu ? resolveChoices(menu, dates, choices) : {}),
    [menu, dates, choices],
  );
  const quotePayload = useMemo(
    () => (menu ? buildQuotePayload({ source, answers, allergies, dates, resolved }) : null),
    [menu, source, answers, allergies, dates, resolved],
  );

  return {
    source,
    answers,
    savedAllergies,
    boxes,
    menu,
    days,
    dates,
    resolved,
    /** Picks that are gone or no longer safe, and were replaced. */
    replaced: menu ? droppedChoices(menu, dates, choices) : 0,
    quotePayload,
  };
}

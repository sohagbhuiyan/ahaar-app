import { useRouter, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, Text, View } from 'react-native';

import {
  Badge,
  Button,
  Card,
  Checkbox,
  ErrorState,
  Input,
  PressableScale,
  ProgressBar,
  SkeletonCard,
  StepTransition,
} from '@/components/ui';
import type { BuilderOptions, CustomOffer } from '@/lib/api/types/builder';
import type { Plan } from '@/lib/api/types/catalog';
import { allergenLabelKey, humanise } from '@/lib/constants/diet';
import { useBuilderMatches, useProfile } from '@/lib/query/hooks';
import { slotWindow } from '@/lib/slots';
import { useCartStore } from '@/lib/store';
import {
  allAllergies,
  isValidDayCount,
  matchesQuery,
  nextStep,
  QUESTIONS,
  typePricePerDay,
  validStep,
  type Answers,
  type JourneyStep,
  type Question,
} from '@/lib/subscriptionBuilder';
import { cn, formatMoney } from '@/lib/utils';

import { AllergyQuestion } from './AllergyQuestion';
import { ChoiceChip } from './ChoiceChip';
import { MakeOwnCard, MakeOwnHeader } from './MakeYourOwn';
import { ReadyPlans } from './ReadyPlans';

interface Props {
  options: BuilderOptions;
  /** Rendered under the results, with every plan that is safe for the customer. */
  footer?: (plans: Plan[]) => ReactNode;
  /** Bring the questions back into view, from below the ready-made plans. */
  onMakeOwn?: () => void;
}

/**
 * The way to a subscription: four questions, one at a time, then what fits.
 *
 * Open to visitors. Answers live in the draft store, so they survive leaving
 * the tab, signing in and restarting the app, and each one can be changed from
 * the results without starting over.
 */
export function PlanJourney({ options, footer, onMakeOwn }: Props) {
  const { t } = useTranslation();
  const answers = useCartStore((s) => s.answers);
  const wanted = useCartStore((s) => s.step);
  const answer = useCartStore((s) => s.answer);
  const setStep = useCartStore((s) => s.setStep);
  const { data: profile } = useProfile();
  const saved = profile?.dietary_preferences?.avoid_allergens;
  const firstName = profile?.name?.trim().split(/\s+/)[0];

  const step = validStep(wanted, answers, options);

  /** Save the answer and go to whatever is still open, or the results. */
  const proceed = (change: Partial<Answers> = {}) => {
    answer(change);
    setStep(nextStep({ ...answers, ...change }, options));
  };

  if (step === 'results') {
    return (
      <Results
        options={options}
        answers={answers}
        allergies={allAllergies(answers.allergies, saved)}
        firstName={firstName}
        onEdit={setStep}
        footer={footer}
      />
    );
  }

  const index = QUESTIONS.indexOf(step);

  return (
    <View>
      <View
        className="mx-5 overflow-hidden rounded-3xl border-2 border-brand-500 bg-surface"
        testID={`journey-${step}`}
      >
        <MakeOwnHeader compact={index > 0} />
        <View className="flex-row items-center gap-3 px-5 pt-4">
          {index > 0 ? (
            <Pressable
              testID="journey-back"
              accessibilityRole="button"
              accessibilityLabel={t('builder.previousQuestion')}
              onPress={() => setStep(QUESTIONS[index - 1])}
              className="h-11 w-11 items-center justify-center rounded-full bg-surface-muted active:opacity-70"
            >
              <Text className="text-xl font-bold text-text-primary">
                {I18nManager.isRTL ? '›' : '‹'}
              </Text>
            </Pressable>
          ) : null}
          <View className="flex-1">
            <Text className="text-xs font-bold text-brand-700">
              {t('builder.progress', { current: index + 1, total: QUESTIONS.length })}
            </Text>
            <View className="mt-1.5 flex-row gap-1.5">
              {QUESTIONS.map((question, i) => (
                <ProgressBar key={question} value={i <= index ? 1 : 0} className="flex-1" />
              ))}
            </View>
          </View>
        </View>

        <StepTransition index={index}>
            <View className="p-5">
              <Text accessibilityRole="header" className="text-xl font-bold text-text-primary">
                {step === 'allergies' && firstName
                  ? t('builder.allergies.titleNamed', { name: firstName })
                  : t(`builder.${step}.title`)}
              </Text>
              <Text className="mb-5 mt-1 text-sm leading-5 text-text-secondary">
                {t(`builder.${step}.body`)}
              </Text>

              {step === 'allergies' ? (
                <AllergyQuestion
                  allergens={options.allergens}
                  value={answers.allergies}
                  saved={saved}
                  onDone={(allergies) => proceed({ allergies })}
                />
              ) : step === 'meals' ? (
                <MealsQuestion options={options} answers={answers} onDone={proceed} />
              ) : step === 'days' ? (
                <DaysQuestion options={options} answers={answers} onDone={proceed} />
              ) : (
                <TypeQuestion options={options} answers={answers} onDone={proceed} />
              )}
            </View>
        </StepTransition>
      </View>
      {/* From the first question on: nobody has to customise to find a plan. */}
      <ReadyPlans query={{ avoid_allergens: allAllergies(answers.allergies, saved) }} />
      {onMakeOwn ? <MakeOwnCard onPress={onMakeOwn} className="mx-5 mt-8" /> : null}
    </View>
  );
}

interface QuestionProps {
  options: BuilderOptions;
  answers: Answers;
  onDone: (change?: Partial<Answers>) => void;
}

function MealsQuestion({ options, answers, onDone }: QuestionProps) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState(() =>
    answers.slotIds.filter((id) => options.meals.some((meal) => meal.id === id)),
  );
  return (
    <View className="gap-3">
      {options.meals.map((meal) => (
        <Checkbox
          key={meal.id}
          label={meal.name}
          description={slotWindow(meal)}
          checked={picked.includes(meal.id)}
          onChange={(on) =>
            setPicked((current) =>
              on ? [...current, meal.id] : current.filter((id) => id !== meal.id),
            )
          }
        />
      ))}
      <Button
        testID="meals-continue"
        label={
          picked.length > 0
            ? t('builder.meals.continue', { count: picked.length })
            : t('common.actions.continue')
        }
        className="mt-2"
        disabled={picked.length === 0}
        onPress={() => onDone({ slotIds: picked })}
      />
    </View>
  );
}

function DaysQuestion({ options, answers, onDone }: QuestionProps) {
  const { t } = useTranslation();
  const { presets, min, max } = options.days;
  const isPreset = answers.days !== null && presets.includes(answers.days);
  const [custom, setCustom] = useState(answers.days !== null && !isPreset);
  const [text, setText] = useState(custom ? String(answers.days) : '');
  const typed = /^\d+$/.test(text.trim()) ? Number(text) : null;
  const valid = isValidDayCount(typed, options);

  return (
    <View>
      <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
        {presets.map((days) => (
          <ChoiceChip
            key={days}
            testID={`days-${days}`}
            role="radio"
            label={t('common.units.day', { count: days })}
            selected={!custom && answers.days === days}
            onPress={() => onDone({ days })}
          />
        ))}
        <ChoiceChip
          testID="days-custom"
          role="radio"
          label={t('builder.days.custom')}
          selected={custom}
          onPress={() => setCustom(true)}
        />
      </View>

      {custom ? (
        <View className="mt-4">
          <Input
            testID="days-input"
            label={t('builder.days.customLabel')}
            keyboardType="number-pad"
            maxLength={3}
            value={text}
            onChangeText={setText}
            error={text && !valid ? t('builder.days.range', { min, max }) : undefined}
          />
          <Button
            testID="days-continue"
            label={t('common.actions.continue')}
            className="mt-4"
            disabled={!valid}
            onPress={() => onDone({ days: typed })}
          />
        </View>
      ) : null}
    </View>
  );
}

function TypeQuestion({ options, answers, onDone }: QuestionProps) {
  const { t } = useTranslation();
  const meals = answers.slotIds.length;
  return (
    <View accessibilityRole="radiogroup" className="gap-3">
      {options.types.map((type) => {
        const perDay = type.available ? typePricePerDay(type, meals) : null;
        const selected = answers.type === type.slug;
        return (
          <PressableScale
            key={type.slug}
            selected={selected}
            testID={`type-${type.slug}`}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: perDay === null }}
            disabled={perDay === null}
            onPress={() => onDone({ type: type.slug })}
            className={cn(
              'rounded-2xl border',
              selected ? 'border-brand-500 bg-brand-50' : 'border-border bg-surface',
              perDay === null && 'bg-surface-muted',
            )}
            contentClassName="p-4"
          >
            <View className="flex-row items-start justify-between gap-3">
              <Text className="flex-1 text-base font-bold text-text-primary">{type.name}</Text>
              {perDay === null ? (
                <Badge label={t('builder.type.comingSoon')} variant="outline" />
              ) : (
                <View className="items-end">
                  <Text className="text-base font-bold text-brand-700">{formatMoney(perDay)}</Text>
                  <Text className="text-[11px] text-text-muted">{t('builder.type.perDay')}</Text>
                </View>
              )}
            </View>
            {type.description ? (
              <Text className="mt-1 text-sm leading-5 text-text-secondary">{type.description}</Text>
            ) : null}
          </PressableScale>
        );
      })}
    </View>
  );
}

// ── Results ──────────────────────────────────────────────────────────────────

function Results({
  options,
  answers,
  allergies,
  firstName,
  onEdit,
  footer,
}: {
  options: BuilderOptions;
  answers: Answers;
  allergies: string[];
  firstName: string | undefined;
  onEdit: (step: JourneyStep) => void;
  footer?: (plans: Plan[]) => ReactNode;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const choosePlan = useCartStore((s) => s.choosePlan);
  const query = matchesQuery(answers, allergies);
  const { data, isLoading, isError, error, refetch, isFetching } = useBuilderMatches(query);

  const mealNames = options.meals
    .filter((meal) => answers.slotIds.includes(meal.id))
    .map((meal) => meal.name)
    .join(', ');
  const typeName = options.types.find((type) => type.slug === answers.type)?.name ?? '';
  const dayLabel = t('common.units.day', { count: answers.days ?? 0 });

  const summary: { step: Question; value: string }[] = [
    {
      step: 'allergies',
      value:
        allergies.length > 0
          ? t('builder.results.without', {
              list: allergies
                .map((a) => t(allergenLabelKey(a), { defaultValue: humanise(a) }))
                .join(', '),
            })
          : t('builder.allergies.no'),
    },
    { step: 'meals', value: mealNames },
    { step: 'days', value: dayLabel },
    { step: 'type', value: typeName },
  ];

  const plans = data?.plans ?? [];

  return (
    <View testID="journey-results">
      <View className="px-5">
        <Text accessibilityRole="header" className="text-xl font-bold text-text-primary">
          {firstName
            ? t('builder.results.titleNamed', { name: firstName })
            : t('builder.results.title')}
        </Text>
        <Text className="mt-1 text-sm text-text-secondary">{t('builder.results.body')}</Text>

        <View className="mt-4 overflow-hidden rounded-2xl border border-border bg-surface">
          {summary.map(({ step, value }, index) => (
            <Pressable
              key={step}
              testID={`edit-${step}`}
              accessibilityRole="button"
              accessibilityLabel={`${t(`builder.${step}.short`)}: ${value}. ${t('common.actions.edit')}`}
              onPress={() => onEdit(step)}
              className={cn(
                'min-h-12 flex-row items-center gap-3 px-4 py-2.5 active:bg-surface-muted',
                index > 0 && 'border-t border-border',
              )}
            >
              <Text className="w-20 text-xs font-semibold text-text-muted">
                {t(`builder.${step}.short`)}
              </Text>
              <Text className="flex-1 text-sm font-semibold text-text-primary">{value}</Text>
              <Text className="text-xs font-bold text-brand-700">{t('common.actions.edit')}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {isLoading ? (
        <View className="mt-5 gap-4 px-5">
          <SkeletonCard />
          <SkeletonCard />
        </View>
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} retrying={isFetching} />
      ) : (
        <>
          <View className="mt-6 px-5">
            {data?.custom ? (
              <CustomCard
                offer={data.custom}
                title={t('builder.results.customTitle', { type: typeName })}
                detail={`${mealNames} · ${dayLabel}`}
                mealName={(id) => options.meals.find((meal) => meal.id === id)?.name ?? ''}
                onPress={() => {
                  choosePlan({ kind: 'custom' });
                  router.push('/subscribe' as Href);
                }}
                onEdit={onEdit}
              />
            ) : null}
          </View>
          {query ? <ReadyPlans query={query} /> : null}
        </>
      )}

      {footer && plans.length > 0 ? footer(plans) : null}
    </View>
  );
}

/** The customer's own subscription, made from their answers. */
function CustomCard({
  offer,
  title,
  detail,
  mealName,
  onPress,
  onEdit,
}: {
  offer: CustomOffer;
  title: string;
  detail: string;
  mealName: (slotId: number) => string;
  onPress: () => void;
  onEdit: (step: JourneyStep) => void;
}) {
  const { t } = useTranslation();
  const missing = offer.meals
    .filter((meal) => meal.boxes === 0)
    .map((meal) => mealName(meal.slot_id));

  return (
    <Card elevated className="border-brand-500" testID="custom-offer">
      <View className="p-5">
        <Badge label={t('builder.results.customBadge')} variant="brand" />
        <Text className="mt-2 text-lg font-bold text-text-primary">{title}</Text>
        <Text className="mt-0.5 text-sm text-text-secondary">{detail}</Text>

        {offer.available && offer.price !== null ? (
          <>
            <View className="mt-3 flex-row flex-wrap items-end gap-x-2">
              <Text className="text-2xl font-bold text-brand-700">{formatMoney(offer.price)}</Text>
              {offer.price_per_day !== null ? (
                <Text className="mb-1 text-xs text-text-muted">
                  {t('builder.results.perDay', { amount: formatMoney(offer.price_per_day) })}
                </Text>
              ) : null}
            </View>
            <Text className="mt-2 text-sm leading-5 text-text-secondary">
              {t('builder.results.customBody')}
            </Text>
            <Button
              testID="build-own"
              label={t('builder.results.customCta')}
              className="mt-4"
              onPress={onPress}
            />
          </>
        ) : (
          <>
            <Text className="mt-3 text-sm leading-5 text-text-secondary">
              {missing.length > 0
                ? t('builder.results.noBoxes', { meals: missing.join(', ') })
                : t('builder.results.customUnavailable')}
            </Text>
            <Button
              label={
                missing.length > 0
                  ? t('builder.results.changeMeals')
                  : t('builder.results.changeType')
              }
              variant="outline"
              className="mt-4"
              onPress={() => onEdit(missing.length > 0 ? 'meals' : 'type')}
            />
          </>
        )}
      </View>
    </Card>
  );
}

import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { SearchField } from '@/components/shared/ListFilters';
import { PlanCard } from '@/components/shared/PlanCard';
import { ErrorState, SkeletonCard, StaggerItem } from '@/components/ui';
import type { MatchesQuery } from '@/lib/api/endpoints/builder';
import type { Plan } from '@/lib/api/types/catalog';
import { useBuilderMatches, useFeaturedPlanId, usePlans } from '@/lib/query/hooks';
import { planUnavailable } from '@/lib/plans';
import { searchList } from '@/lib/search';
import { useCartStore } from '@/lib/store';

/** With fewer, looking is quicker than searching. */
const SEARCH_FROM = 7;

const fieldsOf = (plan: Plan) => ({
  name: plan.name,
  more: [plan.short_description, ...(plan.slots ?? []).map((slot) => slot.name)],
});

/**
 * Every active plan the kitchen made, for who does not want to put one together.
 *
 * None is left out in silence: a plan that may hold food this customer avoids
 * comes last and says so. The server decides which those are, and refuses to
 * sell unsafe boxes whatever is shown here.
 */
export function ReadyPlans({ query }: { query: MatchesQuery }) {
  const { t } = useTranslation();
  const router = useRouter();
  const choosePlan = useCartStore((s) => s.choosePlan);
  const source = useCartStore((s) => s.source);
  const { data: featuredId } = useFeaturedPlanId();
  const all = usePlans();
  const suited = useBuilderMatches(query);
  const [term, setTerm] = useState('');

  if (all.isLoading || suited.isLoading) {
    return (
      <View className="mt-8 gap-4 px-5">
        <SkeletonCard />
      </View>
    );
  }
  if (!all.data || !suited.data) {
    return (
      <ErrorState
        error={all.error ?? suited.error}
        onRetry={() => {
          all.refetch();
          suited.refetch();
        }}
        retrying={all.isFetching || suited.isFetching}
      />
    );
  }

  const known = new Set(suited.data.plans.map((plan) => plan.id));
  const unsuited = all.data.filter((plan) => !known.has(plan.id));
  const total = known.size + unsuited.length;
  const searchable = total >= SEARCH_FROM;
  const rows = searchList(suited.data.plans, searchable ? term : '', fieldsOf);
  const rest = searchList(unsuited, searchable ? term : '', fieldsOf);
  // Coming soon, or without food to choose from yet: nothing to do with allergies.
  const notReady = rest.filter(
    (plan) => planUnavailable(plan) || query.avoid_allergens.length === 0,
  );
  const conflicts = rest.filter((plan) => !notReady.includes(plan));
  if (total === 0) return null;

  const answered = query.type !== undefined;
  const exact = rows.filter((plan) => plan.is_match);
  const close = rows.filter((plan) => !plan.is_match);

  const selectPlan = (plan: Plan) => {
    choosePlan({ kind: 'plan', planId: plan.id, name: plan.name, days: plan.duration_days });
    router.push('/subscribe' as Href);
  };
  const openPlan = (plan: Plan) =>
    router.push({ pathname: '/plan/[id]', params: { id: String(plan.id) } });

  /** `direct` goes straight to choosing days; the others open the plan first. */
  const cards = (plans: Plan[], direct: boolean) =>
    plans.map((plan, index) => (
      <StaggerItem key={plan.id} index={index}>
        <PlanCard
          plan={plan}
          featured={direct && plan.id === featuredId}
          selected={source?.kind === 'plan' && source.planId === plan.id}
          onPress={openPlan}
          onSelect={direct ? selectPlan : undefined}
        />
      </StaggerItem>
    ));

  return (
    <View className="mt-8 gap-5 px-5" testID="ready-plans">
      <View>
        <Text accessibilityRole="header" className="text-xl font-bold text-text-primary">
          {t('builder.ready.title')}
        </Text>
        <Text className="mt-1 text-sm text-text-secondary">{t('builder.ready.body')}</Text>
      </View>

      {searchable ? (
        <SearchField value={term} onChange={setTerm} placeholder={t('builder.ready.search')} />
      ) : null}
      {rows.length + rest.length === 0 ? (
        <Text className="text-sm text-text-secondary">
          {t('catalog.foods.nothingMatches', { term: term.trim() })}
        </Text>
      ) : null}

      {answered && exact.length > 0 ? <Heading title={t('builder.results.exact')} /> : null}
      {cards(exact, true)}

      {close.length > 0 ? (
        <Heading title={t('builder.results.close')} body={t('builder.results.closeBody')} />
      ) : null}
      {cards(close, true)}

      {conflicts.length > 0 ? (
        <View testID="plans-conflict" className="gap-5">
          <Heading
            title={`⚠️ ${t('builder.ready.conflictTitle')}`}
            body={t('builder.ready.conflictBody')}
          />
          {cards(conflicts, false)}
        </View>
      ) : null}

      {notReady.length > 0 ? (
        <View testID="plans-soon" className="gap-5">
          <Heading title={t('builder.ready.soonTitle')} body={t('builder.ready.soonBody')} />
          {cards(notReady, false)}
        </View>
      ) : null}
    </View>
  );
}

function Heading({ title, body }: { title: string; body?: string }) {
  return (
    <View className="mt-1">
      <Text accessibilityRole="header" className="text-base font-bold text-text-primary">
        {title}
      </Text>
      {body ? <Text className="mt-0.5 text-xs leading-4 text-text-muted">{body}</Text> : null}
    </View>
  );
}

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { Button, SkeletonText, Stepper } from '@/components/ui';
import type { MenuItem } from '@/lib/api/types/catalog';
import { useMenu } from '@/lib/query/hooks/useFoods';
import { searchList } from '@/lib/search';
import { cn, formatMoney } from '@/lib/utils';

import { FoodImage } from './FoodImage';
import { SearchField } from './ListFilters';

/** Dishes of the full menu shown before "Show more"; a search shows every match. */
const PAGE = 20;

interface Props {
  /** menu_item_id → quantity. */
  quantities: Record<number, number>;
  onChange: (item: MenuItem, quantity: number) => void;
  disabled?: boolean;
}

/** Extra food: the admin's add-ons first, then the whole menu, with search. */
export function FoodPicker({ quantities, onChange, disabled = false }: Props) {
  const { t } = useTranslation();
  const { data: menu, isLoading } = useMenu();
  const [term, setTerm] = useState('');
  const [shown, setShown] = useState(PAGE);

  const { addons, others } = useMemo(() => {
    const found = searchList(menu ?? [], term, (item) => ({
      name: item.name,
      more: [item.category?.name, item.description],
    }));
    return { addons: found.filter((i) => i.is_addon), others: found.filter((i) => !i.is_addon) };
  }, [menu, term]);

  const searching = term.trim() !== '';
  const visible = searching ? others : others.slice(0, shown);

  if (isLoading) return <SkeletonText lines={6} />;

  const row = (item: MenuItem) => {
    const quantity = quantities[item.id] ?? 0;
    return (
      <View
        key={item.id}
        testID={`pick-${item.id}`}
        className={cn(
          'flex-row items-center gap-3 rounded-2xl border p-3',
          quantity > 0 ? 'border-brand-500 bg-brand-50' : 'border-border',
        )}
      >
        <FoodImage uri={item.image_url} glyphSize="sm" className="h-12 w-12 rounded-xl" />
        <View className="flex-1">
          <Text numberOfLines={1} className="text-sm font-bold text-text-primary">
            {item.name}
          </Text>
          <Text className="mt-0.5 text-xs font-semibold text-brand-500">
            {formatMoney(item.base_price)}
          </Text>
        </View>
        {quantity > 0 ? (
          <Stepper
            size="sm"
            value={quantity}
            min={1}
            label={t('ordering.a11y.quantity', { name: item.name })}
            disabled={disabled}
            onChange={(next) => onChange(item, next)}
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('ordering.a11y.add', { name: item.name })}
            disabled={disabled}
            onPress={() => onChange(item, 1)}
            className={cn('rounded-xl bg-surface-muted px-3 py-2 active:opacity-70', disabled && 'opacity-40')}
          >
            <Text className="text-xs font-bold text-text-primary">{t('common.actions.add')}</Text>
          </Pressable>
        )}
      </View>
    );
  };

  return (
    <View className="gap-3">
      <SearchField value={term} onChange={setTerm} placeholder={t('ordering.extras.search')} />
      {addons.length > 0 ? (
        <>
          <Text className="text-sm font-bold text-text-primary">{t('ordering.extras.addons')}</Text>
          {addons.map(row)}
        </>
      ) : null}
      {others.length > 0 ? (
        <>
          <Text className="text-sm font-bold text-text-primary">{t('ordering.extras.fullMenu')}</Text>
          {visible.map(row)}
          {visible.length < others.length ? (
            <Button
              testID="pick-more"
              label={t('ordering.extras.showMore')}
              variant="ghost"
              size="sm"
              onPress={() => setShown((n) => n + PAGE)}
            />
          ) : null}
        </>
      ) : null}
      {addons.length + others.length === 0 ? (
        <Text className="py-4 text-center text-sm text-text-muted">
          {searching ? t('ordering.extras.noMatches') : t('ordering.extras.emptyTitle')}
        </Text>
      ) : null}
    </View>
  );
}

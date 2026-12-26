import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { Input } from '@/components/ui';
import { districtKey } from '@/lib/location/districts';
import { cn } from '@/lib/utils';

export interface PlaceOption {
  id: number;
  name_en: string;
  name_ar: string | null;
}

/** Enough to scroll through; past this, searching is quicker. */
const SHOWN = 40;

interface Props<T extends PlaceOption> {
  label: string;
  /** What is picked, or typed before the list arrived. */
  value: string;
  placeholder: string;
  options: readonly T[];
  selectedId?: number;
  onSelect: (option: T) => void;
  error?: string;
  testID: string;
}

/**
 * A searchable list that opens under its field. Inline rather than a second
 * sheet: it is already inside the address sheet, and stacked sheets close each
 * other. Either language finds a place.
 */
export function PlaceSelect<T extends PlaceOption>({
  label,
  value,
  placeholder,
  options,
  selectedId,
  onSelect,
  error,
  testID,
}: Props<T>) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');

  const key = districtKey(term);
  const found = key
    ? options.filter((o) => districtKey(o.name_en).includes(key) || districtKey(o.name_ar).includes(key))
    : options;
  const nameOf = (o: PlaceOption) => (i18n.language === 'ar' && o.name_ar ? o.name_ar : o.name_en);
  const selected = options.find((o) => o.id === selectedId);
  const shown = selected ? nameOf(selected) : value;

  return (
    <View className="gap-1.5">
      <Text className="text-sm font-semibold text-text-primary">{label}</Text>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown || placeholder}`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setTerm('');
          setOpen((was) => !was);
        }}
        className={cn(
          'flex-row items-center justify-between rounded-2xl border bg-surface px-4 py-3.5',
          error ? 'border-danger' : 'border-border',
        )}
      >
        <Text className={cn('flex-1 text-base', shown ? 'text-text-primary' : 'text-text-muted')}>
          {shown || placeholder}
        </Text>
        <Text className="text-text-muted">{open ? '▴' : '▾'}</Text>
      </Pressable>
      {error ? <Text className="text-xs text-danger">{error}</Text> : null}

      {open ? (
        <View className="rounded-2xl border border-border p-2">
          <Input
            testID={`${testID}-search`}
            value={term}
            onChangeText={setTerm}
            placeholder={t('location.form.search')}
            accessibilityLabel={t('location.form.search')}
            autoCorrect={false}
          />
          {found.slice(0, SHOWN).map((option) => (
            <Pressable
              key={option.id}
              accessibilityRole="button"
              accessibilityState={{ selected: option.id === selectedId }}
              onPress={() => {
                onSelect(option);
                setOpen(false);
              }}
              className={cn('rounded-xl px-3 py-2.5', option.id === selectedId && 'bg-brand-50')}
            >
              <Text className="text-sm text-text-primary">
                {nameOf(option)}
                {option.name_ar ? (
                  <Text className="text-text-muted">
                    {'  '}
                    {nameOf(option) === option.name_en ? option.name_ar : option.name_en}
                  </Text>
                ) : null}
              </Text>
            </Pressable>
          ))}
          {found.length === 0 ? (
            <Text className="px-3 py-2 text-sm text-text-muted">{t('location.form.noMatch')}</Text>
          ) : found.length > SHOWN ? (
            <Text className="px-3 py-2 text-xs text-text-muted">{t('location.form.typeToNarrow')}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text } from 'react-native';

import SearchIcon from '@/components/icons/SearchIcon';
import { Input } from '@/components/ui';
import { colors } from '@/lib/theme';
import { cn } from '@/lib/utils';

/** The search field above a list: the menu, meal boxes, plans. */
export function SearchField({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <Input
      testID="list-search"
      accessibilityLabel={placeholder}
      placeholder={placeholder}
      value={value}
      onChangeText={onChange}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      containerClassName={className}
      left={<SearchIcon color={colors.brand[500]} />}
      right={
        value ? (
          <Pressable
            testID="list-search-clear"
            accessibilityRole="button"
            accessibilityLabel={t('common.actions.clear')}
            hitSlop={12}
            onPress={() => onChange('')}
            className="h-7 w-7 items-center justify-center rounded-full bg-surface-muted active:opacity-70"
          >
            <Text className="text-xs font-bold text-text-secondary">✕</Text>
          </Pressable>
        ) : null
      }
    />
  );
}

export interface FilterChip {
  key: string;
  label: string;
  active: boolean;
  onPress: () => void;
}

/**
 * One sideways row of chips. The negative margin cancels the 20pt padding around
 * it, so the row runs to the screen edge and reads as scrollable.
 */
export function FilterChips({ chips, className }: { chips: FilterChip[]; className?: string }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
      style={{ marginHorizontal: -20, flexGrow: 0 }}
      className={className}
    >
      {chips.map(({ key, label, active, onPress }) => (
        <Pressable
          key={key}
          testID={`chip-${key}`}
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
          onPress={onPress}
          className={cn(
            'min-h-11 justify-center rounded-2xl px-4',
            active ? 'bg-brand-500' : 'bg-surface-muted',
          )}
        >
          <Text
            className={cn(
              'text-sm font-bold capitalize',
              active ? 'text-text-inverse' : 'text-text-secondary',
            )}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

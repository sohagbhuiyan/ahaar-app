import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, Text, View } from 'react-native';

import { PressableScale, StepTransition } from '@/components/ui';
import { dayOfMonth } from '@/lib/deliveries';
import { useFormatters } from '@/lib/i18n/format';
import { addMonths, monthGrid } from '@/lib/subscriptionBuilder';
import { shadows } from '@/lib/theme';
import { cn, isoWeekdayForDate } from '@/lib/utils';

interface Props {
  /** Chosen dates, YYYY-MM-DD. */
  value: string[];
  onToggle: (date: string) => void;
  /** The bookable range, inclusive. */
  first: string;
  last: string;
  /** ISO weekdays that can be picked; all of them when left out. */
  weekdays?: number[];
}

/** A Sunday, to name the columns from. */
const WEEKDAYS = [
  '2023-01-01',
  '2023-01-02',
  '2023-01-03',
  '2023-01-04',
  '2023-01-05',
  '2023-01-06',
  '2023-01-07',
];

const noon = (date: string) => new Date(`${date}T12:00:00`);

/** A month at a time; tap days to add or remove them. */
export function MonthCalendar({ value, onToggle, first, last, weekdays }: Props) {
  const { t } = useTranslation();
  const { formatDate } = useFormatters();
  const [month, setMonth] = useState((value[0] ?? first).slice(0, 7));

  const [year, number] = month.split('-').map(Number);

  const canGoBack = month > first.slice(0, 7);
  const canGoOn = month < last.slice(0, 7);
  const [back, forward] = I18nManager.isRTL ? ['›', '‹'] : ['‹', '›'];

  return (
    <View className="rounded-3xl border border-border bg-surface p-3" style={shadows.card}>
      <View className="mb-2 flex-row items-center justify-between">
        <Arrow
          glyph={back}
          label={t('builder.days.previousMonth')}
          disabled={!canGoBack}
          onPress={() => setMonth(addMonths(month, -1))}
        />
        <Text accessibilityLiveRegion="polite" className="text-base font-bold text-text-primary">
          {formatDate(noon(`${month}-01`), { month: 'long', year: 'numeric' })}
        </Text>
        <Arrow
          glyph={forward}
          label={t('builder.days.nextMonth')}
          disabled={!canGoOn}
          onPress={() => setMonth(addMonths(month, 1))}
        />
      </View>

      <View className="flex-row">
        {WEEKDAYS.map((day) => (
          <Text
            key={day}
            className="flex-1 py-1 text-center text-[11px] font-semibold text-text-muted"
          >
            {formatDate(noon(day), { weekday: 'short' })}
          </Text>
        ))}
      </View>

      <StepTransition index={year * 12 + number}>
        {monthGrid(month).map((week, row) => (
          <View key={row} className="flex-row">
            {week.map((date, column) => {
              if (!date) return <View key={column} className="flex-1" />;
              const selected = value.includes(date);
              // A chosen day can always be removed, even once it has closed.
              const disabled =
                !selected &&
                (date < first ||
                  date > last ||
                  (weekdays !== undefined && !weekdays.includes(isoWeekdayForDate(date))));
              return (
                <PressableScale
                  key={column}
                  selected={selected}
                  pressedScale={0.88}
                  popScale={1.18}
                  testID={`day-${date}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected, disabled }}
                  accessibilityLabel={formatDate(noon(date), {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  })}
                  disabled={disabled}
                  onPress={() => onToggle(date)}
                  className="flex-1"
                  contentClassName="h-11 items-center justify-center"
                >
                  <View
                    className={cn(
                      'h-10 w-10 items-center justify-center rounded-full',
                      selected && 'bg-brand-500',
                    )}
                  >
                    <Text
                      className={cn(
                        'text-sm font-semibold',
                        selected
                          ? 'text-text-inverse'
                          : disabled
                            ? 'text-text-muted opacity-50'
                            : 'text-text-primary',
                      )}
                    >
                      {dayOfMonth(date)}
                    </Text>
                  </View>
                </PressableScale>
              );
            })}
          </View>
        ))}
      </StepTransition>
    </View>
  );
}

function Arrow({
  glyph,
  label,
  disabled,
  onPress,
}: {
  glyph: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        'h-11 w-11 items-center justify-center rounded-full bg-surface-muted active:opacity-70',
        disabled && 'opacity-30',
      )}
    >
      <Text className="text-xl font-bold text-text-primary">{glyph}</Text>
    </Pressable>
  );
}

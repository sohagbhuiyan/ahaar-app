import { Pressable, Text, View } from 'react-native';

import type { PayMethod, PaymentOption } from '@/lib/payments';
import { cn } from '@/lib/utils';

interface Props {
  options: PaymentOption[];
  /** The method the customer picked; `effectiveMethod` decides what is used. */
  value: PayMethod | null;
  onChange: (method: PayMethod) => void;
  className?: string;
}

/**
 * How the customer pays: card, cash on delivery or bKash / Nagad, one at a
 * time.
 *
 * A single-choice list (radio marks), not a set of tick boxes: with three
 * options, several ticked at once would be a state the checkout cannot
 * honour. Same bordered rows as `Checkbox`, so it reads as the same design.
 * Options are built by `paymentOptions`, which already drops what is switched
 * off; a disabled one stays visible with its reason.
 */
export function PaymentMethodPicker({ options, value, onChange, className }: Props) {
  return (
    <View className={cn('gap-2', className)} accessibilityRole="radiogroup">
      {options.map((option) => {
        const on = option.method === value && !option.disabled;
        return (
          <Pressable
            key={option.method}
            testID={`pay-method-${option.method}`}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityHint={option.description}
            accessibilityState={{ checked: on, disabled: option.disabled }}
            disabled={option.disabled}
            onPress={() => onChange(option.method)}
            className={cn(
              'flex-row items-start gap-3 rounded-2xl border-2 px-4 py-3',
              on ? 'border-brand-500 bg-brand-50' : 'border-border bg-surface',
              option.disabled && 'opacity-50',
            )}
          >
            <View
              className={cn(
                'mt-0.5 h-6 w-6 items-center justify-center rounded-full border-2',
                on ? 'border-brand-500 bg-surface' : 'border-border-strong bg-surface',
              )}
            >
              {on ? <View className="h-2.5 w-2.5 rounded-full bg-brand-500" /> : null}
            </View>

            <View className="flex-1">
              <Text
                className={cn(
                  'text-sm font-bold',
                  on ? 'text-brand-700' : 'text-text-primary',
                )}
              >
                {option.label}
              </Text>
              <Text className="mt-1 text-xs leading-5 text-text-secondary">
                {option.description}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

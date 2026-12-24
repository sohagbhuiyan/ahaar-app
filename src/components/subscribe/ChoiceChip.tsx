import { Text } from 'react-native';

import { PressableScale } from '@/components/ui';
import { cn } from '@/lib/utils';

interface Props {
  label: string;
  /** A picture before the label; not read out. */
  icon?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'brand' | 'warning';
  role?: 'radio' | 'checkbox' | 'button';
  testID?: string;
}

/** A tappable answer. At least 44px tall, so it is easy to hit on a phone. */
export function ChoiceChip({
  label,
  icon,
  selected,
  onPress,
  disabled = false,
  tone = 'brand',
  role = 'button',
  testID,
}: Props) {
  return (
    <PressableScale
      selected={selected}
      pressedScale={0.94}
      popScale={1.07}
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={
        role === 'checkbox' ? { checked: selected, disabled } : { selected, disabled }
      }
      disabled={disabled}
      onPress={onPress}
      className={cn(
        'rounded-full border',
        !selected && 'border-border bg-surface',
        selected &&
          (tone === 'warning' ? 'border-warning bg-warning-soft' : 'border-brand-500 bg-brand-50'),
      )}
      contentClassName="min-h-11 justify-center px-4 py-2"
    >
      <Text
        className={cn(
          'text-sm font-semibold',
          !selected && 'text-text-secondary',
          selected && (tone === 'warning' ? 'text-warning' : 'text-brand-700'),
        )}
      >
        {icon ? `${icon} ${label}` : label}
      </Text>
    </PressableScale>
  );
}

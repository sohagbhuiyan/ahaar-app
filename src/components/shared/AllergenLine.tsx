import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';

import { allergenLabelKey, humanise } from '@/lib/constants/diet';
import { cn } from '@/lib/utils';

interface Props {
  allergens: string[];
  /** False: the kitchen has not filled it in, which is not the same as "none". */
  declared: boolean | undefined;
  className?: string;
}

/** What a dish or box contains, in one line. Never silent about not knowing. */
export function AllergenLine({ allergens, declared, className }: Props) {
  const { t } = useTranslation();
  const names = allergens
    .map((a) => t(allergenLabelKey(a), { defaultValue: humanise(a) }))
    .join(', ');

  return (
    <Text className={cn('text-[11px] leading-4 text-text-muted', className)}>
      {names ? t('builder.allergens.contains', { list: names }) : null}
      {names && !declared ? ' · ' : null}
      {declared ? (names ? null : t('builder.allergens.none')) : t('builder.allergens.unknown')}
    </Text>
  );
}

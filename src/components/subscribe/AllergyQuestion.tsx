import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { Button } from '@/components/ui';
import {
  ALLERGENS,
  allergenLabelKey,
  foodIcon,
  groupFoodTags,
  humanise,
} from '@/lib/constants/diet';

import { ChoiceChip } from './ChoiceChip';

interface Props {
  /** The allergens the API knows; the built-in list until it has loaded. */
  allergens?: string[];
  /** Null = not answered yet. */
  value: string[] | null;
  /** Allergies in the customer's profile. Always avoided, whatever is answered. */
  saved?: string[];
  onDone: (allergies: string[]) => void;
}

/**
 * Asked before any food is shown: allergies or foods you avoid
 * (religion, taste), and which.
 *
 * "No" is an answer of its own and moves on at once; "Yes" opens the list.
 */
export function AllergyQuestion({ allergens, value, saved = [], onDone }: Props) {
  const { t } = useTranslation();
  const [hasAllergies, setHasAllergies] = useState<boolean | null>(
    value === null ? null : value.length > 0,
  );
  const [picked, setPicked] = useState<string[]>(value ?? []);

  // The profile may load after this opened, so it is read, not copied to state.
  const open = hasAllergies ?? (saved.length > 0 ? true : null);
  const list = allergens?.length ? allergens : ALLERGENS;
  const chosen = [...new Set([...saved, ...picked])];

  const toggle = (allergen: string) =>
    setPicked((current) =>
      current.includes(allergen) ? current.filter((a) => a !== allergen) : [...current, allergen],
    );

  return (
    <View>
      <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
        <ChoiceChip
          testID="allergy-no"
          role="radio"
          label={t('builder.allergies.no')}
          selected={open === false}
          onPress={() => {
            setHasAllergies(false);
            setPicked([]);
            onDone([]);
          }}
        />
        <ChoiceChip
          testID="allergy-yes"
          role="radio"
          label={t('builder.allergies.yes')}
          selected={open === true}
          onPress={() => setHasAllergies(true)}
        />
      </View>

      {saved.length > 0 ? (
        <Text className="mt-3 text-xs leading-5 text-text-secondary">
          {t('builder.allergies.fromProfile')}
        </Text>
      ) : null}

      {open ? (
        <View className="mt-4">
          <Text className="mb-2 text-sm font-semibold text-text-primary">
            {t('builder.allergies.which')}
          </Text>
          {groupFoodTags<string>(list).map((group) => (
            <View key={group.key} className="mb-4">
              <Text className="mb-2 text-xs font-semibold text-text-secondary">
                {t(`profile.diet.groups.${group.key}`)}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {group.tags.map((allergen) => (
                  <ChoiceChip
                    key={allergen}
                    testID={`allergen-${allergen}`}
                    role="checkbox"
                    tone="warning"
                    icon={foodIcon(allergen)}
                    label={t(allergenLabelKey(allergen), { defaultValue: humanise(allergen) })}
                    selected={chosen.includes(allergen)}
                    disabled={saved.includes(allergen)}
                    onPress={() => toggle(allergen)}
                  />
                ))}
              </View>
            </View>
          ))}
          <Button
            testID="allergies-continue"
            label={t('common.actions.continue')}
            className="mt-1"
            disabled={chosen.length === 0}
            onPress={() => onDone(chosen)}
          />
        </View>
      ) : null}
    </View>
  );
}

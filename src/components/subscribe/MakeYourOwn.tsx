import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import BrandDecor from '@/components/illustrations/BrandDecor';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';

const POINTS = [
  { key: 'meals', icon: '🍽️' },
  { key: 'days', icon: '📅' },
  { key: 'boxes', icon: '🍱' },
] as const;

/** The top of the questions: what they are for. In full on the first one, a single line after it. */
export function MakeOwnHeader({ compact }: { compact: boolean }) {
  const { t } = useTranslation();
  if (compact) {
    return (
      <View testID="make-own-header" className="bg-brand-700 px-5 py-3">
        <Text className="text-sm font-bold text-text-inverse">👨‍🍳 {t('builder.own.title')}</Text>
      </View>
    );
  }
  return (
    <View testID="make-own-header" className="overflow-hidden bg-brand-700 px-5 py-5">
      <BrandDecor />
      <Text accessibilityRole="header" className="text-xl font-bold text-text-inverse">
        {t('builder.own.title')}
      </Text>
      <Text className="mt-1 text-sm leading-5 text-text-inverse">{t('builder.own.body')}</Text>
      <View className="mt-3 flex-row flex-wrap gap-2">
        {POINTS.map(({ key, icon }) => (
          <View key={key} className="rounded-full bg-white/20 px-3 py-1.5">
            <Text className="text-xs font-semibold text-text-inverse">
              {icon} {t(`builder.own.points.${key}`)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Next to ready-made plans: the invitation to make one instead. */
export function MakeOwnCard({ onPress, className }: { onPress: () => void; className?: string }) {
  const { t } = useTranslation();
  return (
    <View
      testID="make-own-card"
      className={cn('overflow-hidden rounded-3xl bg-brand-700 p-5', className)}
    >
      <BrandDecor />
      <Text accessibilityRole="header" className="text-lg font-bold text-text-inverse">
        {t('builder.own.cardTitle')}
      </Text>
      <Text className="mt-1 text-sm leading-5 text-text-inverse">{t('builder.own.body')}</Text>
      <Button
        testID="make-own"
        label={t('builder.own.cta')}
        variant="outline"
        className="mt-4 border-white bg-surface"
        onPress={onPress}
      />
    </View>
  );
}

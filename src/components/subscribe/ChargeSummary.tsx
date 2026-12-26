import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { PriceBreakdown } from '@/components/shared/PriceBreakdown';
import { AnimatedAmount } from '@/components/ui';
import type { Breakdown } from '@/lib/api/types/pricing';
import { formatMoney } from '@/lib/utils';

interface Props {
  /** The plan's own price. */
  price: number;
  /** The card fee as the server priced it; 0 for every other way to pay. */
  fee: number;
  /** What the customer is charged. */
  total: number;
  /** Prefix for the test ids. */
  testID: string;
  /** The server's full breakdown for the chosen method and address. */
  breakdown?: Breakdown | null;
  /** Said under the price when there is no breakdown yet. */
  note?: string;
}

/**
 * The last line before paying: what is charged now. Paying by card adds the
 * processing fee as a line of its own; any other method shows the plain price.
 */
export function ChargeSummary({ price, fee, total, testID, breakdown, note }: Props) {
  const { t } = useTranslation();
  if (breakdown) {
    return (
      <PriceBreakdown
        breakdown={breakdown}
        itemsLabel={t('builder.checkout.planPrice')}
        testID={testID}
        className="mb-3"
        deliveryIncluded
      />
    );
  }
  return (
    <View className="mb-3">
      {fee > 0 ? (
        <Animated.View
          testID={`${testID}-fee`}
          entering={FadeInDown.duration(200)}
          className="mb-1 gap-1"
        >
          <Line label={t('builder.checkout.planPrice')} value={formatMoney(price)} />
          <Line label={t('ordering.cart.cardFee')} value={formatMoney(fee)} />
          <Text className="text-xs text-text-muted">{t('builder.checkout.cardFeeNote')}</Text>
        </Animated.View>
      ) : null}
      {note ? (
        <Text testID={`${testID}-note`} className="mb-1 text-xs text-text-muted">
          {note}
        </Text>
      ) : null}
      <View accessibilityLiveRegion="polite" className="flex-row items-center justify-between">
        <Text className="text-base font-bold text-text-primary">{t('ordering.total')}</Text>
        <AnimatedAmount amount={formatMoney(total)}>
          <Text testID={`${testID}-total`} className="text-xl font-bold text-brand-700">
            {formatMoney(total)}
          </Text>
        </AnimatedAmount>
      </View>
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="flex-1 text-sm text-text-secondary">{label}</Text>
      <Text className="text-sm font-semibold text-text-primary">{value}</Text>
    </View>
  );
}

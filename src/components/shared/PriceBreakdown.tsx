import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import type { Breakdown } from '@/lib/api/types/pricing';
import { formatMoney } from '@/lib/utils';

interface Props {
  breakdown: Breakdown;
  /** What the first line is: items, plan price… */
  itemsLabel: string;
  /** Prefix for the test ids. */
  testID: string;
  className?: string;
  /** A subscription plan: delivery is already in its price. */
  deliveryIncluded?: boolean;
}

/**
 * The one breakdown every checkout shows: price, delivery, card fee, VAT, total.
 * Every figure is the server's.
 */
export function PriceBreakdown({
  breakdown: b,
  itemsLabel,
  testID,
  className,
  deliveryIncluded,
}: Props) {
  const { t } = useTranslation();
  return (
    <View testID={`${testID}-breakdown`} className={className}>
      <View className="gap-1">
        <Line testID={`${testID}-items`} label={itemsLabel} value={formatMoney(b.subtotal)} />
        <Line
          testID={`${testID}-delivery`}
          label={t('ordering.pricing.delivery')}
          value={
            b.delivery_fee > 0
              ? formatMoney(b.delivery_fee)
              : t(deliveryIncluded ? 'ordering.pricing.included' : 'ordering.cart.free')
          }
        />
        {b.card_fee > 0 ? (
          <Line testID={`${testID}-fee`} label={t('ordering.cart.cardFee')} value={formatMoney(b.card_fee)} />
        ) : null}
        {b.vat_amount > 0 ? (
          <Line
            testID={`${testID}-vat`}
            label={t(b.vat_included ? 'ordering.pricing.vatIncluded' : 'ordering.pricing.vat', {
              rate: b.vat_rate,
            })}
            value={formatMoney(b.vat_included ? b.vat_amount : b.vat_added)}
          />
        ) : null}
      </View>
      <View accessibilityLiveRegion="polite" className="mt-2 flex-row items-center justify-between gap-3">
        <Text className="text-base font-bold text-text-primary">{t('ordering.total')}</Text>
        <Text testID={`${testID}-total`} className="text-xl font-bold text-brand-700">
          {formatMoney(b.total)}
        </Text>
      </View>
    </View>
  );
}

function Line({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View testID={testID} className="flex-row items-center justify-between gap-3">
      <Text className="flex-1 text-sm text-text-secondary">{label}</Text>
      <Text className="text-sm font-semibold text-text-primary">{value}</Text>
    </View>
  );
}

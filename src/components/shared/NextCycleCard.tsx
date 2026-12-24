import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { toast } from 'sonner-native';

import { Badge, Button, Card } from '@/components/ui';
import { isApiError } from '@/lib/api/types/common';
import type { NextCycle } from '@/lib/api/types/subscription';
import { orderRef } from '@/lib/orderNumber';
import { useWithdrawRenewal } from '@/lib/query/hooks';
import { cn, formatLongDate, formatMoney } from '@/lib/utils';

import { CashPlanCard } from './CashPlanCard';
import { ManualPaymentCard } from './ManualPaymentCard';

interface Props {
  cycle: NextCycle;
  className?: string;
}

/**
 * The cycle after the current one: paid and queued (`scheduled`, starts the
 * day after this one ends; pausing moves it), or still waiting for payment
 * (`pending`: the bKash / Nagad hand-off, and it can be withdrawn).
 */
export function NextCycleCard({ cycle, className }: Props) {
  const { t } = useTranslation();
  const withdraw = useWithdrawRenewal();
  const unpaid = cycle.status === 'pending';

  const onWithdraw = () =>
    withdraw.mutate(cycle.id, {
      onSuccess: () => toast.success(t('account.renewal.withdrawn')),
      onError: (e) => toast.error(isApiError(e) ? e.message : t('account.renewal.failed')),
    });

  return (
    <Card className={cn('border-brand-200', className)}>
      <View testID="next-cycle-card" className="gap-3 p-5">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1">
            <Text className="text-xs font-semibold uppercase text-text-muted">
              {t('account.renewal.nextCycle')}
            </Text>
            <Text className="mt-0.5 text-base font-bold text-text-primary">
              {cycle.plan?.name ?? t('account.deliveries.yourPlan')}
              <Text className="text-sm font-normal text-text-muted">{` · ⁨${orderRef(cycle)}⁩`}</Text>
            </Text>
          </View>
          <Badge
            label={cycle.awaiting_acceptance ? t('account.cashPlan.status') : unpaid ? t('account.summary.awaitingPayment') : t('account.summary.upNext')}
            variant={unpaid ? 'warning' : 'brand'}
          />
        </View>

        <Text className="text-sm text-text-primary">
          {unpaid && !cycle.awaiting_acceptance
            ? t('account.renewal.nextUnpaid', { start: formatLongDate(cycle.start_date) })
            : t('account.renewal.nextQueued', {
                start: formatLongDate(cycle.start_date),
                end: formatLongDate(cycle.end_date),
              })}
        </Text>
        {cycle.price_paid > 0 ? (
          <Text className="text-xs text-text-secondary">
            {t('account.renewal.price', { amount: formatMoney(cycle.price_paid) })}
          </Text>
        ) : null}

        <ManualPaymentCard payment={cycle.payment} />
        <CashPlanCard plan={cycle} />

        {unpaid ? (
          <Button
            testID="withdraw-renewal"
            label={t('account.renewal.withdraw')}
            variant="outline"
            loading={withdraw.isPending}
            onPress={onWithdraw}
          />
        ) : (
          <Text className="text-xs text-text-muted">{t('account.renewal.pauseMoves')}</Text>
        )}
      </View>
    </Card>
  );
}

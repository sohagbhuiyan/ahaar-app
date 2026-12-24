import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import type { Subscription } from '@/lib/api/types/subscription';
import { cn, formatMoney } from '@/lib/utils';

interface Props {
  plan: Pick<Subscription, 'awaiting_acceptance' | 'cash_to_collect'>;
  className?: string;
}

/**
 * A plan bought with cash on delivery: first we still have to accept it, then
 * the amount to have ready for the driver. Nothing once the cash is handed over.
 */
export function CashPlanCard({ plan, className }: Props) {
  const { t } = useTranslation();
  const waiting = plan.awaiting_acceptance;
  if (!waiting && plan.cash_to_collect == null) return null;
  const amount = formatMoney(plan.cash_to_collect ?? 0);

  return (
    <View
      testID={waiting ? 'cash-plan-waiting' : 'cash-plan-due'}
      className={cn('gap-1 rounded-2xl border border-warning/30 bg-warning-soft p-4', className)}
    >
      <Text className="text-sm font-bold text-text-primary">
        {waiting ? t('account.cashPlan.waitingTitle') : t('account.cashPlan.dueTitle', { amount })}
      </Text>
      <Text className="text-xs text-text-secondary">
        {waiting ? t('account.cashPlan.waitingBody') : t('account.cashPlan.dueBody')}
      </Text>
    </View>
  );
}

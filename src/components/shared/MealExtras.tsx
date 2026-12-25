import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { toast } from 'sonner-native';

import { AlertDialog, Badge } from '@/components/ui';
import { isApiError } from '@/lib/api/types/common';
import type { MealExtra } from '@/lib/api/types/subscription';
import { orderRef } from '@/lib/orderNumber';
import { useCancelOrder } from '@/lib/query/hooks/useOrders';
import { cn, formatMoney } from '@/lib/utils';

const OWED = new Set(['awaiting_transfer', 'awaiting_payment', 'unpaid']);

/**
 * Paid food already riding on a meal, with what is still to pay and, while the
 * server says so (`can_cancel`), a way to cancel it.
 */
export function MealExtras({
  extras,
  className,
}: {
  extras: MealExtra[];
  className?: string;
}) {
  const { t } = useTranslation();
  const cancel = useCancelOrder();
  const [target, setTarget] = useState<MealExtra | null>(null);
  if (extras.length === 0) return null;

  return (
    <View className={cn('gap-2', className)}>
      {extras.map((extra) => (
        <View key={extra.order_id} testID={`extra-${extra.order_id}`} className="rounded-xl bg-surface-muted px-3 py-2">
          <Text className="text-xs font-semibold text-text-primary">
            {extra.items
              .map((i) => t('ordering.itemQty', { qty: i.quantity, name: i.name }))
              .join(t('ordering.listSeparator'))}
          </Text>
          <View className="mt-1 flex-row items-center justify-between gap-2">
            <Text className="flex-1 text-xs text-text-muted">
              #{orderRef({ id: extra.order_id, order_number: extra.order_number })} ·{' '}
              {formatMoney(extra.total_amount)}
            </Text>
            <Badge
              label={t(`ordering.extras.state.${extra.payment_state}`, { defaultValue: extra.payment_state })}
              variant={OWED.has(extra.payment_state) ? 'warning' : 'muted'}
            />
          </View>
          {extra.can_cancel ? (
            <Pressable
              testID={`cancel-extra-${extra.order_id}`}
              accessibilityRole="button"
              onPress={() => setTarget(extra)}
              className="mt-1 self-start py-1"
            >
              <Text className="text-xs font-bold text-danger">{t('ordering.extras.cancel')}</Text>
            </Pressable>
          ) : null}
        </View>
      ))}

      <AlertDialog
        open={target !== null}
        onClose={() => setTarget(null)}
        onConfirm={() => {
          if (!target) return;
          cancel.mutate(
            { id: target.order_id },
            {
              onSuccess: () => {
                setTarget(null);
                toast.success(t('ordering.orderDetail.cancelled'));
              },
              onError: (e) => {
                setTarget(null);
                toast.error(isApiError(e) ? e.message : t('ordering.orderDetail.cancelFailed'));
              },
            },
          );
        }}
        title={t('ordering.orderDetail.cancelTitle')}
        description={t('ordering.extras.cancelBody')}
        confirmLabel={t('ordering.orderDetail.cancelConfirm')}
        cancelLabel={t('ordering.orderDetail.keep')}
        destructive
        loading={cancel.isPending}
      />
    </View>
  );
}

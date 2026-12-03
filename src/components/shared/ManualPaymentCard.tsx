import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { Button } from '@/components/ui';
import type { Payment } from '@/lib/api/types/order';
import { isAwaitingManual, openWhatsApp } from '@/lib/payments';
import { cn, formatMoney } from '@/lib/utils';

interface Props {
  payment: Payment | null | undefined;
  className?: string;
}

/**
 * The bKash / Nagad hand-off for an unpaid order or plan: who to WhatsApp,
 * the order number to quote and the amount. Text is selectable so it can be
 * copied by long-press when WhatsApp is not on this phone. Renders nothing
 * once the payment is no longer waiting.
 */
export function ManualPaymentCard({ payment, className }: Props) {
  const { t } = useTranslation();
  if (!isAwaitingManual(payment)) return null;
  const m = payment.manual;

  const expires = m.expires_at
    ? new Date(m.expires_at).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <View
      testID="manual-payment-card"
      className={cn('gap-3 rounded-2xl border border-success/30 bg-success-soft p-4', className)}
    >
      <Text className="text-sm font-bold text-text-primary">
        {t('ordering.manual.title', { method: m.label })}
      </Text>
      <Text className="text-xs leading-5 text-text-secondary">
        {t('ordering.manual.explain', { method: m.label })}
      </Text>

      <View className="gap-1">
        <Row label={t('ordering.manual.reference')} value={m.reference} />
        <Row label={t('ordering.manual.amount')} value={formatMoney(Number(m.amount))} />
        {m.whatsapp_number ? (
          <Row label={t('ordering.manual.whatsapp')} value={m.whatsapp_number} />
        ) : null}
      </View>

      {m.whatsapp_url ? (
        <Button
          testID="manual-payment-whatsapp"
          label={t('ordering.manual.open')}
          onPress={() => void openWhatsApp(m.whatsapp_url)}
        />
      ) : null}

      {expires ? (
        <Text className="text-xs text-text-muted">{t('ordering.manual.expires', { time: expires })}</Text>
      ) : null}
      <Text className="text-xs text-text-muted">{t('ordering.manual.noWhatsApp')}</Text>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="text-xs text-text-secondary">{label}</Text>
      <Text selectable className="text-sm font-bold text-text-primary" style={{ writingDirection: 'ltr' }}>
        {value}
      </Text>
    </View>
  );
}

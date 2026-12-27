import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { orderingState, type OrderingStatus, type OrderKinds } from '@/lib/api/endpoints/ordering';
import { useOrderingStatus } from '@/lib/query/hooks/useOrdering';
import { cn } from '@/lib/utils';

/** "HH:MM" business time in the reader's own clock format. */
function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
      new Date(2000, 0, 1, h, m),
    );
  } catch {
    return hhmm;
  }
}

interface NoticeProps {
  status: OrderingStatus | undefined;
  /** What is being ordered here: only its own switch matters. */
  kinds: OrderKinds;
  onlyWhenClosed?: boolean;
  className?: string;
}

/**
 * Replaces the old day + meal-time pickers: menu-item orders are ASAP. Says so
 * while the kitchen is open; while it is closed, or the admin has switched
 * ordering off, says that instead.
 */
export function OrderingNotice({ status, kinds, onlyWhenClosed = false, className }: NoticeProps) {
  const { t } = useTranslation();
  const { dishesOff, boxesOff, off, closed } = orderingState(status, kinds);
  const hours =
    status && !status.all_day
      ? t('ordering.order.asap.hours', {
          open: clockLabel(status.open_time),
          close: clockLabel(status.close_time),
        })
      : null;

  if (!status || !closed) {
    if (onlyWhenClosed) return null;
    return (
      <View testID="order-asap-notice" className={cn('rounded-2xl bg-brand-50 px-4 py-3', className)}>
        <Text className="text-sm font-bold text-text-primary">⚡ {t('ordering.order.asap.asapTitle')}</Text>
        <Text className="mt-1 text-xs text-text-secondary">{t('ordering.order.asap.asapBody')}</Text>
        {hours ? <Text className="mt-1 text-xs text-text-muted">{hours}</Text> : null}
      </View>
    );
  }

  // Say which part is off while the other can still be bought.
  const boxesAccepting = status.boxes?.accepting ?? status.accepting;
  const offTitle =
    dishesOff && !boxesOff && boxesAccepting
      ? t('ordering.order.asap.dishesOffTitle')
      : boxesOff && !dishesOff && status.accepting
        ? t('ordering.order.asap.boxesOffTitle')
        : t('ordering.order.asap.pausedTitle');

  return (
    <View
      testID="order-closed-notice"
      accessibilityRole="alert"
      className={cn('rounded-2xl bg-warning-soft px-4 py-3', className)}
    >
      <Text className="text-sm font-bold text-warning">
        {off ? offTitle : t('ordering.order.asap.closedTitle')}
      </Text>
      <Text className="mt-1 text-xs text-warning">
        {off
          ? (status.message ?? t('ordering.order.asap.pausedBody'))
          : t('ordering.order.asap.closedBody', { time: clockLabel(status.open_time) })}
      </Text>
      {!off && hours ? <Text className="mt-1 text-xs text-warning">{hours}</Text> : null}
    </View>
  );
}

/** The notice above dishes and boxes; nothing while they can be ordered. Keeps the status fresh. */
export function OrderingBanner({ kinds, className }: { kinds: OrderKinds; className?: string }) {
  const { data: status } = useOrderingStatus({ poll: true });
  return <OrderingNotice status={status} kinds={kinds} onlyWhenClosed className={className} />;
}

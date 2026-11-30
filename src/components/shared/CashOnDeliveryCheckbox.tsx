import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { Checkbox } from '@/components/ui';
import { CASH_MAX_AMOUNT, isCashAllowedForAmount } from '@/lib/payments';
import { cn, formatMoney } from '@/lib/utils';

interface Props {
  checked: boolean;
  onChange: (next: boolean) => void;
  /**
   * The order total, so the box can state the exact sum and police the cap.
   *
   * Optional because not every flow knows it: a guest order is priced from the
   * delivery's own items server-side, so the app genuinely cannot name a figure
   * before placing it. Left out, the box drops the amount from its copy rather
   * than printing a wrong one, and leaves the ceiling to the API.
   */
  total?: number;
  disabled?: boolean;
  /**
   * Cash on delivery is paused for this customer: an open due from a returned
   * cash order (`cart.cash_restricted` / `account_standing.cash_blocked`). The
   * box stays, disabled, and says why — paying online still works.
   */
  restricted?: boolean;
  className?: string;
}

/**
 * The one control that decides how an order gets paid for.
 *
 * Deliberately a single tick box rather than a two-option list. There are only
 * two ways to pay and one of them is the default, so a pair of radio buttons
 * would make the customer read both to discover that the left one is what
 * already happens. A tick box says the one thing that is actually a choice —
 * "I will pay the rider instead" — and the line underneath says plainly what
 * happens if it is left alone.
 *
 * Above `CASH_MAX_AMOUNT` the box is disabled rather than hidden. A control
 * that vanishes as the basket grows reads as a bug; one that stays put and
 * explains itself reads as a rule. The server enforces the same ceiling in
 * `OrderController::withPayment`, so this is a courtesy, not the guard.
 */
export function CashOnDeliveryCheckbox({
  checked,
  onChange,
  total,
  disabled = false,
  restricted = false,
  className,
}: Props) {
  const { t } = useTranslation();
  const overCap = total !== undefined && !isCashAllowedForAmount(total);
  const isDisabled = disabled || overCap || restricted;
  const off = overCap || restricted;

  const payLine =
    total !== undefined
      ? t('ordering.cod.payAmount', { amount: formatMoney(total) })
      : t('ordering.cod.pay');

  return (
    <View className={cn('gap-2', className)}>
      <Checkbox
        checked={checked && !off}
        onChange={onChange}
        disabled={isDisabled}
        label={t('ordering.cod.label')}
        description={
          restricted
            ? t('dues.cashRestricted')
            : overCap
            ? t('ordering.cod.overCap', { amount: formatMoney(CASH_MAX_AMOUNT) })
            : payLine
        }
      />

      {!checked || off ? (
        <Text className="px-1 text-xs leading-5 text-text-muted">
          {t('ordering.cod.cardHint')}
        </Text>
      ) : (
        <Text className="px-1 text-xs leading-5 text-text-muted">
          {t('ordering.cod.exactChange')}
        </Text>
      )}
    </View>
  );
}

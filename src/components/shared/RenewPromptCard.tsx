import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { Button } from '@/components/ui';
import type { Subscription } from '@/lib/api/types/subscription';
import { isRestart, showsRenewPrompt } from '@/lib/renewal';
import { cn, formatLongDate, todayISO } from '@/lib/utils';

interface Props {
  subscription: Subscription;
  /** Smaller, for Home's plan card. */
  compact?: boolean;
  className?: string;
}

/**
 * "Your plan ends on …: renew" from 3 days before the end, or "Restart" once
 * the plan ended (completed or cancelled). One tap to the pre-filled renew
 * screen. Renders nothing when there is nothing to offer (not yet, already
 * renewed, or the server says it can't be renewed).
 */
export function RenewPromptCard({ subscription, compact = false, className }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  if (!showsRenewPrompt(subscription, todayISO())) return null;

  const restart = isRestart(subscription);
  const open = () =>
    router.push({ pathname: '/subscriptions/[id]/renew', params: { id: String(subscription.id) } });

  return (
    <View
      testID="renew-prompt"
      className={cn('gap-2 rounded-2xl border-2 border-brand-500 bg-brand-50 p-4', className)}
    >
      <Text className="text-sm font-bold text-text-primary">
        {restart
          ? t('account.renewal.promptRestartTitle')
          : t('account.renewal.promptTitle', { date: formatLongDate(subscription.end_date) })}
      </Text>
      {!compact ? (
        <Text className="text-xs text-text-secondary">
          {restart
            ? t('account.renewal.promptRestartBody')
            : t('account.renewal.promptBody', {
                start: subscription.renewal?.proposed_start
                  ? formatLongDate(subscription.renewal.proposed_start)
                  : '—',
              })}
        </Text>
      ) : null}
      <Button
        testID="renew-cta"
        label={restart ? t('account.renewal.restartCta') : t('account.renewal.renewCta')}
        size={compact ? 'sm' : 'md'}
        onPress={open}
      />
    </View>
  );
}

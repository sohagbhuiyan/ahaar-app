import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { accountNotice, type AccountNotice, type DuesRefusal } from '@/lib/dues';
import { openPolicy } from '@/lib/legal';
import { useProfile } from '@/lib/query/hooks';
import { useAppLocale } from '@/lib/store/useLanguageStore';
import { cn, formatMoney } from '@/lib/utils';

/** The website's contact page, in the app's language (the app has no support screen of its own). */
function ContactSupport({ tone }: { tone: 'danger' | 'warning' }) {
  const { t } = useTranslation();
  const locale = useAppLocale();
  return (
    <Pressable
      accessibilityRole="link"
      testID="dues-contact"
      onPress={() => void openPolicy(locale, '/contact')}
      className="mt-2 self-start active:opacity-70"
    >
      <Text className={cn('text-sm font-bold underline', tone === 'danger' ? 'text-danger' : 'text-warning')}>
        {t('dues.contactSupport')}
      </Text>
    </Pressable>
  );
}

export function accountNoticeText(t: TFunction, notice: AccountNotice): string {
  if (notice.kind === 'hold') {
    const amount = formatMoney(notice.amount);
    return notice.orderId ? t('dues.hold', { order: notice.orderNumber ?? notice.orderId, amount }) : t('dues.holdNoOrder', { amount });
  }
  return notice.orderId ? t('dues.cashPaused', { order: notice.orderNumber ?? notice.orderId }) : t('dues.cashPausedNoOrder');
}

export function AccountNoticeCard({ notice, className }: { notice: AccountNotice; className?: string }) {
  const { t } = useTranslation();
  const hold = notice.kind === 'hold';
  return (
    <View
      testID={`account-notice-${notice.kind}`}
      accessibilityRole={hold ? 'alert' : 'summary'}
      className={cn('rounded-2xl px-4 py-3', hold ? 'bg-danger-soft' : 'bg-warning-soft', className)}
    >
      <Text className={cn('text-sm leading-5', hold ? 'text-danger' : 'text-warning')}>
        {accountNoticeText(t, notice)}
      </Text>
      {hold ? <ContactSupport tone="danger" /> : null}
    </View>
  );
}

/**
 * The signed-in customer's standing from `GET /me`: red while the account is
 * on hold (a confirmed due), amber while only cash on delivery is paused.
 * Nothing for an account in good standing (or signed out).
 */
export function AccountStandingNotice({ className }: { className?: string }) {
  const { data: profile } = useProfile();
  const notice = accountNotice(profile?.account_standing);
  if (!notice) return null;
  return <AccountNoticeCard notice={notice} className={className} />;
}

/** A purchase the API refused because of dues: what happened and what to do. */
export function DuesRefusalCard({ refusal, className }: { refusal: DuesRefusal; className?: string }) {
  const { t } = useTranslation();
  const hold = refusal.kind === 'dues_outstanding';
  return (
    <View
      testID={`dues-refusal-${refusal.kind}`}
      accessibilityRole="alert"
      className={cn('rounded-2xl px-4 py-3', hold ? 'bg-danger-soft' : 'bg-warning-soft', className)}
    >
      <Text className={cn('text-sm leading-5', hold ? 'text-danger' : 'text-warning')}>
        {hold ? t('dues.refusedHold', { amount: formatMoney(refusal.outstanding) }) : t('dues.refusedCash')}
      </Text>
      {hold ? <ContactSupport tone="danger" /> : null}
    </View>
  );
}

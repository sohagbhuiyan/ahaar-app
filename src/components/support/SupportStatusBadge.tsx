import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import type { SupportStatus } from '@/lib/api/types/support';
import { cn } from '@/lib/utils';

const TONE: Record<SupportStatus, { box: string; text: string }> = {
  open: { box: 'bg-brand-50', text: 'text-brand-700' },
  awaiting_staff: { box: 'bg-brand-50', text: 'text-brand-700' },
  awaiting_customer: { box: 'bg-info-soft', text: 'text-info' },
  resolved: { box: 'bg-success-soft', text: 'text-success' },
};

/** The customer's words for a status: open and awaiting_staff both read "With our team". */
export function SupportStatusBadge({ status }: { status: SupportStatus }) {
  const { t } = useTranslation();
  const tone = TONE[status] ?? TONE.open;
  return (
    <View className={cn('rounded-full px-2.5 py-1', tone.box)}>
      <Text className={cn('text-[11px] font-bold', tone.text)}>{t(`support.status.${status}`)}</Text>
    </View>
  );
}

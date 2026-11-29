import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { POLICY_LINKS, openPolicy } from '@/lib/legal';
import { useAppLocale } from '@/lib/store/useLanguageStore';
import { cn } from '@/lib/utils';

/**
 * "Legal & policies": every customer policy, opened from the website in the
 * app's language. Shown on the profile screen, signed in or not.
 */
export function LegalLinksCard({ className }: { className?: string }) {
  const { t } = useTranslation();
  const locale = useAppLocale();

  return (
    <Card className={cn('p-0', className)}>
      <View className="px-5 pb-2 pt-5">
        <Text className="text-sm font-bold text-text-primary">{t('profile.legal.title')}</Text>
        <Text className="mt-1 text-xs text-text-muted">{t('profile.legal.description')}</Text>
      </View>
      {POLICY_LINKS.map(({ key, path }, i) => (
        <Pressable
          key={key}
          accessibilityRole="link"
          accessibilityHint={t('profile.legal.opensInBrowser')}
          onPress={() => void openPolicy(locale, path)}
          className={cn(
            'flex-row items-center justify-between px-5 py-3.5 active:opacity-70',
            i > 0 && 'border-t border-border',
          )}
        >
          <Text className="text-sm text-text-primary">{t(`profile.legal.${key}`)}</Text>
          <Text className="text-lg text-text-muted">›</Text>
        </Pressable>
      ))}
    </Card>
  );
}

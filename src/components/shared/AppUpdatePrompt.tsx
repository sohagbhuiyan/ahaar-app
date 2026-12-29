import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import * as Application from 'expo-application';
import { useSegments } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Text, View } from 'react-native';

import { Button, Dialog } from '@/components/ui';
import { getAppUpdate } from '@/lib/api/endpoints/appUpdate';
import { isOlderVersion, laterKey, openPlayStore } from '@/lib/appUpdate';

const LATER_KEY = 'ahaar.update.later';
/** How often a stopped app asks whether it may go on. */
const BLOCKED_RECHECK_MS = 30_000;

/**
 * Asks for an update when the admin says a newer version is on Google Play.
 * "Later" hides it until the next day; a required update has no "Later".
 *
 * Checked at start, whenever the app comes back to the foreground, and every
 * 30 seconds while an update is required, so an admin's mistake is undone
 * without the customer doing anything. Shown
 * on the main tabs only, so it never lands on top of a payment or the welcome
 * tour. A check that fails takes the popup away, also one that was already
 * there: a bad connection or a broken server must not lock anyone out. Android only — there is no App Store version.
 *
 * `ready` = the splash is gone (a Modal would draw over it).
 */
export function AppUpdatePrompt({ ready }: { ready: boolean }) {
  const { t } = useTranslation();
  const onTabs = useSegments()[0] === '(tabs)';
  // Null in Expo Go, where there is no build of ours to update.
  const installed = Application.nativeApplicationVersion;

  const { data, dataUpdatedAt, isError } = useQuery({
    queryKey: ['app-update'],
    queryFn: getAppUpdate,
    enabled: Platform.OS === 'android' && !!installed,
    refetchOnWindowFocus: 'always',
    // Only for a phone that is stopped; everyone else asks on opening the app.
    // Goes on after a failure, so the update is asked for again once the
    // server answers.
    refetchInterval: ({ state }) =>
      onTabs && installed && state.data?.required && state.data.latest_version && isOlderVersion(installed, state.data.latest_version)
        ? BLOCKED_RECHECK_MS
        : false,
    // Fail at once: also offline (where a check would otherwise wait, and the
    // popup with it), and without retries. The next check comes soon enough.
    networkMode: 'always',
    retry: false,
    // Yesterday's "required" must not greet a phone that is offline today.
    meta: { persist: false },
  });

  // Undefined until read back, so a dismissed popup never flashes.
  const [later, setLater] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(LATER_KEY).then(setLater, () => setLater(null));
  }, []);

  const latest = data?.latest_version;
  if (isError || !ready || !onTabs || !installed || !latest || later === undefined) return null;
  if (!isOlderVersion(installed, latest)) return null;

  const required = data.required;
  const key = laterKey(latest, dataUpdatedAt);
  if (!required && later === key) return null;

  const dismiss = () => {
    if (required) return;
    setLater(key);
    void AsyncStorage.setItem(LATER_KEY, key).catch(() => undefined);
  };

  return (
    <Dialog
      open
      onClose={dismiss}
      dismissOnBackdropPress={false}
      title={t(required ? 'ui.appUpdate.requiredTitle' : 'ui.appUpdate.title')}
      description={t(required ? 'ui.appUpdate.requiredBody' : 'ui.appUpdate.body')}
      footer={
        <View className="gap-3">
          <Button
            label={t('ui.appUpdate.update')}
            size="lg"
            onPress={() => void openPlayStore().then((opened) => setFailed(!opened))}
          />
          {required ? null : (
            <Button label={t('ui.appUpdate.later')} variant="outline" size="lg" onPress={dismiss} />
          )}
        </View>
      }
    >
      <Text className="text-sm text-text-secondary">
        {t('ui.appUpdate.versions', { installed, latest })}
      </Text>
      {failed ? (
        <Text accessibilityRole="alert" className="mt-2 text-sm font-semibold text-text-primary">
          {t('ui.appUpdate.openFailed')}
        </Text>
      ) : null}
    </Dialog>
  );
}

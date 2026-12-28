const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

/**
 * Keeps the notification sounds in release builds.
 *
 * expo-notifications looks its sounds up by name at runtime, so Android's
 * resource shrinker can't see that they are used and may strip them. The sound
 * list is read from the expo-notifications entry in app.json, so a new sound
 * added there is protected too.
 *
 * Not named `keep.xml`: Expo generates `raw/keep.xml` for the JS bundle's images.
 */
const KEEP_FILE = 'keep_store_ahaar.xml';

module.exports = function withKeepNotificationSounds(config) {
  const entry = (config.plugins ?? []).find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-notifications',
  );
  const sounds = entry?.[1]?.sounds ?? [];
  if (sounds.length === 0) return config;

  const keep = sounds.map((file) => `@raw/${path.parse(file).name}`).join(',');

  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const rawDir = path.join(modConfig.modRequest.platformProjectRoot, 'app/src/main/res/raw');
      await fs.promises.mkdir(rawDir, { recursive: true });
      await fs.promises.writeFile(
        path.join(rawDir, KEEP_FILE),
        `<?xml version="1.0" encoding="utf-8"?>\n<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="${keep}" />\n`,
      );
      return modConfig;
    },
  ]);
};

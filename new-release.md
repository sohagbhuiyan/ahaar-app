# Ahaar customer app: Play Store update (1.0.0 → 1.0.1)

Release guide for the second Play Store upload of `store.ahaar`. Written 2026-12-01 from the repo at commit `b339335` and the live EAS project state. First-launch material (listing copy, screenshots, policies) stays in `PLAY_STORE.md`; this file covers only what an update needs.

## 1. Version numbers

| | Live on Play | This release |
| --- | --- | --- |
| `version` (versionName) | `1.0.0` | **`1.0.1`** |
| `android.versionCode` | `4` | **`5`** |

**`version` = `1.0.1`. It is already set in `app.json`; change nothing.**
It was bumped on 2026-11-22 (commit `a1a1e1e`) when the native push modules were added. `runtimeVersion` uses the `appVersion` policy, so the version string is also the OTA runtime: a new binary with new native code (Firebase messaging, notifications, localization) must not share a runtime with the installed 1.0.0 build, and 1.0.1 guarantees that. Every preview build QA has tested since then is 1.0.1, so shipping that string means shipping what was tested.

If you would rather call it `1.1.0` because of the amount of new features, that is a valid marketing choice and Play accepts any string. It costs one edit to `app.json` and nothing else. The recommendation is to keep `1.0.1`.

**`versionCode` = `5`. Do not write it anywhere; EAS assigns it.**
`eas.json` has `appVersionSource: "remote"` and the production profile has `autoIncrement: true`, so `android.versionCode` in `app.json` is ignored. The EAS counter currently reads **4** (checked with `eas build:version:get -p android`), so the next production build becomes 5. Play only requires the code to be higher than every code already uploaded, and 5 > 4.

Two things to know:

- A failed production build still consumes a number (builds 3 and 4 on 2026-10-04 show this: 3 errored, 4 shipped). If this build errors and you retry, the upload will be 6. That is fine.
- Preview and development builds do not increment, so the counter has stayed at 4 since the release.

## 2. Pre-build checklist

### 2.1 Version bump

- [x] `app.json` → `expo.version` is `1.0.1`
- [ ] Confirm the counter before building: `eas build:version:get -p android` prints `4`
- [ ] Optional tidy-up: `package.json` still says `"version": "1.0.0"`. Nothing reads it; align it if you want.

### 2.2 EAS environment variables

State of the EAS project today (names only, values not shown here):

| Variable | Where it must be | Status |
| --- | --- | --- |
| `GOOGLE_MAPS_ANDROID_API_KEY` | EAS environment `production` | ✅ set (also in `preview`, `development`) |
| `GOOGLE_MAPS_IOS_API_KEY` | EAS environment `production` | ✅ set (unused on Android) |
| `EXPO_PUBLIC_API_URL` | `eas.json` production `env` | ✅ `https://api.ahaar.store/api/v1` |
| `EXPO_PUBLIC_WEBSITE_URL` | `eas.json` production `env` | ✅ `https://www.ahaar.store` |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` / `_ANDROID_` / `_IOS_` | `eas.json` production `env` | ✅ set |
| `EXPO_PUBLIC_SENTRY_DSN` | EAS environment `production` | ❌ **not set anywhere** |

- [ ] **Set the Sentry DSN, or accept shipping with no crash reporting.** `src/lib/monitoring/sentry.ts` skips itself on a blank DSN, so the build works either way, but you will not see production crashes.

  ```bash
  eas env:create --environment production --name EXPO_PUBLIC_SENTRY_DSN --value "https://...ingest.sentry.io/..." --visibility plaintext
  ```

- [ ] Check the maps key is really the Android one: `eas env:list --environment production`. It must be the key restricted to Android apps, not the backend `GOOGLE_MAPS_API_KEY` (that one is IP-restricted and draws a grey map).

If the key ever has to be replaced:

```bash
eas env:update --environment production --variable-name GOOGLE_MAPS_ANDROID_API_KEY --value "AIza..."
```

It is compiled into `AndroidManifest.xml`, so a changed key needs a new build.

### 2.3 Profile fixes in `eas.json` (recommended, small)

The build profiles do not name an EAS environment. Today the `production` profile resolves to the `production` environment on its own (the CLI printed "loaded from the production environment" for it), so the store build is correct as it stands. Pin it anyway so it cannot drift:

```jsonc
"production": {
  "environment": "production",   // add
  "autoIncrement": true,
  ...
},
"production-apk": {
  "extends": "production",
  "environment": "production",   // add: this profile is `distribution: internal`
  "autoIncrement": false,        // add: a QA APK should not burn a versionCode
  ...
}
```

Why `production-apk` matters: it inherits `autoIncrement: true`, so building a sideload APK before the store build would take versionCode 5 and push the AAB to 6. Harmless, but confusing. Either add the two lines above or build the AAB first.

Nothing else in `eas.json` needs to change: `buildType: "app-bundle"`, `distribution: "store"` and `channel: "production"` are correct.

### 2.4 Google Cloud: Maps key and SHA-1 fingerprints

The Android Maps key only works for an app whose package **and** signing certificate are on its allow-list. The app on a customer's phone is signed by Google (Play App Signing), not by EAS, so both fingerprints are needed.

1. **EAS upload key SHA-1**: `eas credentials -p android` → select the `production` profile → the keystore's SHA-1 fingerprint is printed. (Preview APKs are signed with this same keystore, which is why maps work in QA builds.)
2. **Play App Signing key SHA-1**: Play Console → Ahaar → Test and release → Setup → **App signing** → "App signing key certificate" → SHA-1.
3. Google Cloud Console → APIs & Services → Credentials → the Android Maps key:
   - [ ] Application restriction: **Android apps**
   - [ ] Entry: `store.ahaar` + **EAS upload SHA-1**
   - [ ] Entry: `store.ahaar` + **Play App Signing SHA-1**
   - [ ] API restriction: **Maps SDK for Android** only
   - [ ] Maps SDK for Android is enabled on the project and billing is active

If the Play App Signing SHA-1 is missing, the map is fine in every build you test and grey for every real customer. The app only falls back to OpenStreetMap when the key is absent, not when Google rejects it.

Same two fingerprints, second place:

- [ ] **Google Sign-In**: the Android OAuth client (`...gun63taovlt9kfjluutrqdep425uahlj`) in the same Cloud project lists `store.ahaar` with the Play App Signing SHA-1 as well as the upload SHA-1. Missing → `DEVELOPER_ERROR` on the Google button, on Play installs only. This already applied to 1.0.0; re-check it.

Push notifications (FCM) do not depend on SHA-1. `google-services.json` already carries the `store.ahaar` client.

### 2.5 Code and backend

- [ ] Working tree clean and pushed; build from `main` at the commit you tested
- [ ] `pnpm verify` passes (typecheck, lint, tests, expo-doctor)
- [ ] Backend deployed with everything this build calls: FCM push, `/cart/checkout`, chat, COD dues, ASAP ordering, email OTP, order numbers
- [ ] Old-app compatibility: 1.0.0 stays installed on some phones for weeks. The backend already ignores the old date/slot fields; confirm a 1.0.0 install can still browse and order against the live API.

## 3. Build

```bash
cd ahaar-app
eas build --platform android --profile production
```

(`pnpm build:production` runs the same command.)

Check the first lines of the build log:

- [ ] "Environment variables ... loaded from the **production** environment on EAS: GOOGLE_MAPS_ANDROID_API_KEY ..."
- [ ] Version `1.0.1`, versionCode `5`
- [ ] Artifact is an `.aab`

Download the `.aab` from the build page, or let EAS upload it (section 4, option B).

### Smoke test before promoting

Upload to **Internal testing** first and install from Play, because only a Play-delivered install is signed with the Play key:

- [ ] **Map draws** in the address picker and on order tracking (not grey, not the OpenStreetMap fallback)
- [ ] **Google Sign-In** works
- [ ] Push permission prompt appears; an order status change produces a notification with sound
- [ ] Update over an installed 1.0.0: session, saved addresses and basket survive
- [ ] Place an order (card and cash), follow it on live tracking, open the rider chat
- [ ] Switch language to Arabic: layout mirrors correctly
- [ ] Register a new account: email code arrives and verifies

## 4. Play Console upload

**Option A, manual**

1. Play Console → Ahaar → Test and release → **Internal testing** → Create new release.
2. Upload the `.aab`. Console should show `5 (1.0.1)`.
3. Release name: leave the default `5 (1.0.1)`.
4. Paste the release notes from section 6 (`en-US` and `ar`).
5. Save → Review release → Start rollout to internal testing.
6. Run the smoke test above.
7. Test and release → **Production** → Create new release → **Add from library** → pick `5 (1.0.1)` (or use "Promote release" from Internal testing).
8. Release notes again, then set a **staged rollout of 20%**.
9. Send for review. Raise to 100% after 24–48 h of clean Android vitals.

**Option B, EAS submit**

```bash
eas submit --platform android --profile production --latest
```

`eas.json` sends it to the `internal` track as a `draft`, so you still press "Start rollout" in the Console. This needs a Google service-account key registered with EAS; if it asks for one and you have not set it up, use option A.

## 5. Play Console declarations to update

1.0.1 does things 1.0.0 did not. Console may show warnings on the release review page until these match.

### 5.1 Permissions

| | 1.0.0 | 1.0.1 |
| --- | --- | --- |
| `INTERNET`, `ACCESS_NETWORK_STATE` | ✅ | ✅ |
| `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` | ✅ | ✅ (still foreground only) |
| `POST_NOTIFICATIONS` | – | **new** |
| `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `com.google.android.c2dm.permission.RECEIVE` | – | **new**, added by expo-notifications / Firebase |
| Background location, camera, microphone, storage, media | blocked | blocked |

- [ ] None of the new permissions needs a declaration form. `POST_NOTIFICATIONS` is a normal runtime prompt.
- [ ] The **Location permissions** declaration does not change: still no background access.
- [ ] After upload, open the bundle in **App bundle explorer → Permissions** and confirm nothing unexpected appears (in particular no `CAMERA`, `RECORD_AUDIO`, `READ_MEDIA_*` or `ACCESS_BACKGROUND_LOCATION`).

### 5.2 Data safety form (App content → Data safety)

Changes against what `PLAY_STORE.md` listed for 1.0.0:

| Data type | Change | Answer now |
| --- | --- | --- |
| **Device or other IDs** | **new** | Collected: Yes. The Firebase push token is sent to the Ahaar API (`/device-tokens`). Purpose: App functionality. Not shared. Required. |
| **Messages → Other in-app messages** | **new** | Collected: Yes. Customer–rider chat on active deliveries. Purpose: App functionality. Not shared. Optional. |
| Email address | wording | Also used for the sign-up verification code. Same answer. |
| Phone number | wording | Now stored in international format; shown to the assigned rider. Same answer. |
| Precise location | unchanged | Still only the customer's own pin for the delivery address. The rider's position on the tracking map is the rider's data, not the customer's. |
| Crash logs / Diagnostics | depends | Declare them only if `EXPO_PUBLIC_SENTRY_DSN` is set for this build (section 2.2). Without the DSN the app sends none. |

- [ ] Data deletion: the form asks for a URL. Use `https://www.ahaar.store/en/delete-account` (live, returns 200). In-app deletion also exists in Profile (added after 1.0.0).
- [ ] Privacy policy URL: `https://www.ahaar.store/en/privacy` (live). Confirm its text mentions push notifications and chat messages.

### 5.3 Content rating

- [ ] Re-open the questionnaire only if you answered "No" to *users can interact or exchange content*. It was already "Yes" for kitchen-video comments, and chat falls under the same answer. Expected rating is unchanged.

### 5.4 Other

- [ ] App access: reviewer account still works **and its email is verified**. New accounts now need the 6-digit email code, so create and verify the reviewer account yourself; a reviewer cannot receive the code.
- [ ] Reviewer account has name, phone and a saved address, otherwise checkout stops with the profile-completion prompt.
- [ ] Store listing: `PLAY_STORE.md` copy says "Pick a delivery slot" and "pick a day and a time slot" for one-off orders. Menu orders are now ASAP with no day or slot. Fix those lines in the listing (plan deliveries still use slots).
- [ ] Screenshots: 1.0.0 screenshots show the old pink brand. Replace them with the orange UI and upload the new icon (`assets/store/play-store-icon.png`; Play wants **512 × 512** PNG, so export at that size).
- [ ] Add Arabic (`ar`) as a listing language now that the app ships Arabic.

## 6. "What's new" release notes

Play limit: 500 characters per language. Both blocks are under it.

`en-US`

```
What's new in 1.0.1

• Live order tracking: follow your rider on the map, step by step
• Order notifications with sound, and a notification inbox in the app
• Chat with your rider during delivery
• One basket for dishes and meal boxes, paid as a single order
• Order now, delivered as soon as possible. No day or time slot to pick
• Arabic and Bangla languages
• Email verification code at sign-up
• Easier phone entry with a country picker
• A fresh orange look and a new app icon
```

`ar`

```
الجديد في الإصدار 1.0.1

• تتبّع مباشر للطلب: تابع المندوب على الخريطة خطوة بخطوة
• إشعارات صوتية بحالة الطلب، وصندوق للإشعارات داخل التطبيق
• محادثة مع المندوب أثناء التوصيل
• سلة واحدة للأطباق وصناديق الوجبات، تُدفع كطلب واحد
• اطلب الآن ويصلك في أسرع وقت، دون اختيار يوم أو موعد
• دعم اللغتين العربية والبنغالية
• رمز تحقق عبر البريد الإلكتروني عند التسجيل لحماية حسابك
• إدخال أسهل لرقم الجوال مع اختيار الدولة
• مظهر برتقالي جديد وأيقونة جديدة للتطبيق
```

Have a native Arabic speaker read the `ar` block once before publishing.

### What actually changed since 1.0.0 (source for the notes)

Build 4 was cut from commit `4bdf3d9` (2026-10-04). Since then: 287 files changed.

| Area | Change | Commits |
| --- | --- | --- |
| Push | Firebase push, sound channels, bell and inbox | `7c79af3`, `eaa11cc` |
| Tracking | Live rider position, gliding marker, every status, road route, keyless map fallback | `7c79af3`, `0f1c932`, `b4916b1`, `86cb0ce` |
| Chat | Customer–rider chat on active instant deliveries | `0fcdc17` |
| Basket | Server-synced cart, one order at checkout, new plan card | `c39ef25` |
| Ordering | ASAP delivery, no day or meal-time pickers | `5fd9fa6` |
| Cash | Cash-on-delivery handoff and dues notice, banner slider, named unavailable items | `9ee5aaa`, `b339335` |
| Account | Email OTP verification, profile completion prompt, delete account, legal links | `9e95166`, `7652031`, `c38e040` |
| Phone and money | E.164 phones with country picker, SAR everywhere | `a0f6dda` |
| Language | English, Bangla, Arabic with RTL | `75ff3cc` |
| Brand | Orange rebrand, new logo, icons, splash, home hero | `9465c13`, `552e2a6` |
| Order numbers | `YYMMDD-NNN` instead of `#id` | `e04dcd0` |

## 7. After release

- [ ] Do not run `eas update --branch production` expecting it to reach 1.0.0 installs. OTA updates published now target runtime 1.0.1 only.
- [ ] Watch Android vitals for 48 h (crash rate under 1.09%, ANR under 0.47%) before going to 100%.
- [ ] Tag the release commit: `git tag v1.0.1-5`.

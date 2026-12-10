# Ahaar customer app: Play Store update (1.0.1 → 1.0.2)

Release guide for the third Play Store upload of `store.ahaar`. Written 2026-12-10 from the repo at commit `7e643ce` and the live EAS project state. First-launch material (listing copy, screenshots, policies) stays in `PLAY_STORE.md`; the 1.0.1 guide is in git history (`git show 4edfe1c:new-release.md`).

## 1. Version numbers

| | Previous release | This release |
| --- | --- | --- |
| `version` (versionName) | `1.0.1` | **`1.0.2`** |
| `android.versionCode` | `5` | **`6`** |

**`version` = `1.0.2`. Already set in `app.json` (and `package.json` aligned to match).**
The previous production build (versionCode 5, `1.0.1`) was cut on 2026-12-04 from commit `4ea1b68`. Everything since is JavaScript: card payments, saved cards, the payment-method picker and the service-area check. No native module or config plugin was added (`package.json`, `app.json`, `app.config.ts` unchanged between `4ea1b68` and `7e643ce`), so this is a patch release.

`runtimeVersion` uses the `appVersion` policy, so the new binary gets runtime `1.0.2`. Effect: OTA updates published after this release reach 1.0.2 installs only; 1.0.1 phones keep what they have until they update from Play. That is what we want, because the payment flow depends on new backend endpoints and should arrive with a reviewed store build.

If you would rather call it `1.1.0` because of the payment features, Play accepts that too. It is one edit to `app.json`. The recommendation is `1.0.2`.

**`versionCode` = `6`. Do not write it anywhere; EAS assigns it.**
`eas.json` has `appVersionSource: "remote"` and `autoIncrement: true` on `production`. The EAS counter reads **5** today (`eas build:version:get -p android`), so the next production build becomes 6.

- A failed production build still burns a number. If it errors and you retry, the upload will be 7. That is fine.
- `production-apk` still inherits `autoIncrement: true` (see the 1.0.1 guide, section 2.3). Build the AAB first, or that APK takes 6.

## 2. Pre-build checklist

### 2.1 Blockers

- [ ] **Dhaka service area.** Commit `7e643ce` added `SERVICE_CITIES` in `src/lib/location/countries.ts` with **Dhaka `enabled: true`**, marked "for development and testing". In this build, a customer with a pin in Dhaka can pass the app's area check. Decide before building: set Dhaka to `enabled: false` (and match `config/service_area.php` on the backend), or keep it on deliberately.
- [ ] **Moyasar live keys on the backend.** The app only opens the hosted page the API returns. Confirm the production API uses the **live** publishable and secret keys and the live webhook URL, not sandbox.
- [ ] **Return link on production.** The card page must redirect to `ahaarapp://payment-result`. Check that the production backend's success/back URLs point there and not at a tunnel URL from testing.
- [ ] Backend deployed with everything this build calls: `POST /payments/{id}/pay-link`, saved-card endpoints (list, set default, remove, pay), placement that returns the checkout URL for card, renewal with an explicit gateway.

### 2.2 Version

- [x] `app.json` → `expo.version` is `1.0.2`
- [ ] `eas build:version:get -p android` prints `5`

### 2.3 Code

- [ ] Working tree clean and pushed; build from `main` at the commit you tested
- [ ] `pnpm verify` passes (typecheck, lint, tests, expo-doctor)
- [ ] `docs/ANDROID_CARD_TEST_CHECKLIST.md` run end to end in sandbox, all rows passing
- [ ] Old-app compatibility: a 1.0.1 install can still browse and order against the live API (it sends no explicit payment gateway on some paths)

### 2.4 Unchanged since 1.0.1

EAS env vars, Maps key SHA-1s, Google Sign-In client and `google-services.json` need no changes. If `EXPO_PUBLIC_SENTRY_DSN` is still unset in the `production` environment, this release again ships without crash reporting, and that matters more now that payments are involved. Set it if you can:

```bash
eas env:create --environment production --name EXPO_PUBLIC_SENTRY_DSN --value "https://...ingest.sentry.io/..." --visibility plaintext
```

## 3. Build

```bash
cd ahaar-app
eas build --platform android --profile production
```

Check the build log: production environment loaded, version `1.0.2`, versionCode `6`, artifact `.aab`.

### Smoke test (Internal testing, installed from Play)

- [ ] **New card**: order a menu item → Card → Use a new card → pay with a **real low-value card** → back in the app, order shows paid. Refund it afterwards from Moyasar.
- [ ] **Save card**: repeat with "Save this card" on → card appears in the picker with brand, last four and expiry
- [ ] **Saved card**: pay with the saved card (CVC if asked, 3-D Secure in the in-app browser)
- [ ] **Close the sheet after paying** without returning: the app still shows the order as paid (server check after close)
- [ ] **Declined card**: the result screen offers Pay now and Pay another way; Pay another way moves the lines back to the basket
- [ ] **Cash** and **bKash/Nagad** orders still go through; checkout refuses to submit with no method chosen
- [ ] **Plan renewal** by card and by cash
- [ ] Address pin outside the service area shows the new "We deliver only in …" message
- [ ] Update over an installed 1.0.1: session, saved addresses and basket survive

## 4. Play Console upload

Same steps as 1.0.1:

1. Internal testing → Create new release → upload the `.aab` (Console shows `6 (1.0.2)`) → paste the notes from section 6 → roll out.
2. Run the smoke test.
3. Production → Create new release → Add from library → `6 (1.0.2)` → notes → **staged rollout 20%**.
4. Raise to 100% after 24–48 h of clean vitals and no payment complaints.

Or `eas submit --platform android --profile production --latest` (lands as a draft on the internal track).

## 5. Play Console declarations

### 5.1 Permissions

No change from 1.0.1. `expo-image-picker` (support photos) uses the system photo picker; `READ_MEDIA_*`, `READ_EXTERNAL_STORAGE` and `CAMERA` stay in `blockedPermissions`. After upload, confirm in **App bundle explorer → Permissions** that none of them appears.

### 5.2 Data safety (App content → Data safety)

| Data type | Change | Answer |
| --- | --- | --- |
| **Financial info → User payment info** | **new** | Collected: Yes. Saved cards are shown by brand, last four and expiry; a CVC typed for a saved card is passed to the payment provider and not stored. Full card numbers are entered on Moyasar's hosted page, not in the app. Purpose: App functionality. Not shared (Moyasar is a service provider). Optional (cash and bKash/Nagad remain). |
| **Financial info → Purchase history** | check | Orders and payment status were already shown; make sure it is declared. |
| **Photos** | check | Support requests can attach photos from the library (added in build 5). If the 1.0.1 form did not list it: Collected: Yes, App functionality, Optional, not shared. |

- [ ] Privacy policy (`https://www.ahaar.store/en/privacy`) mentions card payments through Moyasar and saved cards.

### 5.3 Other

- [ ] **Financial features declaration** (App content → Financial features): answer that the app takes payments for its own goods through a third-party processor; it is not a payment, lending or wallet app.
- [ ] Reviewer account: verified email, name, phone and a saved address inside the service area, so review can reach checkout. Reviewers can test with cash; say so in the App access notes.
- [ ] Store listing: if it lists payment options, add card payment.

## 6. "What's new" release notes

Play limit: 500 characters per language. Both blocks are under it. The support and renewal lines are included because they were in build 5 but missing from the 1.0.1 notes.

`en-US`

```
What's new in 1.0.2

• Pay by card on a secure Moyasar payment page
• Save your card for faster checkout, set a default or remove it any time
• Choose how to pay before you order: card, cash or bKash/Nagad
• Clear payment status, and switch to another method if a card is declined
• Renew or restart your meal plan in the app
• Contact support from the app and attach photos
• More accurate delivery-area check for your address
```

`ar`

```
الجديد في الإصدار 1.0.2

• ادفع بالبطاقة عبر صفحة دفع آمنة من Moyasar
• احفظ بطاقتك لدفع أسرع، واختر البطاقة الافتراضية أو احذفها متى شئت
• اختر طريقة الدفع قبل الطلب: بطاقة أو نقدًا أو bKash/Nagad
• حالة دفع واضحة، وإمكانية التبديل إلى طريقة أخرى إذا رُفضت البطاقة
• جدّد اشتراكك في الوجبات أو أعد تشغيله من التطبيق
• تواصل مع الدعم من التطبيق وأرفق الصور
• تحقق أدق من منطقة التوصيل لعنوانك
```

Have a native Arabic speaker read the `ar` block once before publishing.

### What changed since build 5 (source for the notes)

Build 5 was cut from `4ea1b68` (2026-12-04). Since then: 62 files changed, all JS/TS, translations and tests.

| Area | Change | Commits |
| --- | --- | --- |
| Payment flow | Result screen for every outcome, declined-card retry, Pay another way (cancels the unpaid card order and returns lines to the basket), method picker, order and plan payment screens | `835f417` |
| Card page | Hosted card page opened through a 15-minute pay-link ticket | `965a565` |
| Card first | Card purchases go to Moyasar before any order exists, for menu, meal boxes, plans, extras, guests and renewals | `c821adc` |
| Saved cards | Picker with brand, last four, expiry, default, remove, CVC, save box | `dc47509` |
| Explicit method | Order, plan purchase and renewal refuse to submit without a chosen method | `47cd7de` |
| Sheet closed | Server check when the card sheet closes without a return; service area by city pin (Jeddah, Dhaka) | `7e643ce` |

Already in build 5 (`4ea1b68`) and now also mentioned in the notes: support screens with photos (`4edfe1c`), bKash/Nagad for extras and guests (`b9f670e`, `82fd440`), plan renewal (`4ea1b68`).

## 7. After release

- [ ] Watch Android vitals for 48 h (crash rate under 1.09%, ANR under 0.47%) and the Moyasar dashboard for failed or unreconciled payments.
- [ ] OTA updates now target runtime `1.0.2`; 1.0.1 installs no longer receive them.
- [ ] Tag the release commit: `git tag v1.0.2-6` (and, if not done, `git tag v1.0.1-5 4ea1b68`).

# Ahaar customer app: Play Store update (1.1.0 → 1.2.0)

Release guide for the next Play Store upload of `store.ahaar`. Rewritten 2026-12-30, checked against the EAS build list and the live API. First-launch material (listing copy, screenshots, policies) stays in `PLAY_STORE.md`. The 1.1.0 guide is in git history: `git show f7c0861:new-release.md`.

## 1. Version numbers

| | Previous build | This release |
| --- | --- | --- |
| `version` (versionName) | `1.1.0` | **`1.2.0`**, set in `app.json` and `package.json` |
| `android.versionCode` | `8` | **`9`**, assigned by EAS |
| Commit | `50872e7` (2026-12-29) | the "Release 1.2.0" commit or later |

- **Do not write the versionCode anywhere.** EAS adds one to its counter, which reads 8 today. A failed build can use a number up, so 10 is fine too.
- **Why not 1.1.0 again:** the update popup compares version names. Phones on 1.1.0 only see it when the new version has a higher name.
- **Updates over the air (OTA) go to one version only.** After this release, an update published from this code reaches 1.2.0 phones only. An urgent fix for 1.1.0 phones must be published from a checkout that still says `1.1.0`.

## 2. What changed since the 1.1.0 build

Phones on 1.1.0 already received all of this as OTA updates (2026-12-29 and 2026-12-30). This build puts it inside the app itself, so a new install has it from the first start.

| Area | Change |
| --- | --- |
| Menu by weekday | Each day has its own meal boxes. Customers choose one box per meal from that day's menu, and the week repeats |
| Change meal | Choose another box for one meal, until the cutoff time. Only that day changes |
| Swap | Only days on which the kitchen cooks both boxes are offered |
| Two addresses when renewing | Lunch and dinner can go to different addresses in a renewal too, as when buying a plan |
| Delete addresses | Also at checkout, order, renewal and the address window of a meal, with a warning when a plan still delivers there |
| Update popup | Tells customers about a new version on Google Play. Switched on in the admin |
| Backup maps | OpenStreetMap, because the old map provider now asks for a paid key |

No permission or native package changed since build 8. Compared with 1.0.2, builds 8 and later are also made smaller (R8 and resource shrinking), so test push sounds, maps, Google sign-in and card payment in the store build.

## 3. Before you build

### 3.1 On live

- [x] Backend and website with these changes are live (2026-12-30)
- [ ] **Weekly menu filled.** Boxes for each weekday and meal are uploaded in the admin. Without them "build your own" has nothing to offer. The public list of meal boxes on sale was empty on 2026-12-30
- [ ] **Ingredients confirmed** for each dish. Until then its boxes are hidden from customers who avoid any food
- [ ] **Plans on live:** open each one and check that its menu is filled and it can be bought
- [ ] **Moyasar live keys** and the return link `ahaarapp://payment-result` work
- [ ] **Cash plans:** drivers have the matching rider app before cash plans are accepted
- [ ] Optional: `EXPO_PUBLIC_SENTRY_DSN` in the EAS production environment, for crash reports

### 3.2 Code

- [x] Version is `1.2.0` in `app.json` and `package.json`
- [x] Type check clean, 713 tests pass (2026-12-30). Lint still reports one older error in the address form; it does not affect the build
- [ ] Working tree clean and pushed; build from the release commit

The production build always uses `https://api.ahaar.store/api/v1` from `eas.json`. `.env.local` is for local work only.

## 4. Build

```bash
cd ahaar-app
eas build:version:get -p android      # expect 8
eas build --platform android --profile production
```

Check the result: version `1.2.0`, versionCode `9`, artifact `.aab`. Build the `.aab` before any `production-apk`, or the APK takes the number.

### Smoke test (Internal testing, installed from Play)

- [ ] Update over an installed older version: still signed in, addresses and basket kept
- [ ] Build an own plan: each day shows its own boxes; close the app halfway, reopen and continue
- [ ] Avoid one food: no box containing it is offered
- [ ] Buy a plan by card with lunch and dinner to different addresses; the card fee is shown first and charged once
- [ ] Renew a plan and give each meal its own address
- [ ] Change one meal to another box, and swap a meal with another day
- [ ] Add an address, delete it at checkout: the default address is selected
- [ ] Delete an address a plan uses: the warning shows. Tap Cancel
- [ ] Order from the menu by card, saved card and cash
- [ ] Sign in with Google; track an order on the map
- [ ] A push notification arrives **with its sound**
- [ ] Main screens in Arabic (right to left) and Bangla

## 5. Play Console

1. Internal testing → Create new release → upload the `.aab` (`9 (1.2.0)`) → paste the notes from section 6 → roll out.
2. Run the smoke test.
3. Production → Create new release → Add from library → **staged rollout 20%**.
4. Raise to 100% after 24–48 hours without crashes or payment complaints.
5. **Only at 100%, and when Google Play shows 1.2.0:** Admin → Website & app → App update → type `1.2.0`. Leave "Update required" off. Phones on 1.1.0 then get the Update / Later popup. Phones on 1.0.2 do not have the popup.

### Declarations

- [ ] **Data safety, health info:** the app sends the foods a customer avoids, including allergies. Check whether to declare it (Collected, App functionality, Optional, not shared)
- [ ] **Data safety, payment info:** saved cards are declared: brand, last four digits and expiry are shown; full numbers are entered on Moyasar's page
- [ ] Permissions: no change
- [ ] Reviewer account: verified email, name, phone and an address inside the service area

## 6. "What's new" release notes

Play limit: 500 characters per language. Have a native speaker read the `ar` block.

### A. Google Play already has 1.1.0

`en-US`

```
What's new in 1.2.0

• A new menu for every day: choose your meal boxes day by day
• Change a meal to another box before the cutoff time
• Renew your plan with lunch and dinner at different addresses
• Delete addresses you no longer need, right at checkout
• Maps work more reliably
• We tell you when a new version is ready
```

`ar`

```
الجديد في الإصدار 1.2.0

• قائمة جديدة لكل يوم: اختر صناديق وجباتك يومًا بيوم
• غيّر الوجبة إلى صندوق آخر قبل انتهاء وقت التعديل
• جدّد اشتراكك مع توصيل الغداء والعشاء إلى عنوانين مختلفين
• احذف العناوين التي لم تعد تحتاجها مباشرة عند الدفع
• خرائط أكثر موثوقية
• نخبرك عند توفر إصدار جديد
```

### B. Google Play still has 1.0.2 or older

`en-US`

```
What's new in 1.2.0

• Build your own meal plan: choose your days, meals and boxes
• A new menu for every day
• Tell us which foods you avoid and we leave them out
• Send lunch and dinner to different addresses
• Change or swap a meal
• Pay for a plan in cash
• Add extra dishes to your plan meals
• Search the menu and plans
• Delete old addresses at checkout
• Pictures load faster

Card payments include a processing fee, shown before you pay.
```

`ar`

```
الجديد في الإصدار 1.2.0

• كوّن اشتراكك بنفسك: اختر الأيام والوجبات والصناديق
• قائمة جديدة لكل يوم
• أخبرنا بالأطعمة التي تتجنبها ولن نضيفها
• أرسل الغداء والعشاء إلى عنوانين مختلفين
• غيّر وجبة أو بدّلها مع يوم آخر
• ادفع قيمة الاشتراك نقدًا
• أضف أطباقًا إضافية إلى وجبات اشتراكك
• ابحث في القائمة والاشتراكات
• احذف العناوين القديمة عند الدفع
• الصور تظهر أسرع

تشمل مدفوعات البطاقة رسوم معالجة تظهر قبل الدفع.
```

## 7. After release

- [ ] Watch Android vitals for 48 hours, and the Moyasar dashboard for failed payments
- [ ] Set the version in the admin (section 5, step 5)
- [ ] Tag the commit you built: `git tag v1.2.0-9`

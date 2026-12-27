# Ahaar customer app: Play Store update (1.0.2 → 1.1.0)

Release guide for the next Play Store upload of `store.ahaar`. Written 2026-12-24, updated 2026-12-27 for the performance update, checked against the EAS build list and the live site. First-launch material (listing copy, screenshots, policies) stays in `PLAY_STORE.md`; the 1.0.2 guide is in git history (`git show bd1dd91:new-release.md`).

## 1. Version numbers

| | Previous build | This release |
| --- | --- | --- |
| `version` (versionName) | `1.0.2` | **`1.1.0`** |
| `android.versionCode` | `6` | **`7`** |
| Commit | `bd1dd91` (2026-12-10) | the "Release 1.1.0" commit or later |

**`version` = `1.1.0`**, set in `app.json` and `package.json`.

Why `1.1.0` and not `1.0.3`: customers get a new way to subscribe (Plan Builder), swaps work differently, and there is a card fee. Those are features, not fixes.

**`versionCode` = `7`. Do not write it anywhere; EAS assigns it.** The EAS counter reads 6 today. A failed production build can use up a number, so a retry may become 8. That is fine. Build the AAB before any `production-apk`, or the APK takes 7.

`runtimeVersion` follows `version`, so OTA updates published from this code reach 1.1.0 installs only. Phones on 1.0.2 keep working but get nothing new until they update from Play. An urgent OTA fix for them must be published from a checkout that still says `1.0.2`.

No native module, permission or config plugin changed since 1.0.2.

## 2. What changed since 1.0.2

All JS/TS, translations and tests. Some of it already reached 1.0.2 phones as an OTA update on 2026-12-26 (city and district addresses, service areas, coming-soon plans).

### New

| Area | Change |
| --- | --- |
| Plan Builder | Four questions (foods to avoid, meals, days, type), then matching ready-made plans or "build your own" |
| Own schedule | Customers choose their dates and a meal box for every meal. The choices repeat after 7 days. An unfinished plan is kept and can be continued |
| Food allergies | Foods to avoid are saved in the profile. Meal boxes that contain them, or whose ingredients are not confirmed, are left out of the builder |
| Address per meal | For example lunch to the office and dinner at home. Can also be changed later, from the next meal not yet being prepared |
| Search | In the menu, meal boxes and plans |
| Coming soon | Meal boxes that are not on sale yet are shown with a label |
| Plans paid in cash | Shows "Waiting for confirmation", then the amount to have ready for the driver |
| Extra food | Dishes from the full menu can be added to an upcoming plan meal |
| City and district | Picked from lists managed in the admin; the delivery charge can depend on the district |

### Changed

| Area | Before | Now |
| --- | --- | --- |
| Meal swap | One dish for another, in the same week | The whole meal with another day. Once per meal |
| Card payment | No extra cost | A card processing fee (1 SAR, set in the admin), shown before paying. Never on cash |
| Pictures | Cropped to a fixed frame | Shown in full |
| Address form | | Reworked; the map pin decides whether we deliver there |
| Menu order | | Categories follow the order set by the server |
| Speed | Pictures downloaded as uploaded, about 216 kB each | Small copies, 16–75 kB. The original is used when a copy is missing |
| Busy server | Every phone retried at the same moment | Retries are spread out |
| Packages | axios 1.19, zod 4.4 | axios 1.23, zod 4.6 (security fixes) |

### Removed

- Swapping a single dish.
- The old "Meals included" list on plans, replaced by the plan's own menu.

## 3. Before you build

### 3.1 Blockers

- [x] Privacy policy and delete-account pages open (checked 2026-12-27; the website is on Netlify now).
- [ ] **Release the backend first.** The small pictures come from the new backend. The app also works with the old one, but then every picture costs an extra failed request.
- [ ] **No meal boxes on live** (checked again 2026-12-27). The live API returns no meal boxes on sale, so "build your own" may have nothing to offer. Create active boxes for breakfast, lunch and dinner.
- [ ] **Food tags on live.** Staff must confirm the ingredients of each dish. Until then its boxes are hidden from customers who avoid any food.
- [ ] **Dhaka service area.** Cities are switched on and off in the admin (Service areas). Turn Dhaka off there, or keep it on purpose.
- [ ] **Moyasar live keys** and the return link `ahaarapp://payment-result` confirmed on the production backend.

### 3.2 Check

- [ ] **The three plans on live** (3, 7 and 30 days): open each one in the app and check that its menu is filled and it can be bought.
- [ ] **Cash plans:** release the matching rider app before accepting cash plans on live, so drivers can collect the money.
- [ ] Crash reports: set `EXPO_PUBLIC_SENTRY_DSN` in the EAS production environment. Without it crashes are only visible in Play Console.

### 3.3 Code

- [x] Version is `1.1.0` in `app.json` and `package.json`
- [x] Type check clean, 642 tests pass (2026-12-27). `pnpm lint` still reports one older error in the address form; it does not affect the build
- [ ] Working tree clean and pushed; build from the release commit

The production build always uses `https://api.ahaar.store/api/v1` from `eas.json`. The test address in `.env.local` is for local work only.

## 4. Build

```bash
cd ahaar-app
eas build:version:get -p android      # expect 6
eas build --platform android --profile production
```

Check the result: version `1.1.0`, versionCode `7`, artifact `.aab`.

### Smoke test (Internal testing, installed from Play)

- [ ] Answer the four questions with one food to avoid: no box containing it is offered
- [ ] Build an own plan: pick dates, choose boxes, close the app halfway, reopen and continue
- [ ] Buy a ready-made plan by card: 1 SAR fee shown before paying and charged once
- [ ] Buy a plan in cash: "Waiting for confirmation", then the amount to pay after staff accept it
- [ ] Give lunch and dinner different addresses
- [ ] Swap a meal with another day; a second swap of the same meal is refused
- [ ] Pause a day and resume it
- [ ] Order from the menu by card, saved card and cash
- [ ] Add a dish to an upcoming plan meal
- [ ] Scroll the menu on mobile data: pictures appear quickly and look sharp, also on a dish's own page
- [ ] Switch the internet off and on: the offline strip shows, then the screens catch up
- [ ] Search in the menu, meal boxes and plans
- [ ] Repeat the main screens in Arabic (right to left) and Bangla
- [ ] Update over an installed older version: session, addresses and basket survive

## 5. Play Console

1. Internal testing → Create new release → upload the `.aab` (`7 (1.1.0)`) → paste the notes from section 6 → roll out.
2. Run the smoke test.
3. Production → Create new release → Add from library → **staged rollout 20%**.
4. Raise to 100% after 24–48 hours without crashes or payment complaints.

**Customers on older versions can no longer swap meals** until they update, because the server only accepts whole-meal swaps now. Do not leave the rollout at 20% for long.

### Declarations

- [ ] **Data safety, new check:** the app sends the foods a customer avoids, including allergies, to the server. Check whether to declare it under **Health info** (Collected, App functionality, Optional, not shared).
- [ ] **Data safety, payment info:** saved cards were new in 1.0.2. Make sure they are declared: brand, last four digits and expiry are shown; full card numbers are entered on Moyasar's page.
- [ ] Permissions: no change.
- [ ] Store listing: mention building your own plan, and replace screenshots of the old plan and swap screens.
- [ ] Reviewer account: verified email, name, phone and an address inside the service area.

## 6. "What's new" release notes

Play limit: 500 characters per language.

`en-US`

```
What's new in 1.1.0

• Build your own meal plan: choose your meals, days and meal boxes
• Tell us which foods you avoid and we leave them out
• Send each meal to a different address
• Swap a whole meal with another day
• Pay for a plan in cash
• Add extra dishes to your plan meals
• Search the menu, meal boxes and plans
• Faster: pictures load with much less data

Card payments include a 1 SAR processing fee, shown before you pay.
```

`ar`

```
الجديد في الإصدار 1.1.0

• كوّن اشتراكك بنفسك: اختر الوجبات والأيام وصناديق الوجبات
• أخبرنا بالأطعمة التي تتجنبها ولن نضيفها
• أرسل كل وجبة إلى عنوان مختلف
• بدّل وجبة كاملة مع يوم آخر
• ادفع قيمة الاشتراك نقدًا
• أضف أطباقًا إضافية إلى وجبات اشتراكك
• ابحث في القائمة وصناديق الوجبات والاشتراكات
• أسرع: تُحمَّل الصور باستهلاك أقل للبيانات

تشمل مدفوعات البطاقة الآن رسوم معالجة قدرها 1 ريال، وتظهر قبل الدفع.
```

Have a native Arabic speaker read the `ar` block before publishing.

If 1.0.2 was never published on Play, add its main points too: pay by card, saved cards, support from the app.

## 7. After release

- [ ] Watch Android vitals for 48 hours, and the Moyasar dashboard for failed payments.
- [ ] Tag the commit you built: `git tag v1.1.0-7` (and, if not done, `git tag v1.0.2-6 bd1dd91`).

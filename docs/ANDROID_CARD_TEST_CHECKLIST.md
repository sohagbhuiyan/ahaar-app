# Android card payment test checklist (sandbox)

Run on a real Android phone with a development build (`npx expo run:android`), not Expo Go, so the `ahaarapp://` return link works. Use **sandbox** keys only and Moyasar's test card numbers. Never enter a live card.

Before you start
- [ ] The phone and this PC are both reachable. The app points at `https://hepatitis-offline-control-wifi.trycloudflare.com/api/v1` (`EXPO_PUBLIC_API_URL`). Open that URL in the phone browser; it must return JSON.
- [ ] The website tunnel `https://avoid-surveys-figure-maryland.trycloudflare.com/en` loads on the phone.
- [ ] Note the time, the customer account, and the current order count in the admin panel.
- [ ] Tunnel URLs change when the tunnel restarts. Re-check both before each session.

## A. Saved-card picker

| # | Step | Expected | Result |
|---|---|---|---|
| A1 | Log in, add a menu item, go to checkout, pick **Card**. | The card-choice sheet opens. It shows the Pay button (disabled until the payment is ready). | |
| A2 | Look at the saved cards. | Each card shows brand, last 4 digits and MM/YY. The default card is marked. Expired cards are greyed out. | |
| A3 | Tap a saved card. | It is selected; a CVC field appears. | |
| A4 | Tap **Set default** on a non-default card. | It becomes the default after the list refreshes. | |
| A5 | Tap **Remove** on a test card, confirm. | It disappears. Removing the default promotes the newest card. | |
| A6 | Turn on airplane mode, open the sheet. | A clear error with a retry, not a crash. | |
| A7 | Turn it off, retry. | The list loads. | |

## B. New card checkout

| # | Step | Expected | Result |
|---|---|---|---|
| B1 | Choose **Use a new card**. | The Moyasar card form opens in the in-app browser. | |
| B2 | Enter a test card (Moyasar sandbox number), with the save box **off**. Complete payment. | Returns to the app. The order appears as confirmed. No card is saved. | |
| B3 | Repeat with the save box **on**. | Order confirmed. The card appears in the saved list on the next visit. | |
| B4 | Use the same test card again with save **on**. | Still one saved entry for that card (no duplicate). | |
| B5 | Cancel the card form before paying. | Back in the app, no order is created, and the app says the payment was not completed. | |
| B6 | Use a card that is declined (a decline test number). | A clear "declined" message. No order. Retry works. | |

## C. Saved-card payment

| # | Step | Expected | Result |
|---|---|---|---|
| C1 | Choose a saved card, enter the CVC, pay. | Order confirmed. Exactly one order appears. | |
| C2 | Enter a wrong or empty CVC. | Validation message; nothing is charged. | |
| C3 | Pay with a card that is declined. | Declined message; no order; the saved card stays in the list. | |

## D. 3-D Secure

| # | Step | Expected | Result |
|---|---|---|---|
| D1 | Pay with a saved card whose test number requires 3-D Secure. | The in-app browser opens the bank page. | |
| D2 | Complete the challenge. | Browser closes and returns to the app (`ahaarapp://` link). The order is confirmed once. | |
| D3 | Cancel the challenge. | Returns to the app, no order. The payment can be retried. | |
| D4 | Press the Android back button during the challenge. | Treated as cancelled. No order, no crash. | |

## E. Return flow and no duplicates

| # | Step | Expected | Result |
|---|---|---|---|
| E1 | After any successful payment, open the order list. | Exactly one new order per payment. | |
| E2 | Kill the app during the card form, reopen it. | The pending payment is still listed. No order is created until Moyasar confirms. | |
| E3 | Tap the return link twice. | Still one order. | |
| E4 | Check the admin panel. | The order is confirmed once, with one payment. Cancelled attempts show as cancelled. | |

## F. Regression (not card)

- [ ] Cash on delivery (under 500 SAR) places an order with no card step.
- [ ] bKash / Nagad shows WhatsApp instructions and waits for staff.
- [ ] A subscription purchase still works with the chosen method.
- [ ] An instant order still goes to the kitchen only after payment or cash is confirmed.

## Record for each run

- Phone model and Android version:
- Build (`git rev-parse --short HEAD` in ahaar-app):
- Backend and website tunnel URLs used:
- Failures, with the screen, the step number, and the time:

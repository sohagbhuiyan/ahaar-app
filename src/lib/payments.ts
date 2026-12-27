/**
 * Handing a pending payment off to its gateway.
 *
 * `POST /subscriptions`, `/orders/extra`, `/orders/guest` and `/orders/instant`
 * all create the record in `pending` and attach a `Payment` whose
 * `checkout_url` points at Mollie or Stripe. Nothing is confirmed until that
 * page is completed and the gateway calls the webhook back — so an order that
 * looks "placed" in the UI is not paid for until the customer has been through
 * here.
 *
 * The web app does `window.location.href = checkout_url`. The mobile
 * equivalent is an in-app browser rather than `Linking.openURL`: it keeps the
 * app in the background instead of task-switching away, and it resolves when
 * the sheet is dismissed, which is the cue to re-read the order and find out
 * what actually happened.
 */
import { Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import i18n from './i18n';

import { colors } from './theme';
import { formatMoney } from './utils';
import { createPayLink, getPayment } from './api/endpoints/payments';
import { isApiError, type ApiError } from './api/types/common';
import { withSaveFlag } from './savedCards';
import type { PaymentMethods } from './api/endpoints/payments';
import type { Payment, PaymentGateway, PaymentStatus } from './api/types/order';

/** The gateway name the API uses for cash on delivery. */
export const CASH_GATEWAY: PaymentGateway = 'cash';

/**
 * The largest order a rider is expected to collect in cash.
 *
 * Mirrors `payments.gateways.cash.max_amount` on the API, which is what
 * actually enforces it — this copy only exists so the checkbox can grey itself
 * out and say why, instead of letting the customer fill in a basket, tick the
 * box and discover the rule from a 422. If the two ever drift, the server
 * wins and the customer sees its message.
 */
export const CASH_MAX_AMOUNT = 500;

/** Whether an order of this size may be paid for in cash. */
export function isCashAllowedForAmount(total: number): boolean {
  return total <= CASH_MAX_AMOUNT;
}

/**
 * A payment still waiting on the customer, with somewhere to send them.
 *
 * Cash payments are excluded by construction rather than by a special case:
 * `CashOnDeliveryGateway` returns no `checkout_url`, so a cash order is
 * `pending` forever from the app's point of view and can never render a "Pay
 * now" button that would lead nowhere.
 */
export function isPayable(payment: Payment | null | undefined): payment is Payment & {
  checkout_url: string;
} {
  return payment?.status === 'pending' && Boolean(payment.checkout_url);
}

/**
 * A payment the customer settles at the door.
 *
 * `pending` here means "not collected yet", not "not finished" — the order
 * behind it is already confirmed and the kitchen is already cooking it. Every
 * screen that prints a payment status needs this distinction, or a perfectly
 * healthy cash order reads as a failed one.
 */
export function isCashOnDelivery(payment: Payment | null | undefined): boolean {
  return payment?.gateway === CASH_GATEWAY;
}

/** Waiting on the rider to collect. */
export function isAwaitingCash(payment: Payment | null | undefined): boolean {
  return isCashOnDelivery(payment) && payment?.status === 'pending';
}

const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'ordering.paymentStatus.pending',
  succeeded: 'ordering.paymentStatus.succeeded',
  failed: 'ordering.paymentStatus.failed',
  refunded: 'ordering.paymentStatus.refunded',
  partially_refunded: 'ordering.paymentStatus.partially_refunded',
};

/**
 * What to print for a payment's state, in the customer's words.
 *
 * Lives here rather than in each screen because cash makes the mapping
 * conditional, and three copies of it had already drifted ("Awaiting payment"
 * on one screen, "Payment due" on another). `pending` is the case that matters:
 * on a card order it means something went wrong or was abandoned, but on a cash
 * order it is the normal, healthy state of an order that is on its way — and
 * "Awaiting payment" against a meal the kitchen is already cooking reads as a
 * fault the customer needs to fix.
 */
export function paymentStatusLabel(payment: Payment | null | undefined): string {
  if (!payment) return '';
  if (isAwaitingCash(payment)) return i18n.t('ordering.paymentStatus.payOnDelivery');
  if (isAwaitingManual(payment)) return i18n.t('ordering.paymentStatus.awaitingManual');
  // Keys resolved at call time, so the label follows the app language.
  const key = PAYMENT_STATUS_LABEL[payment.status];
  return key
    ? i18n.t(key)
    : i18n.t(`common.status.${payment.status}`, { defaultValue: payment.status });
}

/**
 * The badge tone for a payment's state.
 *
 * Cash pending is deliberately neutral rather than `warning`: nothing is wrong
 * and there is nothing for the customer to act on, so an amber badge would be
 * an alarm about the arrangement they deliberately chose.
 */
export function paymentStatusTone(
  payment: Payment | null | undefined,
): 'success' | 'warning' | 'danger' | 'muted' | 'brand' {
  if (!payment) return 'muted';
  if (isAwaitingCash(payment)) return 'brand';

  switch (payment.status) {
    case 'succeeded':
      return 'success';
    case 'failed':
      return 'danger';
    case 'pending':
      return 'warning';
    default:
      return 'muted';
  }
}

/** How the money is being taken, for a summary row. */
export function paymentMethodLabel(payment: Payment | null | undefined): string {
  if (!payment) return '—';
  if (isCashOnDelivery(payment)) return i18n.t('ordering.paymentMethod.cash');
  if (payment.gateway === MANUAL_GATEWAY) return i18n.t('ordering.paymentMethod.manual');
  return payment.gateway;
}

/** The gateway name for Moyasar hosted card payments. */
export const MOYASAR_GATEWAY: PaymentGateway = 'moyasar';

/**
 * Where the API sends the customer after a Moyasar hosted page, when the
 * request carried `X-Client: app`. Must match `app.json` `scheme`.
 */
export const PAYMENT_RETURN_URL = 'ahaarapp://payment-result';

/** Which ways to pay a checkout offers. Card is Moyasar; cash and bKash/Nagad as before. */
export type PayMethod = 'card' | 'cash' | 'manual';

/** The screens that take a payment method. Guest portions never offer cash. */
export type PayProduct = 'order' | 'subscription' | 'extra' | 'guest';

export interface PaymentOption {
  method: PayMethod;
  label: string;
  description: string;
  /** Shown, so the customer sees why it is unavailable, but not selectable. */
  disabled: boolean;
}

export interface PaymentOptionInput {
  /** `GET /payment-methods`; nothing is offered until it has loaded. */
  methods: PaymentMethods | undefined;
  product: PayProduct;
  /** The amount the customer pays now (the cash ceiling is checked on it). */
  amount: number;
  /** The server says this basket is over the cash ceiling. */
  cashOverLimit: boolean;
  /** Cash is paused for this account (an open due from a returned cash order). */
  cashRestricted: boolean;
}

/**
 * The payment options a product screen should show, in display order.
 *
 * Card only when Moyasar is enabled; cash only where the API takes it (menu
 * orders, extras and plans, never guest portions) and the amount is within
 * the ceiling; bKash / Nagad only where the API offers it for that product.
 * An option that is switched off is left out entirely; one that exists but
 * cannot be chosen right now (cash over the ceiling, or paused) is kept and
 * disabled with the reason, because a control that silently vanishes reads
 * as a bug.
 */
export function paymentOptions({
  methods,
  product,
  amount,
  cashOverLimit,
  cashRestricted,
}: PaymentOptionInput): PaymentOption[] {
  if (!methods) return [];
  const options: PaymentOption[] = [];

  // Read defensively: a cached /payment-methods body may predate a field.
  if (methods.moyasar?.enabled) {
    options.push({
      method: 'card',
      label: i18n.t('ordering.paymentChoice.card.label'),
      description: i18n.t(
        product === 'subscription'
          ? 'ordering.paymentChoice.card.hintSubscription'
          : 'ordering.paymentChoice.card.hint',
      ),
      disabled: false,
    });
  }

  const cashAvailableForProduct =
    product === 'order' ||
    product === 'extra' ||
    (product === 'subscription' && methods.cash?.subscriptions);
  if (methods.cash?.enabled && cashAvailableForProduct) {
    const overCap = cashOverLimit;
    options.push({
      method: 'cash',
      label: i18n.t('ordering.cod.label'),
      description: cashRestricted
        ? i18n.t('dues.cashRestricted')
        : overCap
          ? i18n.t('ordering.cod.overCap', { amount: formatMoney(CASH_MAX_AMOUNT) })
          : product === 'extra'
            ? i18n.t(amount > 0 ? 'ordering.cod.payExtra' : 'ordering.cod.pay', { amount: formatMoney(amount) })
            : i18n.t('ordering.cod.payAmount', { amount: formatMoney(amount) }),
      disabled: overCap || cashRestricted,
    });
  }

  if (methods.manual?.enabled && (product !== 'subscription' || methods.manual.subscriptions)) {
    options.push({
      method: 'manual',
      label: i18n.t('ordering.manual.label', { method: methods.manual.label }),
      description: i18n.t(
        product === 'subscription'
          ? 'ordering.manual.hintSubscription'
          : product === 'extra' || product === 'guest'
            ? 'ordering.manual.hintExtras'
            : 'ordering.manual.hint',
      ),
      disabled: false,
    });
  }

  return options;
}

/**
 * The method that will actually be used, given what the customer picked.
 *
 * Keeps today's default: card when it is offered. A picked option that is no
 * longer selectable (cash over the ceiling, or switched off) falls back the
 * same way. When card is not offered at all the answer is `null`, meaning no
 * `gateway` is sent and the API's own default applies. Cash is never chosen
 * for the customer.
 */
export function effectiveMethod(
  picked: PayMethod | null,
  options: PaymentOption[],
): PayMethod | null {
  const usable = (m: PayMethod) => options.some((o) => o.method === m && !o.disabled);
  if (picked && usable(picked)) return picked;
  if (usable('card')) return 'card';
  return null;
}

/**
 * The `gateway` field for a checkout body, or `undefined` to send none.
 *
 * Cash on a guest order is refused here rather than sent, because
 * the API refuses it there and the customer would otherwise see a 422 for a
 * choice the screen never offered.
 */
export function checkoutGateway(
  method: PayMethod | null,
  product: PayProduct,
): PaymentGateway | undefined {
  if (method === null) return undefined;
  if (method === 'cash') {
    if (product === 'guest') throw new Error(`Cash on delivery is not available for ${product} orders.`);
    return CASH_GATEWAY;
  }
  if (method === 'manual') return MANUAL_GATEWAY;
  // Card is always Moyasar: the API takes the pay-first path only for an explicit gateway.
  return MOYASAR_GATEWAY;
}

/**
 * The card processing fee for this order, as the server priced it.
 *
 * Card (always Moyasar in the app) adds a flat fee once per order; cash on delivery
 * and bKash / Nagad add nothing. The cart's `card_fee` is preferred; before the
 * cart is priced, `/payment-methods` says what the fee is. Display only: the
 * server puts the fee into the amount Moyasar charges and into the order itself.
 */
export function orderPaymentFee(
  method: PayMethod | null,
  cart: { card_fee?: number } | null | undefined,
  orderFee?: string | number | null,
): number {
  if (method !== 'card') return 0;
  const fee = cart?.card_fee ?? Number(orderFee ?? 0);
  return Number.isFinite(fee) && fee > 0 ? fee : 0;
}

/** What the customer is charged: the server's card total with the fee, else the food total. */
export function chargedTotal(total: number, fee: number, cardTotal?: number): number {
  if (fee <= 0) return total;
  return cardTotal ?? Math.round((total + fee) * 100) / 100;
}

/** The gateway a submit must send, or `ok: false` when no method was chosen. */
export type SubmitGateway = { ok: true; gateway: PaymentGateway } | { ok: false };

/**
 * For every checkout submit. With no method chosen the screen must stop and say so: a
 * request with no gateway would be left to the server's default gateway, and that
 * default is never the customer's choice.
 */
export function submitGateway(method: PayMethod | null, product: PayProduct): SubmitGateway {
  if (method === null) return { ok: false };
  const gateway = checkoutGateway(method, product);
  return gateway === undefined ? { ok: false } : { ok: true, gateway };
}

/**
 * The payment id carried by the return deep link, or `null` for any other URL.
 *
 * The API redirects to `ahaarapp://payment-result?payment=<id>`. Anything
 * else (a dismissed browser, a different path, a non-numeric id) is `null`,
 * and the caller falls back to refetching the order.
 */
export function parsePaymentReturn(url: string | null | undefined): number | null {
  if (!url) return null;
  const queryAt = url.indexOf('?');
  if (queryAt < 0) return null;
  const base = url.slice(0, queryAt).replace(/\/+$/, '');
  if (base !== 'ahaarapp://payment-result' && base !== 'ahaarapp:///payment-result') {
    return null;
  }
  for (const pair of url.slice(queryAt + 1).split('&')) {
    const [key, value = ''] = pair.split('=');
    if (key === 'payment' && /^\d+$/.test(value)) {
      const id = Number(value);
      return id > 0 ? id : null;
    }
  }
  return null;
}

/** The result screen for one payment, as a router target. */
export function paymentResultHref(paymentId: number): { pathname: '/payment-result'; params: { payment: string } } {
  return { pathname: '/payment-result', params: { payment: String(paymentId) } };
}

/** How often the result screen re-reads a pending payment. */
export const PAYMENT_POLL_INTERVAL_MS = 2_000;
/** How long it keeps reading before it stops and offers "Check again". */
export const PAYMENT_POLL_WINDOW_MS = 30_000;

/**
 * Whether to read the payment again, and after how long (`false` to stop).
 *
 * Only the webhook marks a card payment `succeeded`, so a `pending` read after
 * returning from Moyasar means "not yet", not "not paid". Polling stops at
 * once for any settled state, and after the window for a still-pending one.
 */
export function paymentPollInterval(
  status: PaymentStatus | undefined,
  elapsedMs: number,
): number | false {
  if (status !== undefined && status !== 'pending') return false;
  return elapsedMs < PAYMENT_POLL_WINDOW_MS ? PAYMENT_POLL_INTERVAL_MS : false;
}

/** What the result screen shows for a payment read. */
export type PaymentResultState =
  | 'processing'
  | 'success'
  | 'refund'
  | 'failed'
  | 'cancelled'
  | 'declined'
  | 'pending'
  | 'other';

export function paymentResultState(
  payment: Pick<Payment, 'status' | 'last_attempt' | 'cancelled' | 'refund_pending'> | undefined,
  timedOut: boolean,
): PaymentResultState {
  if (!payment) return 'processing';
  switch (payment.status) {
    case 'succeeded':
      // Paid after its order was cancelled: never fulfilled, so not a success.
      return payment.refund_pending ? 'refund' : 'success';
    case 'failed':
      // The order was cancelled to pay another way: say so rather than "failed".
      return payment.cancelled ? 'cancelled' : 'failed';
    case 'pending':
      // A declined card with the invoice still open: say so at once.
      if (payment.last_attempt === 'failed') return 'declined';
      return timedOut ? 'pending' : 'processing';
    default:
      return 'other';
  }
}

/** The order or plan a payment belongs to, for "View order" and "Pay another way". */
export interface PaymentDestination {
  pathname: '/orders/[id]' | '/subscriptions/[id]';
  params: { id: string };
  kind: 'order' | 'subscription';
}

/**
 * Find the order or subscription a payment was taken for.
 *
 * The customer payment resource does not name its payable, so this matches
 * the payment id against the orders' own `payment` and the subscriptions'
 * `payment` and `next_cycle.payment` (a renewal is paid on its parent plan's
 * card). `null` when nothing matches, which the caller answers with the
 * order list.
 */
export function destinationForPayment(
  paymentId: number,
  records: {
    orders: { id: number; payment?: { id: number } | null }[];
    subscriptions: {
      id: number;
      payment?: { id: number } | null;
      next_cycle?: { payment?: { id: number } | null } | null;
    }[];
  },
): PaymentDestination | null {
  const order = records.orders.find((o) => o.payment?.id === paymentId);
  if (order) {
    return { pathname: '/orders/[id]', params: { id: String(order.id) }, kind: 'order' };
  }
  const subscription = records.subscriptions.find(
    (s) => s.payment?.id === paymentId || s.next_cycle?.payment?.id === paymentId,
  );
  if (subscription) {
    return {
      pathname: '/subscriptions/[id]',
      params: { id: String(subscription.id) },
      kind: 'subscription',
    };
  }
  return null;
}

/**
 * Open the gateway's checkout page and resolve once the customer comes back.
 *
 * Uses an auth session rather than a plain browser so the sheet closes itself
 * when Moyasar redirects to `ahaarapp://payment-result`. Resolves with the
 * payment id from that redirect, or `null` when the customer closed the page
 * without returning. A `null` is not a failure: the caller refetches the
 * order, and the server stays the only source of the outcome.
 */
/**
 * The payment id inside a hosted card page URL (`…/payments/pay?payment=<id>`), or null.
 * Parsed by hand: React Native URL parsing is not relied on for this.
 */
export function paymentIdFromCheckout(url: string | null | undefined): number | null {
  if (!url) return null;
  const queryAt = url.indexOf("?");
  if (queryAt < 0) return null;
  for (const pair of url.slice(queryAt + 1).split("&")) {
    const [key, value = ""] = pair.split("=");
    if (key === 'payment' && /^\d+$/.test(value)) {
      const id = Number(value);
      return id > 0 ? id : null;
    }
  }
  return null;
}

/**
 * Open the hosted card page for a payment and resolve with the payment id the
 * return landed on (or this payment's id when the sheet closed without a return
 * but the server shows it was paid or attempted), or null when the customer
 * closed the sheet without paying or the page could not be opened. Asks the API for a pay link first, so the browser gets a ticket
 * rather than needing a website session.
 */
export async function openCheckout(
  checkoutUrl: string,
  options: { save?: boolean; onRefused?: (error: ApiError) => void } = {},
): Promise<number | null> {
  const paymentId = paymentIdFromCheckout(checkoutUrl);
  if (paymentId === null) return null;

  let url: string;
  try {
    url = withSaveFlag(await createPayLink(paymentId), options.save === true);
  } catch (error) {
    // Ordering was switched off, or the kitchen closed, since the checkout was made.
    if (isApiError(error) && error.reason === 'ordering_closed') options.onRefused?.(error);
    return null;
  }

  let returned: number | null = null;
  try {
    const result = await WebBrowser.openAuthSessionAsync(url, PAYMENT_RETURN_URL, {
      // Match the app chrome so the hand-off doesn't look like leaving Ahaar.
      toolbarColor: colors.surface.DEFAULT,
      controlsColor: colors.brand[500],
    });
    if (result.type === 'success') returned = parsePaymentReturn(result.url);
  } catch {
    // The sheet failed to report back; the server still knows what happened.
  }
  if (returned !== null) return returned;

  // The sheet closed without bringing the customer back through
  // `ahaarapp://payment-result` (some Android browsers drop that redirect, or the
  // customer closed it right after paying). The card may still have been paid:
  // ask the server, so a paid order is never shown as "nothing happened".
  return (await paymentMovedOn(paymentId)) ? paymentId : null;
}

/** How often, and how many times, to ask after a sheet closed without a return. */
export const CLOSED_SHEET_CHECK_DELAY_MS = 2_000;
export const CLOSED_SHEET_CHECKS = 3;

/**
 * Whether anything happened to a payment after its card page was closed:
 * settled, failed, or a card attempt recorded. False only when it is still
 * waiting untouched (the customer closed the page without paying), or the
 * server could not be reached. Asks a few times, because Moyasar's webhook
 * can land a moment after the sheet closes.
 */
export async function paymentMovedOn(
  paymentId: number,
  options: { checks?: number; delayMs?: number } = {},
): Promise<boolean> {
  const checks = options.checks ?? CLOSED_SHEET_CHECKS;
  const delayMs = options.delayMs ?? CLOSED_SHEET_CHECK_DELAY_MS;

  for (let i = 0; i < checks; i++) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    try {
      const payment = await getPayment(paymentId);
      if (payment.status !== 'pending' || Boolean(payment.last_attempt)) return true;
    } catch {
      // Offline for a moment: try again, then leave it to the order screens.
    }
  }
  return false;
}

/** The gateway name the API uses for bKash / Nagad (arranged on WhatsApp). */
export const MANUAL_GATEWAY: PaymentGateway = 'manual';

/**
 * A bKash / Nagad payment still waiting for the money.
 *
 * Unlike cash, the order behind it is NOT confirmed yet: the kitchen starts
 * only once staff have seen the payment. The customer's next step is the
 * WhatsApp hand-off in `payment.manual`.
 */
export function isAwaitingManual(
  payment: Payment | null | undefined,
): payment is Payment & { manual: NonNullable<Payment['manual']> } {
  return payment?.gateway === MANUAL_GATEWAY && payment.status === 'pending' && Boolean(payment.manual);
}

/**
 * Open WhatsApp with the prefilled message. Resolves false when nothing could
 * open it (no WhatsApp and no browser) — callers keep the number on screen.
 */
export async function openWhatsApp(url: string | null | undefined): Promise<boolean> {
  if (!url) return false;
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * The lines of a cancelled order, as they go into the basket for checkout.
 * Lines with neither a dish nor a bundle id cannot be re-ordered; they are counted, not guessed.
 */
export function cartLinesForOrder(order: {
  items?: { menu_item_id: number | null; package_id?: number | null; quantity: number }[];
}): {
  items: { menu_item_id: number; quantity: number }[];
  packages: { package_id: number; quantity: number }[];
  skipped: number;
} {
  const items: { menu_item_id: number; quantity: number }[] = [];
  const packages: { package_id: number; quantity: number }[] = [];
  let skipped = 0;
  for (const line of order.items ?? []) {
    if (line.package_id) packages.push({ package_id: line.package_id, quantity: line.quantity });
    else if (line.menu_item_id) items.push({ menu_item_id: line.menu_item_id, quantity: line.quantity });
    else skipped += 1;
  }
  return { items, packages, skipped };
}

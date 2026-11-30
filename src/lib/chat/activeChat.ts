/**
 * Which order's chat is on screen right now (focused, app in front), so a
 * `chat.message` push for it can refresh silently instead of ringing a
 * banner over the conversation the customer is already looking at.
 *
 * Module state rather than a store: the push handler reads it outside React.
 */
let activeOrderId: string | null = null;

export function setActiveChat(orderId: string | number): void {
  activeOrderId = String(orderId);
}

/** Only clears its own entry: a newer chat that took over stays registered. */
export function clearActiveChat(orderId: string | number): void {
  if (activeOrderId === String(orderId)) activeOrderId = null;
}

export function getActiveChat(): string | null {
  return activeOrderId;
}

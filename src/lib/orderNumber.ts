/**
 * The number people read for an order or plan subscription: `261201-001`
 * (business day YYMMDD + a daily counter), from the API's `order_number`.
 * Falls back to the database id for anything older that has none.
 *
 * Copy reads "Order #{{id}}", so pass this as `id`: "Order #261201-001".
 * Navigation and API calls keep using the numeric `id`.
 */
export function orderRef(
  o: { order_number?: string | null; id?: number | string | null } | null | undefined,
): string {
  if (!o) return '';
  return o.order_number || (o.id != null ? String(o.id) : '');
}

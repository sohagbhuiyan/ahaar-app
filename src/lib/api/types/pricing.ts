/** The server's breakdown of one charge (backend `docs/pricing-and-extras-api.md`). */
export interface Breakdown {
  subtotal: number;
  delivery_fee: number;
  card_fee: number;
  vat_rate: number;
  /** True: prices already contain `vat_amount`. False: `vat_added` is on top. */
  vat_included: boolean;
  vat_amount: number;
  vat_added: number;
  /** What is paid. */
  total: number;
}

/** `standard`: cash and bKash / Nagad. `card`: card payment, with its fee. */
export interface Pricing {
  standard: Breakdown;
  card: Breakdown;
}

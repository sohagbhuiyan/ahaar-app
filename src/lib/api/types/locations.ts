/** Cities and districts from the API (`/locations/...`), keyed by National Address ids. */
export interface LocationCity {
  id: number;
  slug: string;
  country: string;
  name_en: string;
  name_ar: string | null;
  /** Whether orders are taken in this city now. */
  served: boolean;
  /** 0 = no district list (served or not as a whole). */
  districts_count: number;
}

export interface LocationDistrict {
  id: number;
  name_en: string;
  name_ar: string | null;
  served: boolean;
}

/** `GET /geo/service-area` — whether a pin is somewhere Ahaar delivers. */
export interface ServiceAreaCheck {
  supported: boolean;
  /** Why not, in the customer's words; null when served. */
  message?: string | null;
}

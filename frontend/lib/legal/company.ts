/**
 * What only the company can fill in, and the switch for the legal pages.
 *
 * The full Terms, Pricing, Refunds and Delete account pages are NOT on the live
 * website until the switch is on and every detail here is filled. `npm run dev`
 * shows them, with the blanks highlighted.
 */
export const COMPANY = {
  /** The registered name, exactly as on the D-U-N-S record. */
  company: "",
  cin: "",
  /** The registered office, exactly as on the D-U-N-S record. */
  address: "",
  phone: "",
  grievanceName: "",
  grievanceEmail: "",
  /** Whose courts decide a dispute. */
  city: "",
  /** The day these pages go live, as it should read: "5 January 2027". */
  publishedOn: "",
};

/**
 * Turn on only when all of this is true: the prices in `prices.ts` are the real
 * ones, the refund, delivery and complaint times are agreed, a lawyer has read
 * the Terms, and the app shows the same Terms.
 */
export const PUBLISH_LEGAL_PAGES: boolean = false;

export const LEGAL_PUBLISHED =
  PUBLISH_LEGAL_PAGES && Object.values(COMPANY).every((value) => value.trim() !== "");

export const LEGAL_VISIBLE = LEGAL_PUBLISHED || process.env.NODE_ENV !== "production";

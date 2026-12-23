/**
 * A price as a customer reads it: "₹399", "₹319.20", "₹1,23,456". Paise are
 * shown with both digits or not at all, never "₹319.2" (as the app does).
 */
export function formatMinor(amountMinor: number, currency?: string | null): string {
  const digits = amountMinor % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency || "INR",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 100);
}

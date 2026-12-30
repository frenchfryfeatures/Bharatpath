/**
 * How the employer pages say somebody's experience. The server sends whole
 * years, rounded down, so 0 is anything under a year.
 */
export function experienceText(years: number | null | undefined, short = false): string | null {
  if (years == null) return null;
  if (years < 1) return short ? "Under 1 year" : "Under 1 year of experience";
  const unit = short ? "yr" : "year";
  return `${years} ${unit}${years === 1 ? "" : "s"} ${short ? "exp" : "of experience"}`;
}

/** A course's price, typed in rupees and sent in paise. */

/** The server's limits (`CreateCourseRequest.price_minor`), in rupees. */
export const MIN_COURSE_RUPEES = 1;
export const MAX_COURSE_RUPEES = 100_000;

/** Null when the server would refuse it. Never through a float. */
export function toPaise(rupees: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(rupees.trim().replaceAll(",", ""));
  if (!match) return null;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return paise >= MIN_COURSE_RUPEES * 100 && paise <= MAX_COURSE_RUPEES * 100 ? paise : null;
}

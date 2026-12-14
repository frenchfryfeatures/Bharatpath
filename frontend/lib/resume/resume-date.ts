const datePattern = /^((?:19|20)[0-9]{2})(?:-(0[1-9]|1[0-2])(?:-(0[1-9]|[12][0-9]|3[01]))?)?$/;

const currentYear = Math.min(2099, Math.max(1900, new Date().getFullYear()));
export const resumeDateYears = [
  ...Array.from({ length: currentYear - 1899 }, (_, index) => String(currentYear - index)),
  ...Array.from({ length: 2099 - currentYear }, (_, index) => String(currentYear + index + 1)),
];

export const resumeDateMonths = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
].map((label, index) => ({ value: String(index + 1).padStart(2, "0"), label }));

export function resumeDateDays(year: string, month: string) {
  if (!year || !month) return [];
  const count = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return Array.from({ length: count }, (_, index) => {
    const day = String(index + 1);
    return { value: day.padStart(2, "0"), label: day };
  });
}

export function parseResumeDate(value: string) {
  const match = datePattern.exec(value.trim());
  if (!match) return undefined;
  const [, year, month = "", day = ""] = match;
  if (day && Number(day) > new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate()) return undefined;
  return { year, month, day };
}

export function formatResumeDate(year: string, month: string, day: string) {
  if (!year || !month) return year;
  const partial = year + "-" + month;
  const exact = partial + "-" + day;
  return day && parseResumeDate(exact) ? exact : partial;
}

export function resumeDatesOutOfOrder(start: string, end: string) {
  if (!parseResumeDate(start) || !parseResumeDate(end)) return false;
  start = start.trim();
  end = end.trim();
  const precision = Math.min(start.length, end.length);
  return start.slice(0, precision) > end.slice(0, precision);
}

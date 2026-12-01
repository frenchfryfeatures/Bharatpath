/** Number formats for the console's analytics, one place for all of them. */

/** 12,34,567 -- Indian grouping. */
export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return Math.round(value).toLocaleString("en-IN");
}

/** ₹ from minor units. Large amounts in lakh / crore, as Indian finance reads them. */
export function formatMoney(minor: number | null | undefined, { compact = false } = {}): string {
  if (minor === null || minor === undefined) return "—";
  const rupees = minor / 100;
  if (compact) {
    const abs = Math.abs(rupees);
    if (abs >= 1e7) return `₹${(rupees / 1e7).toFixed(2)} Cr`;
    if (abs >= 1e5) return `₹${(rupees / 1e5).toFixed(2)} L`;
    if (abs >= 1e3) return `₹${(rupees / 1e3).toFixed(1)}k`;
  }
  return `₹${rupees.toLocaleString("en-IN", { maximumFractionDigits: rupees % 1 === 0 ? 0 : 2 })}`;
}

/** 0.256 -> "25.6%". A null rate is "no data", never 0%. */
/** An average of counts: one decimal under 10 (0.4 a day is not 0), whole above. */
export function formatAverage(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return value < 10 ? value.toLocaleString("en-IN", { maximumFractionDigits: 1 }) : formatCount(value);
}

export function formatRate(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const pct = value * 100;
  return `${pct >= 10 || pct === 0 ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

export function formatHours(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value < 1) return `${Math.round(value * 60)} min`;
  if (value < 48) return `${value.toFixed(value < 10 ? 1 : 0)} h`;
  return `${(value / 24).toFixed(1)} days`;
}

export function formatMinutes(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return formatHours(value / 60);
}

/** "+12%" / "−8%" against the previous window; null when there is nothing to compare. */
export function formatChange(change: number | null | undefined): string | null {
  if (change === null || change === undefined) return null;
  const pct = change * 100;
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  return `${sign}${Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0)}%`;
}

/** "1 Dec" from an ISO date, read as a calendar day (no timezone shift). */
export function formatDay(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${months.at(month - 1) ?? ""}`;
}

/** Words for the backend's codes. Unknown codes are shown tidied. */
const LABELS: Record<string, string> = {
  CANDIDATE: "Candidates",
  EMPLOYER: "Employers",
  COLLEGE: "Colleges",
  SUBSCRIPTION: "Subscriptions",
  COURSE: "Courses",
  INTERVIEW_SESSION: "Practice interviews",
  MANDATE_DEBIT: "Auto-renewals",
  submitted: "Applied",
  viewed: "Viewed",
  shortlisted: "Shortlisted",
  interview: "Interview",
  decision: "Decision",
  hired: "Hired",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  expired: "Expired",
  HIRE: "Hire",
  PAYMENT: "Payment",
  ACCOUNT: "Account",
  OTHER: "Other",
  PROFILE_REVIEW: "Profile review",
  APPLICATION: "Application",
  REMOTE: "Remote",
  HYBRID: "Hybrid",
  ONSITE: "On-site",
  NOT_GIVEN: "Not given",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  SEMESTER: "Semester",
  SEMI_ANNUAL: "Half-yearly",
  ANNUAL: "Annual",
};

export function labelFor(key: string): string {
  if (LABELS[key]) return LABELS[key];
  const words = key.replace(/[_-]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

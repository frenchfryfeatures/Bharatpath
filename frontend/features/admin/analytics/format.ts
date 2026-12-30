/** Number formats for the console's analytics, one place for all of them. */

/** 12,34,567 -- Indian grouping. */
export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return Math.round(value).toLocaleString("en-IN");
}

/** ₹ from minor units. Large amounts in lakh / crore, as Indian finance reads them. */
export function formatMoney(
  minor: number | null | undefined,
  { compact = false } = {},
): string {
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
  return value < 10
    ? value.toLocaleString("en-IN", { maximumFractionDigits: 1 })
    : formatCount(value);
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
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${day} ${months.at(month - 1) ?? ""}`;
}

/** Words for the backend's codes. Unknown codes are shown tidied. */
const LABELS: Record<string, string> = {
  UNEVIDENCED_SKILL_LIST: "Skills listed without clear examples",
  CANDIDATE: "Candidates",
  EMPLOYER: "Employers",
  COLLEGE: "Colleges",
  SUBSCRIPTION: "Subscriptions",
  COURSE: "Courses",
  INTERVIEW_SESSION: "Audio practice interviews",
  VIDEO_INTERVIEW_SESSION: "Video practice interviews",
  AI_INTERVIEW_PACKAGE: "AI Interview packages",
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
  // People and Employers in depth
  FRESHER: "Fresher",
  EXPERIENCED: "Experienced",
  YES: "Yes",
  NO: "No",
  LT_1: "Under 1 year",
  "1_3": "1–3 years",
  "3_5": "3–5 years",
  "5_10": "5–10 years",
  "10_PLUS": "10+ years",
  ANY: "Any",
  NONE: "None required",
  CLASS_10: "Class 10",
  CLASS_12: "Class 12",
  DIPLOMA: "Diploma",
  GRADUATE: "Graduate",
  POST_GRADUATE: "Post-graduate",
  DOCTORATE: "Doctorate",
  FULL_TIME: "Full-time",
  PART_TIME: "Part-time",
  DISTANCE: "Distance",
  ONLINE: "Online",
  CONTRACT: "Contract",
  INTERNSHIP: "Internship",
  FREELANCE: "Freelance",
  PERMANENT: "Permanent",
  TEMPORARY: "Temporary",
  FIXED_TERM: "Fixed term",
  APPRENTICESHIP: "Apprenticeship",
  THIS_YEAR_OR_LATER: "This year or still studying",
  LAST_2_YEARS: "In the last 2 years",
  "3_5_YEARS_AGO": "3–5 years ago",
  OVER_5_YEARS_AGO: "Over 5 years ago",
  LT_3L: "Under ₹3 L",
  "3_6L": "₹3–6 L",
  "6_10L": "₹6–10 L",
  "10_15L": "₹10–15 L",
  "15_25L": "₹15–25 L",
  "25L_PLUS": "₹25 L+",
  OTHER_CURRENCY: "In US dollars",
  PERIOD_NOT_GIVEN: "Pay period unclear",
  IMMEDIATE: "Immediate",
  "15_DAYS": "15 days",
  "30_DAYS": "30 days",
  "60_DAYS": "60 days",
  "90_DAYS": "90 days",
  MORE_THAN_90_DAYS: "Over 90 days",
  NOT_WORKING: "Not working",
  "1": "1",
  "2_3": "2–3",
  "4_10": "4–10",
  "11_PLUS": "11+",
  "2_5": "2–5",
  "6_20": "6–20",
  "21_PLUS": "21+",
  BHARATPATH: "On BharatPath",
  EXTERNAL: "External link or email",
  KNOCKOUT: "With knock-out questions",
  QUESTIONS: "Questions, no knock-out",
  NORMAL: "Normal",
  URGENT: "Urgent",
  WITHIN_1_WEEK: "Within 1 week",
  WITHIN_2_WEEKS: "Within 2 weeks",
  WITHIN_1_MONTH: "Within 1 month",
  WITHIN_3_MONTHS: "Within 3 months",
  FLEXIBLE: "Flexible",
  PUBLIC: "Public",
  PRIVATE: "Unlisted",
  INVITE_ONLY: "Unlisted, invite only",
  EMPLOYER_OWNER: "Owners",
  EMPLOYER_RECRUITER: "Recruiters",
  EMPLOYER_VIEWER: "Viewers",
  DRAFT: "Not submitted",
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  MORE_INFO_REQUIRED: "Sent back",
  APPROVED: "Verified",
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  PRIVATE_LIMITED: "Private limited",
  STAFFING_AGENCY: "Staffing agency",
  IT_SOFTWARE: "IT and software",
  en: "English",
  hi: "Hindi",
  bn: "Bengali",
  kn: "Kannada",
  mr: "Marathi",
  pa: "Punjabi",
  gu: "Gujarati",
  ta: "Tamil",
  te: "Telugu",
};

export function labelFor(key: string): string {
  if (LABELS[key.toUpperCase()]) return LABELS[key.toUpperCase()];
  if (LABELS[key]) return LABELS[key];
  const words = key.replace(/[_-]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

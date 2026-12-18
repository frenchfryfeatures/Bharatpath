export interface InsightCounter {
  current: number;
  previous: number;
  change: number;
  percent_change: number | null;
}
export interface InsightApplication {
  id: string;
  title: string;
  company: string;
  current_stage: string;
  timeline: { stage: string; at: string }[];
}
export interface InsightApplications {
  items: InsightApplication[];
  next_offset: number | null;
}
export interface ProfileInsights {
  daily?: Partial<Record<"search" | "views" | "actions", number[]>>;
  coverage_note?: string;
  enabled: boolean;
  days: number;
  metrics: Record<string, boolean>;
  period_start?: string;
  period_end?: string;
  aggregated_at?: string | null;
  views?: InsightCounter;
  search?: InsightCounter;
  actions?: InsightCounter;
  action_breakdown?: ({ action: string } & InsightCounter)[];
  keywords?: { keyword: string; count: number }[];
  companies?: { name: string; industry: string | null; city: string | null; actions: number }[];
  companies_truncated?: boolean;
  strength?: {
    score: number;
    earned_weight: number;
    total_weight: number;
    next_steps: { key: string; label: string; benefit: string; optional?: boolean; gain?: number }[];
  };
  applications?: InsightApplications;
}
export const insightLabels: Record<string, string> = {
  PROFILE_VIEW: "Profile views",
  SEARCH_APPEARANCE: "Search appearances",
  CV_DOWNLOAD: "Resume downloads",
  SAVED: "Profile saves",
  SHORTLISTED: "Shortlisted",
  INVITED: "Job invitations",
  MESSAGE_SENT: "Recruiter messages",
  EMAIL_OPENED: "Email links opened",
  CALL_OPENED: "Call links opened",
  APPLICATION_VIEW: "Application opens",
  SUBMITTED: "Applied",
  VIEWED: "Viewed",
  INTERVIEW: "Interview",
  DECISION: "Decision",
  HIRED: "Hired",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
  EXPIRED: "Expired",
};

// The API groups activity by calendar day in India, including today.
export function indiaDate(value?: string, time = false) {
  if (!value) return "";
  return new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
    ...(time ? { year: "numeric", hour: "numeric", minute: "2-digit" } : {}),
  });
}

export const activityMetrics = [
  {
    key: "search",
    label: "Search appearances",
    color: "#604BB5",
    description: "Times your profile appeared on screen in recruiter search results.",
  },
  {
    key: "views",
    label: "Profile views",
    color: "#14796F",
    description: "Recruiters who opened your profile, counted once per recruiter each day.",
  },
  {
    key: "actions",
    label: "Recruiter actions",
    color: "#B45A25",
    description: "Saves, shortlists, invitations, messages, resume downloads and contact link opens.",
  },
] as const;
export type ActivityKey = (typeof activityMetrics)[number]["key"];

export function comparison(value: InsightCounter) {
  if (!value.change) return "No change";
  if (value.percent_change === null) return "+" + value.change;
  return (value.change > 0 ? "+" : "") + value.percent_change + "%";
}

export function chartData(data: ProfileInsights, key: ActivityKey, selected: number | null) {
  const daily = data.daily?.[key] ?? [];
  const peak = Math.max(0, ...daily);
  const index = selected ?? daily.indexOf(peak);
  const start = Date.parse(data.period_start || "");
  const date = (i: number) => indiaDate(new Date(start + i * 86400000).toISOString());
  return { daily, peak, index, date };
}

export function visibleActions(data: ProfileInsights) {
  return (data.action_breakdown ?? [])
    .filter((item) => item.current || item.previous)
    .sort((a, b) => b.current - a.current || b.previous - a.previous);
}

export function insightsSummary(data: ProfileInsights) {
  const top = visibleActions(data)[0];
  if (top?.current && data.actions) {
    const tips: Record<string, string> = {
      INVITED: "Check the role, location and application deadline before you respond.",
      MESSAGE_SENT: "Check your messages for questions about availability or experience.",
      CV_DOWNLOAD: "Check that your latest resume includes your most recent project and what you achieved.",
      SAVED:
        "Review your headline so recruiters returning to your profile can quickly identify your target role.",
      SHORTLISTED: "Review the job requirements and prepare an example for each key skill.",
      EMAIL_OPENED: "Check that your email address is current and review your inbox.",
      CALL_OPENED: "Check that the phone number on your profile is current.",
    };
    const headline =
      data.actions?.current === 1
        ? "One recruiter action was recorded."
        : insightLabels[top.action] +
          " accounted for " +
          top.current +
          " of " +
          data.actions?.current +
          " recruiter actions.";
    return headline + " " + (tips[top.action] ?? "");
  }
  if (data.views?.current && data.actions?.current === 0)
    return "Recruiters opened your profile, but no actions were recorded. Check that your resume shows a recent project and the result you achieved.";
  if (data.search?.current && data.views?.current === 0)
    return "Your profile appeared in search results without a recorded profile view. Make your target role and strongest skill clear in your headline.";
  if (data.search?.current === 0 && data.views?.current === 0)
    return "Check that your skills match the work you want to do. Include specific tools you used in a course, internship or project.";
  if (data.keywords?.length) {
    const match = data.keywords[0];
    return (
      "“" +
      match.keyword +
      "” matched " +
      match.count +
      " of your search appearances. Review your skills and locations if you want to target different roles."
    );
  }
  return "";
}

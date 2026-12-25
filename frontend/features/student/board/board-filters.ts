export const tabs = {
  ACTIVE: "Active",
  ACTION: "Action required",
  HIRED: "Hired",
  CLOSED: "Closed",
  ALL: "All",
} as const;
export type Tab = keyof typeof tabs;
export const tabKeys = Object.keys(tabs) as Tab[];
export const labels = {
  SUBMITTED: "Applied",
  VIEWED: "Viewed by employer",
  SHORTLISTED: "Shortlisted",
  INTERVIEW: "Interview",
  DECISION: "Awaiting decision",
  PENDING: "Confirm your hire",
  DISPUTED: "Hire disputed",
  HIRED: "Hired",
  REJECTED: "Not selected",
  WITHDRAWN: "Withdrawn",
  EXPIRED: "Closed without response",
};
export type Stage = keyof typeof labels;
const closed: Stage[] = ["REJECTED", "WITHDRAWN", "EXPIRED"];
export function stages(tab: Tab) {
  const all = Object.keys(labels) as Stage[];
  if (tab === "ALL") return all;
  if (tab === "CLOSED") return closed;
  if (tab === "HIRED" || tab === "ACTION") return [];
  return all.filter((key) => key !== "HIRED" && !closed.includes(key));
}
export const sorts = {
  updated: "Recently updated",
  newest: "Recently applied",
  oldest: "Oldest applied",
};
export const ranges = {
  "": "Any date",
  "7": "Last 7 days",
  "30": "Last 30 days",
  "90": "Last 90 days",
  custom: "Custom dates",
};
export type Filters = {
  tab: Tab;
  q: string;
  sort: keyof typeof sorts;
  status: Stage | "";
  company: string;
  range: keyof typeof ranges;
  start: string;
  end: string;
};
export const defaults: Filters = {
  tab: "ACTIVE",
  q: "",
  sort: "updated",
  status: "",
  company: "",
  range: "",
  start: "",
  end: "",
};
export function changeTab(f: Filters, tab: Tab): Filters {
  const reset = (f.tab === "HIRED") !== (tab === "HIRED");
  return {
    ...f,
    tab,
    status: "",
    ...(reset ? { range: "", start: "", end: "" } : {}),
  };
}
export function dateIssue(f: Filters) {
  if (f.range !== "custom") return "";
  for (const d of [f.start, f.end]) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(d) ||
      !Number.isFinite(Date.parse(d)) ||
      new Date(d).toISOString().slice(0, 10) !== d ||
      d.startsWith("0000") ||
      d === "9999-12-31"
    )
      return "Enter both dates in YYYY-MM-DD format.";
  }
  return f.start > f.end ? "End date must be on or after the start date." : "";
}
export function boardQuery(f: Filters, cursor?: string) {
  const p = new URLSearchParams({ tab: f.tab, sort: f.sort });
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.status) p.set("status", f.status);
  if (f.company) p.set("company", f.company);
  if (f.range === "custom") {
    p.set("start", f.start);
    p.set("end", f.end);
  } else if (f.range) p.set("days", f.range);
  if (cursor) p.set("cursor", cursor);
  return "/candidate/applications/board?" + p.toString();
}
export function chips(f: Filters): [keyof Filters, string][] {
  const list: [keyof Filters, string][] = [];
  if (f.q.trim()) list.push(["q", f.q.trim()]);
  if (f.status) list.push(["status", labels[f.status]]);
  if (f.company) list.push(["company", f.company]);
  if (f.range)
    list.push([
      "range",
      f.range === "custom" ? f.start + " – " + f.end : ranges[f.range],
    ]);
  return list;
}
export type BoardPage<T> = {
  items: T[];
  counts: Record<Tab, number>;
  companies: string[];
  total: number;
  next_cursor: string | null;
};
const neutral = ["#F1F3F6", "#42536B"],
  purple = ["#F1EAFB", "#5944AC"],
  amber = ["#FFF2D5", "#885000"];
const colors: Record<Stage, string[]> = {
  SUBMITTED: neutral,
  VIEWED: ["#E6F0FF", "#234E96"],
  SHORTLISTED: purple,
  INTERVIEW: ["#E8EBFF", "#393C98"],
  DECISION: amber,
  PENDING: ["#FFEACE", "#994000"],
  DISPUTED: amber,
  HIRED: ["#DFF5E9", "#12613D"],
  REJECTED: ["#F9E9EE", "#90354D"],
  WITHDRAWN: neutral,
  EXPIRED: neutral,
};
export function boardDate(value: string, time = false) {
  return (
    new Date(value).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      ...(time ? { hour: "numeric", minute: "2-digit" } : {}),
    }) + (time ? " IST" : "")
  );
}
// The API only records a start time. Keep a meeting accessible during its first hour.
export function meetingAvailable(time: string, now: number) {
  return Date.parse(time) + 3600000 > now;
}
export function statusFor(
  stage: Stage,
  hire: string,
  when: string | undefined,
  now: number,
) {
  const key =
    stage === "DECISION" && (hire === "PENDING" || hire === "DISPUTED")
      ? hire
      : stage;
  const interview = stage === "INTERVIEW";
  const join = interview && !!when && meetingAvailable(when, now);
  const label = interview
    ? !when
      ? "Interview pending"
      : join
        ? "Interview scheduled"
        : "Awaiting interview update"
    : labels[key];
  const hints: Record<Stage, string> = {
    SUBMITTED: "Your application was sent to the employer.",
    VIEWED: "The employer has opened your application.",
    SHORTLISTED: "You are on the employer’s shortlist.",
    INTERVIEW:
      join && when
        ? boardDate(when, true)
        : when
          ? "The scheduled time has passed. Check for an update from the employer."
          : "You are through to the interview stage. The time or invitation appears here.",
    DECISION: "The employer has not shared a final decision.",
    PENDING:
      "The employer reported hiring you. Confirm or dispute this update.",
    DISPUTED:
      "Your dispute is recorded. You can still confirm if the issue is resolved.",
    HIRED: "You and the employer have confirmed the hire.",
    REJECTED: "The employer did not select this application.",
    WITHDRAWN: "You withdrew this application.",
    EXPIRED: "This application closed after a period of inactivity.",
  };
  return {
    label,
    hint: hints[key],
    key,
    join,
    bg: colors[key][0],
    color: colors[key][1],
  };
}
export function eventTitle(kind: string, to: Stage) {
  if (kind === "INTERVIEW_SCHEDULED") return "Interview scheduled";
  if (kind === "HIRE_PROPOSED") return "Employer reported a hire";
  if (kind === "HIRE_DISPUTED") return "Hire disputed";
  return to === "INTERVIEW" ? "Moved to interview" : labels[to];
}

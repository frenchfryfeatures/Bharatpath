/** The words for where a learner stands. The status itself is the server's (`courses.domain.learner_status`). */

export type LearnerStatus = "NOT_STARTED" | "IN_PROGRESS" | "STALLED" | "INACTIVE" | "COMPLETED";

const LABELS: Record<LearnerStatus, string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  STALLED: "Stalled",
  INACTIVE: "Inactive",
  COMPLETED: "Completed",
};

export function statusLabel(status: LearnerStatus): string {
  return LABELS[status];
}

function dayCount(days: number): string {
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** `days` runs from the last activity, or from the purchase when there has been none. */
export function inactivityText(days: number, status: LearnerStatus): string {
  if (status === "COMPLETED") return "Finished";
  if (status === "NOT_STARTED") return `Never opened, bought ${days ? `${dayCount(days)} ago` : "today"}`;
  return days ? `Inactive ${dayCount(days)}` : "Active today";
}

/** Of the people who tried it; a dash when nobody has. */
export function passRate(passed: number, attempted: number): string {
  return attempted ? `${Math.round((100 * passed) / attempted)}%` : "–";
}

import { StatusBadge } from "@/components/ui/status-badge";
import { humanizeCode } from "@/lib/format/labels";

/** The admin console's badges, drawn by the one `StatusBadge` (2026-11-30). */
export function RiskBadge({ risk }: { risk: string }) {
  return <StatusBadge label={risk} tone={risk === "High" ? "danger" : risk === "Medium" ? "warning" : "muted"} />;
}

export function StateBadge({ state }: { state: string }) {
  const tone =
    state === "Active" || state === "Resolved"
      ? "success"
      : state === "Flagged" || state === "New"
        ? "danger"
        : state.includes("KYB")
          ? "info"
          : "warning";
  return <StatusBadge label={humanizeCode(state)} tone={tone} />;
}

import Link from "next/link";
import { ChevronRight, ListChecks, Plus, Search } from "lucide-react";

import { ChartCard } from "@/features/admin/analytics/charts";

const ACTIONS = [
  { label: "Post a job", href: "/employer/jobs/create", icon: Plus },
  {
    label: "Review applications",
    href: "/employer/applications",
    icon: ListChecks,
  },
  { label: "Search candidates", href: "/employer/candidates", icon: Search },
];

const ACTION =
  "flex h-11 items-center gap-2.5 rounded-lg border px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18181b]";
const PRIMARY = "border-[#18181b] bg-[#18181b] text-white hover:bg-[#2c2c31]";
const SECONDARY = "border-[#e7e7ea] bg-white text-[#18181b] hover:bg-[#f2f2f4]";

/** The three things an employer comes here to start. The first leads. */
export function QuickActions({
  className = "",
}: Readonly<{ className?: string }>) {
  return (
    <ChartCard title="Quick actions" className={className}>
      <nav aria-label="Quick actions" className="flex flex-col gap-2">
        {ACTIONS.map(({ label, href, icon: Icon }, index) => (
          <Link
            key={href}
            href={href}
            className={`${ACTION} ${index === 0 ? PRIMARY : SECONDARY}`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <ChevronRight
              className="h-4 w-4 shrink-0 opacity-60"
              aria-hidden="true"
            />
          </Link>
        ))}
      </nav>
    </ChartCard>
  );
}

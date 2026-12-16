import {
  ChartCard,
  EmptyChart,
  Funnel,
  StatRow,
} from "@/features/admin/analytics/charts";
import { formatCount } from "@/features/admin/analytics/format";
import type { EmployerDashboardApiResponse } from "@/types/employer/dashboard";

const STEPS = [
  ["applied", "Applied"],
  ["viewed", "Viewed"],
  ["shortlisted", "Shortlisted"],
  ["interview", "Interview"],
  ["decision", "Decision"],
  ["hired", "Hired"],
] as const;

export function HiringFunnel({
  funnel,
  byStage,
}: {
  readonly funnel: NonNullable<EmployerDashboardApiResponse["funnel"]>;
  readonly byStage: EmployerDashboardApiResponse["applications"]["by_stage"];
}) {
  return (
    <ChartCard
      title="Where applicants drop off"
      subtitle="How far each application has ever got, across all your jobs"
    >
      {funnel.applied === 0 ? (
        <EmptyChart text="No applications yet" />
      ) : (
        <>
          <Funnel
            stages={STEPS.map(([key, label]) => ({
              key,
              label,
              value: funnel[key],
            }))}
          />
          <div>
            <h4 className="mb-2 text-[13px] font-medium text-[#52525b]">
              Closed without a hire
            </h4>
            <StatRow
              items={[
                {
                  label: "Rejected by you",
                  value: formatCount(byStage.REJECTED),
                },
                {
                  label: "Withdrawn by candidate",
                  value: formatCount(byStage.WITHDRAWN),
                },
                {
                  label: "Expired unanswered",
                  value: formatCount(byStage.EXPIRED),
                  hint: "No action in time",
                  tone: byStage.EXPIRED > 0 ? "warn" : "default",
                },
              ]}
            />
          </div>
        </>
      )}
    </ChartCard>
  );
}

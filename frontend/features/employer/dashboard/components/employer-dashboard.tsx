"use client";

import { useRouter } from "next/navigation";

import { useAppDispatch } from "@/store/hooks";
import { setActiveTab } from "@/store/employer/settings";

import { useDashboard } from "../hooks/use-dashboard";
import { usePageHeader } from "@/components/layout/header-context";
import { Skeleton } from "@/components/common/loading";
import { RecentActivityList } from "@/components/common/dashboard/recent-activity";
import { EmployerErrorState } from "@/features/employer/components/employer-error-state";

import { ApplicationsChart } from "./applications-chart";
import { DashboardKpis } from "./dashboard-kpis";
import { HiringFunnel } from "./hiring-funnel";
import { JobPerformance } from "./job-performance";
import { NeedsAttention } from "./needs-attention";
import { QuickActions } from "./quick-actions";
import { UpcomingInterviews } from "./upcoming-interviews";

export function EmployerDashboard() {
  const router = useRouter();
  const dispatch = useAppDispatch();

  usePageHeader("Dashboard", "Your hiring at a glance");

  const {
    dashboard,
    activities,
    hasAccess,
    isLoading,
    isError,
    hasMoreActivities,
    isLoadingMoreActivities,
    loadMoreActivities,
    refetch,
  } = useDashboard();

  if (isLoading) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((tile) => (
            <Skeleton key={tile} height={116} radius={16} />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Skeleton height={300} radius={16} />
          <Skeleton height={300} radius={16} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {isError ? (
        <EmployerErrorState
          fallback="Some dashboard data could not be loaded. Please try again."
          onRetry={refetch}
        />
      ) : null}

      {!hasAccess ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#e7e7ea] bg-white p-5">
          <p className="min-w-0 flex-1 text-[13.5px] text-[#52525b]">
            <strong className="font-semibold text-[#18181b]">
              Choose a plan to start hiring.
            </strong>{" "}
            Posting jobs, searching candidates and reviewing applications need
            an active plan.
          </p>
          <button
            type="button"
            onClick={() => {
              dispatch(setActiveTab("subscription"));
              router.push("/employer/settings");
            }}
            className="inline-flex h-9 cursor-pointer items-center whitespace-nowrap rounded-md border border-[#18181b] bg-[#18181b] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#2c2c31] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18181b]"
          >
            View plans
          </button>
        </div>
      ) : (
        <>
          {dashboard ? (
            <>
              <DashboardKpis dashboard={dashboard} />

              <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                <ApplicationsChart days={dashboard.applications_per_day} />
                <NeedsAttention dashboard={dashboard} />
              </div>

              {/* On a phone the buttons follow "Needs your attention"; on a
                  wide screen they head the right-hand column, under it. */}
              <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr]">
                <QuickActions className="xl:col-start-2 xl:row-start-1" />

                <div className="flex min-w-0 flex-col gap-4 xl:col-start-1 xl:row-span-2 xl:row-start-1">
                  {dashboard.funnel ? (
                    <HiringFunnel
                      funnel={dashboard.funnel}
                      byStage={dashboard.applications.by_stage}
                    />
                  ) : null}
                  <JobPerformance
                    jobs={dashboard.jobs}
                    topJobs={dashboard.top_jobs}
                  />
                </div>

                <div className="flex min-w-0 flex-col gap-4 xl:col-start-2 xl:row-start-2">
                  <UpcomingInterviews
                    interviews={dashboard.upcoming_interviews}
                  />
                  <RecentActivityList
                    activities={activities}
                    hasMore={hasMoreActivities}
                    isLoadingMore={isLoadingMoreActivities}
                    onLoadMore={loadMoreActivities}
                  />
                </div>
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}

"use client";

import { useMemo } from "react";

import { useGetEmployerSubscriptionQuery } from "@/store/employer/billing";
import {
  useGetEmployerDashboardActivityInfiniteQuery,
  useGetEmployerDashboardQuery,
} from "@/store/employer/dashboard";

import type {
  EmployerDashboardActivityItemApiResponse,
  EmployerDashboardApplicationStage,
} from "@/types/employer/dashboard";
import type { EmployerDashboardActivity } from "../types";

/** How many of the busiest jobs the dashboard's table lists. */
const JOBS_SHOWN = 8;

const STAGE_LABELS: Record<
  EmployerDashboardApplicationStage,
  string
> = {
  SUBMITTED: "submitted",
  VIEWED: "viewed",
  SHORTLISTED: "shortlisted",
  INTERVIEW: "interview",
  DECISION: "decision",
  HIRED: "hired",
  REJECTED: "rejected",
  WITHDRAWN: "withdrawn",
  EXPIRED: "expired",
};

function formatActivityTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Time unavailable";
  }

  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function toActivity(
  activity: EmployerDashboardActivityItemApiResponse,
): EmployerDashboardActivity {
  const job = activity.job_title ?? "a job";
  const href = `/employer/applications?jobId=${activity.job_id}`;

  if (activity.kind === "INTERVIEW_SCHEDULED") {
    return {
      id: activity.id,
      text: `Interview scheduled for ${job}`,
      time: formatActivityTime(activity.occurred_at),
      type: "upload",
      href,
    };
  }

  if (activity.kind === "HIRE_PROPOSED") {
    return {
      id: activity.id,
      text: `Hire proposed for ${job}`,
      time: formatActivityTime(activity.occurred_at),
      type: "hire",
      href,
    };
  }

  if (activity.kind === "HIRE_DISPUTED") {
    return {
      id: activity.id,
      text: `Hire disputed for ${job}`,
      time: formatActivityTime(activity.occurred_at),
      type: "hire",
      href,
    };
  }

  if (activity.to_stage === "SUBMITTED") {
    return {
      id: activity.id,
      text: `New application received for ${job}`,
      time: formatActivityTime(activity.occurred_at),
      type: "link",
      href,
    };
  }

  if (activity.to_stage === "HIRED") {
    return {
      id: activity.id,
      text: `Hire confirmed for ${job}`,
      time: formatActivityTime(activity.occurred_at),
      type: "hire",
      href,
    };
  }

  return {
    id: activity.id,
    text: `Application moved to ${STAGE_LABELS[activity.to_stage]} for ${job}`,
    time: formatActivityTime(activity.occurred_at),
    type: "upload",
    href,
  };
}

export function useDashboard() {
  const subscriptionQuery = useGetEmployerSubscriptionQuery();
  const hasAccess = subscriptionQuery.data?.has_access ?? false;
  const dashboardQuery = useGetEmployerDashboardQuery(
    { topJobs: JOBS_SHOWN },
    { skip: !hasAccess, refetchOnMountOrArgChange: true },
  );
  const activityQuery = useGetEmployerDashboardActivityInfiniteQuery(
    { limit: 10 },
    { skip: !hasAccess },
  );
  const activities = useMemo(
    () =>
      activityQuery.data?.pages.flatMap((page) => page.items).map(toActivity) ??
      [],
    [activityQuery.data],
  );

  return {
    dashboard: dashboardQuery.data,
    activities,
    hasAccess,
    isLoading:
      subscriptionQuery.isLoading ||
      (hasAccess &&
        (dashboardQuery.isLoading || activityQuery.isLoading)),
    isError:
      subscriptionQuery.isError ||
      (hasAccess &&
        (dashboardQuery.isError || activityQuery.isError)),
    hasMoreActivities: Boolean(activityQuery.hasNextPage),
    isLoadingMoreActivities: activityQuery.isFetchingNextPage,
    loadMoreActivities: () => {
      if (
        activityQuery.hasNextPage &&
        !activityQuery.isFetchingNextPage
      ) {
        void activityQuery.fetchNextPage();
      }
    },
    refetch: () => {
      void subscriptionQuery.refetch();
      if (hasAccess) {
        void dashboardQuery.refetch();
        void activityQuery.refetch();
      }
    },
  };
}

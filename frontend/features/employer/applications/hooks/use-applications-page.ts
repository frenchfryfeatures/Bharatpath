"use client";

import { usePageSearch } from "@/lib/hooks/use-page-search";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { useCursorLoadMore } from "@/lib/pagination/use-cursor-load-more";
import {
  useAppDispatch,
  useAppSelector,
} from "@/store/hooks";

import {
  selectFilteredEmployerApplications,
  selectEmployerApplications,
  selectOpenApplication,
  setApplicationJobFilter,
  openApplication,
  closeApplication,
  moveApplicationStage,
  setMeetingLink,
  replaceApplications,
  appendApplications,
  replaceApplication,
  useLazyGetEmployerApplicationsQuery,
  useLazyGetEmployerApplicationQuery,
  useMoveEmployerApplicationMutation,
  useProposeEmployerHireMutation,
} from "@/store/employer/applications";
import { useGetEmployerJobQuery, useLazyGetEmployerJobsQuery } from "@/store/employer/jobs";
import type {
  ApplicationColumnDefinition,
  EmployerApplication,
} from "../types";

import { canMoveApplicationStage } from "../transitions";
import { forgetAddressedApplication, useOpenFromAddress } from "./use-open-from-address";
import { apiStageFor, parseStageFilter } from "../stage-filter";
import type { ApplicationsView } from "../view-preference";
import { useGetEmployerDashboardQuery } from "@/store/employer/dashboard";
import { baseApi } from "@/store/api/base-api";

const APPLICATIONS_PAGE_SIZE = 50;
const JOB_OPTIONS_PAGE_SIZE = 10;

interface ApplicationBatch {
  items: EmployerApplication[];
  nextCursor: string | null;
}

export function useApplicationsPage(view: ApplicationsView) {
  const dispatch = useAppDispatch();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const handleRefresh = useCallback(() => setRefreshVersion((value) => value + 1), []);
  const [stageErrorToast, setStageErrorToast] = useState<number | null>(null);
  const stageErrorToastId = useRef(0);
  const showStageError = useCallback(() => {
    setStageErrorToast(++stageErrorToastId.current);
  }, []);
  const dismissStageError = useCallback(() => setStageErrorToast(null), []);

  useEffect(() => {
    if (stageErrorToast === null) return;
    const timeout = window.setTimeout(dismissStageError, 4_000);
    return () => window.clearTimeout(timeout);
  }, [stageErrorToast, dismissStageError]);
  const searchParams = useSearchParams();
  const jobIdParam = searchParams.get("jobId");
  // `?stage=` comes from a job's counts: Grid and List open filtered to it,
  // the board brings that column into view.
  const stageParam = searchParams.get("stage");
  const addressKey = `${jobIdParam ?? ""}|${stageParam ?? ""}`;
  const [pickedStage, setPickedStage] = useState<{
    key: string;
    value: string;
  } | null>(null);
  const stageFilter =
    pickedStage && pickedStage.key === addressKey
      ? pickedStage.value
      : parseStageFilter(stageParam);
  // The board needs every stage at once.
  const apiStage = view === "board" ? undefined : apiStageFor(stageFilter);
  const [loadApplications, applicationsState] =
    useLazyGetEmployerApplicationsQuery();
  const [loadApplication] =
    useLazyGetEmployerApplicationQuery();
  const [moveApplication, moveState] =
    useMoveEmployerApplicationMutation();
  const [proposeHire, proposeState] =
    useProposeEmployerHireMutation();
  // A `?jobId=` arriving from the jobs pages selects that job, until another
  // is picked here. Worked out while rendering, so the first request is already
  // for the right job.
  const [pickedJob, setPickedJob] = useState<{
    param: string | null;
    value: string;
  } | null>(null);
  const jobFilter =
    pickedJob && pickedJob.param === jobIdParam
      ? pickedJob.value
      : (jobIdParam ?? "all");
  useEffect(() => {
    dispatch(setApplicationJobFilter(jobFilter));
  }, [jobFilter, dispatch]);

  const selectedJobId = jobFilter === "all" ? undefined : jobFilter;
  const [jobSearch, setJobSearch] = usePageSearch();
  const [jobMenuOpen, setJobMenuOpen] = useState(false);
  const typedJobSearch = jobSearch.trim();
  const debouncedJobSearch = useDebouncedSearch(jobSearch);
  const [loadJobs, jobsSearchState] = useLazyGetEmployerJobsQuery();
  const jobOptionPages = useCursorLoadMore(
    useCallback(
      async (cursor: string | undefined) => {
        const page = await loadJobs({
          q: debouncedJobSearch || undefined,
          cursor,
          limit: JOB_OPTIONS_PAGE_SIZE,
        }).unwrap();
        return {
          items: page.items,
          nextCursor: page.nextCursor,
        };
      },
      [debouncedJobSearch, loadJobs],
    ),
    [debouncedJobSearch],
    jobMenuOpen,
  );

  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const requestGenerationRef = useRef(0);

  const applications = useAppSelector(
    selectFilteredEmployerApplications,
  );
  const allApplications = useAppSelector(
    selectEmployerApplications,
  );

  // The focused job's title comes from the job itself, not from whichever
  // applications or dropdown page happen to be loaded yet.
  const selectedJobQuery = useGetEmployerJobQuery(selectedJobId ?? "", {
    skip: !selectedJobId,
    refetchOnMountOrArgChange: true,
  });
  // Counts by stage across every page: the job's own, or the organisation's
  // (the sidebar already asks for the dashboard with these arguments).
  const dashboardQuery = useGetEmployerDashboardQuery(
    { topJobs: 3 },
    { skip: Boolean(selectedJobId) },
  );
  const stageCounts = selectedJobId
    ? selectedJobQuery.currentData?.application_counts
    : dashboardQuery.data?.applications;
  const selectedJobTitle = selectedJobId
    ? selectedJobQuery.data?.title ??
      jobOptionPages.items.find((job) => job.id === selectedJobId)?.title ??
      null
    : null;
  const isSelectedJobTitleLoading =
    Boolean(selectedJobId) &&
    !selectedJobTitle &&
    (selectedJobQuery.isLoading || selectedJobQuery.isFetching);

  const jobOptions = useMemo(() => {
    const jobs = new Map<string, string>();

    if (selectedJobId) {
      jobs.set(
        selectedJobId,
        selectedJobTitle ??
          (isSelectedJobTitleLoading ? "Loading job…" : "Selected job"),
      );
    }

    for (const job of jobOptionPages.items) {
      jobs.set(job.id, job.title);
    }

    return [
      { value: "all", label: "All jobs" },
      ...Array.from(jobs, ([value, label]) => ({ value, label })),
    ];
  }, [
    isSelectedJobTitleLoading,
    jobOptionPages.items,
    selectedJobId,
    selectedJobTitle,
  ]);

  const loadApplicationBatch = useCallback(
    async (cursor?: string): Promise<ApplicationBatch> => {
      // One job is asked for by name: filtering the organisation's first
      // page here would miss that job's applications on later pages.
      return loadApplications({
        jobId: selectedJobId,
        stage: apiStage,
        cursor,
        limit: APPLICATIONS_PAGE_SIZE,
      }).unwrap();
    },
    [loadApplications, selectedJobId, apiStage],
  );

  useEffect(() => {
    const generation = requestGenerationRef.current + 1;
    requestGenerationRef.current = generation;
    loadingMoreRef.current = false;
    let active = true;

    void (async () => {
      setNextCursor(null);
      setIsLoadingMore(false);
      setIsInitialLoading(true);
      dispatch(replaceApplications([]));

      const batch = await loadApplicationBatch();

      if (active && requestGenerationRef.current === generation) {
        dispatch(replaceApplications(batch.items));
        setNextCursor(batch.nextCursor);
      }
    })()
      .catch(() => undefined)
      .finally(() => {
        if (active && requestGenerationRef.current === generation) {
          setIsInitialLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [
    dispatch,
    loadApplicationBatch,
    refreshVersion,
  ]);

  const handleLoadMore = useCallback(async () => {
    if (!nextCursor || loadingMoreRef.current) {
      return;
    }

    const generation = requestGenerationRef.current;
    loadingMoreRef.current = true;
    setIsLoadingMore(true);

    try {
      const batch = await loadApplicationBatch(nextCursor);

      if (requestGenerationRef.current !== generation) {
        return;
      }

      dispatch(appendApplications(batch.items));
      setNextCursor(batch.nextCursor);
    } catch {
      // The RTK Query error is exposed by the hook and rendered by the page.
    } finally {
      if (requestGenerationRef.current === generation) {
        loadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [
    dispatch,
    loadApplicationBatch,
    nextCursor,
  ]);

  const isLoading =
    isInitialLoading ||
    (applications.length === 0 &&
      applicationsState.isUninitialized);

  /*
   * ============================================================
   * APPLICATIONS
   * ============================================================
   */

  /*
   * ============================================================
   * JOB FILTER
   * ============================================================
   */

  /*
   * ============================================================
   * CURRENTLY OPEN APPLICATION
   * ============================================================
   *
   * This is used internally by the handlers below.
   */

  const selectedApplicationFromStore = useAppSelector(selectOpenApplication);
  const selectedApplication = useMemo(
    () =>
      applications.find(
        (application) => application.id === selectedApplicationFromStore?.id,
      ) ?? selectedApplicationFromStore,
    [applications, selectedApplicationFromStore],
  );

  /*
   * ============================================================
   * JOB FILTER
   * ============================================================
   */

  const handleJobFilterChange = useCallback(
    (value: string) => {
      setPickedJob({ param: jobIdParam, value });
    },
    [jobIdParam],
  );
  const handleJobSearchChange = useCallback((value: string) => {
    setJobSearch(value);
  }, [setJobSearch]);
  const handleJobMenuOpenChange = useCallback((open: boolean) => {
    setJobMenuOpen(open);
  }, []);

  /*
   * ============================================================
   * OPEN APPLICATION
   * ============================================================
   */

  const handleOpenApplication = useCallback(
    (id: string) => {
      const wasUnopened = applications.some(
        (item) => item.id === id && item.stage === 0,
      );
      dispatch(openApplication(id));
      void loadApplication(id)
        .unwrap()
        .then((application) => {
          dispatch(replaceApplication(application));
          // Opening one records it as Viewed, so the counts have moved.
          if (wasUnopened && application.stage !== 0) {
            dispatch(
              baseApi.util.invalidateTags([
                { type: "Application", id: "EMPLOYER_LIST" },
              ]),
            );
          }
        })
        .catch(() => undefined);
    },
    [applications, dispatch, loadApplication],
  );
  useOpenFromAddress({ ready: !isLoading, open: handleOpenApplication });

  /*
   * ============================================================
   * CLOSE APPLICATION
   * ============================================================
   */

  const handleCloseApplication =
    useCallback(() => {
      dispatch(closeApplication());
      forgetAddressedApplication();
    }, [dispatch]);

  /*
   * ============================================================
   * MOVE APPLICATION STAGE
   * ============================================================
   */

  const handleMoveStage = useCallback(
    (
      stage: Parameters<
        typeof moveApplicationStage
      >[0]["stage"],
    ) => {
      if (!selectedApplication) {
        return;
      }
      if (!canMoveApplicationStage(selectedApplication, stage)) {
        showStageError();
        return;
      }

      const apiStage = {
        1: "VIEWED",
        2: "SHORTLISTED",
        3: "INTERVIEW",
        4: "DECISION",
      } as const;
      const target = apiStage[stage as keyof typeof apiStage];

      if (!target) {
        showStageError();
        return;
      }

      void moveApplication({
        applicationId: selectedApplication.id,
        stage: target,
      })
        .unwrap()
        .then((application) => {
          dispatch(replaceApplication(application));
        })
        .catch(showStageError);
    },
    [dispatch, moveApplication, selectedApplication, showStageError],
  );

  const handleRejectApplication = useCallback(() => {
    if (!selectedApplication || selectedApplication.outcome !== null) {
      return;
    }

    void moveApplication({
      applicationId: selectedApplication.id,
      stage: "REJECTED",
    })
      .unwrap()
      .then((application) => {
        dispatch(replaceApplication(application));
      })
      .catch(showStageError);
  }, [dispatch, moveApplication, selectedApplication, showStageError]);

  const handleMoveToColumn = useCallback(
    (applicationId: string, column: ApplicationColumnDefinition) => {
      const application = applications.find(
        (item) => item.id === applicationId,
      );

      if (!application) {
        return;
      }

      // Dropping back into the same column is not a stage change.
      if (application.stage === column.stage &&
        (column.outcome === undefined || application.outcome === column.outcome)) {
        return;
      }

      if (application.outcome !== null) {
        showStageError();
        return;
      }

      if (
        column.outcome !== "rejected" &&
        (column.outcome !== undefined && column.outcome !== null ||
          !canMoveApplicationStage(application, column.stage))
      ) {
        showStageError();
        return;
      }

      let target:
        | "VIEWED"
        | "SHORTLISTED"
        | "INTERVIEW"
        | "DECISION"
        | "REJECTED"
        | undefined;

      if (column.outcome === "rejected") {
        target = "REJECTED";
      } else if (column.stage === 1) {
        target = "VIEWED";
      } else if (column.stage === 2) {
        target = "SHORTLISTED";
      } else if (column.stage === 3) {
        target = "INTERVIEW";
      } else if (column.stage === 4 && column.outcome === null) {
        target = "DECISION";
      }

      if (!target) {
        showStageError();
        return;
      }

      void moveApplication({ applicationId, stage: target })
        .unwrap()
        .then((updatedApplication) => {
          dispatch(replaceApplication(updatedApplication));
        })
        .catch(showStageError);
    },
    [applications, dispatch, moveApplication, showStageError],
  );

  /*
   * ============================================================
   * MEETING LINK
   * ============================================================
   */

  const handleMeetingLinkChange =
    useCallback(
      (meetingLink: string) => {
        if (!selectedApplication) {
          return;
        }

        dispatch(
          setMeetingLink({
            applicationId:
              selectedApplication.id,
            meetingLink,
          }),
        );
      },
      [dispatch, selectedApplication],
    );

  /*
   * ============================================================
   * CONFIRM HIRE
   * ============================================================
   */

  const handleConfirmHire =
    useCallback(() => {
      if (!selectedApplication) {
        return;
      }

      void proposeHire(selectedApplication.id)
        .unwrap()
        .then((application) => {
          dispatch(replaceApplication(application));
        })
        .catch(() => undefined);
    }, [dispatch, proposeHire, selectedApplication]);

  /*
   * ============================================================
   * RETURN PAGE DATA + HANDLERS
   * ============================================================
   */

  return {
    refreshVersion,
    handleRefresh,
    stageErrorToast,
    dismissStageError,
    applications,
    // Only while the job from the address is still the one selected.
    focusStage:
      jobFilter === (jobIdParam ?? "all") ? stageParam : null,
    stageFilter,
    stageCounts,
    handleStageFilterChange: (value: string) =>
      setPickedStage({ key: addressKey, value }),
    loadedApplicationCount: allApplications.length,
    pageSize: APPLICATIONS_PAGE_SIZE,
    isLoading,
    isLoadingMore,
    jobFilter,
    jobSearch,
    jobOptions,
    isSearchingJobs:
      jobMenuOpen &&
      (jobOptionPages.isLoading ||
        typedJobSearch !== debouncedJobSearch),
    isLoadingMoreJobOptions: jobOptionPages.isLoadingMore,
    jobOptionsHaveMore: jobOptionPages.hasMore,
    selectedJobTitle,
    hasNextPage: nextCursor !== null,
    selectedApplication,
    isSelectedJobTitleLoading,
    error:
      applicationsState.error ??
      jobOptionPages.error ??
      jobsSearchState.error ??
      moveState.error ??
      proposeState.error,

    handleJobFilterChange,
    handleJobSearchChange,
    handleJobMenuOpenChange,
    handleLoadMoreJobOptions: jobOptionPages.loadMore,
    handleLoadMore,
    handleOpenApplication,
    handleCloseApplication,
    handleMoveStage,
    handleRejectApplication,
    handleMoveToColumn,
    handleMeetingLinkChange,
    handleConfirmHire,
  };
}

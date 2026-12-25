"use client";

import { AlertCircle, X } from "lucide-react";

import {
  ApplicationPipeline,
  ApplicationFilter,
  ApplicationDrawer,
  ApplicationsPipelineSkeleton,
} from "@/features/employer/applications";
import { useConfirmDialog } from "@/features/employer/components/use-confirm-dialog";
import { EmployerErrorState } from "@/features/employer/components/employer-error-state";
import { usePageHeader } from "@/components/layout/header-context";

import { useApplicationsPage } from "../hooks/use-applications-page";
import { APPLICATION_COLUMNS, matchesColumn } from "../data";
import { useApplicationsView } from "../view-preference";
import { ApplicationsBrowse } from "./applications-browse";
import { ViewSwitcher } from "./view-switcher";

export function ApplicationsPageContent() {
  const [view, setView] = useApplicationsView();
  const {
    refreshVersion,
    stageErrorToast,
    dismissStageError,
    applications,
    focusStage,
    stageFilter,
    stageCounts,
    handleStageFilterChange,
    loadedApplicationCount,
    pageSize,
    isLoading,
    isLoadingMore,
    jobFilter,
    jobSearch,
    jobOptions,
    isSearchingJobs,
    isLoadingMoreJobOptions,
    jobOptionsHaveMore,
    hasNextPage,
    selectedApplication,
    error,

    handleJobFilterChange,
    handleJobSearchChange,
    handleJobMenuOpenChange,
    handleLoadMoreJobOptions,
    handleLoadMore,
    handleOpenApplication,
    handleCloseApplication,
    handleMoveStage,
    handleMoveToColumn,
    handleMeetingLinkChange,
    handleConfirmHire,
    handleRejectApplication,
  } = useApplicationsPage(view);
  const { confirm, dialog } = useConfirmDialog();
  const jobId = jobFilter === "all" ? undefined : jobFilter;
  // Grid and List show one stage; an application moved out of it stays loaded
  // for its open drawer but is not counted as one of that stage's.
  const stageColumn =
    view === "board"
      ? undefined
      : APPLICATION_COLUMNS.find((column) => column.id === stageFilter);
  const shownInStage = stageColumn
    ? applications.filter((application) =>
        matchesColumn(application, stageColumn),
      ).length
    : undefined;

  // Rejecting (a drop on the Rejected column) and marking a hire involve the
  // candidate and cannot be taken back, so each is confirmed first.
  const handleDropWithConfirm: typeof handleMoveToColumn = (
    applicationId,
    column,
  ) => {
    if (column.outcome !== "rejected") {
      handleMoveToColumn(applicationId, column);
      return;
    }

    confirm({
      title: "Reject this application?",
      description:
        "The candidate will be told their application was not taken forward. This cannot be undone.",
      confirmLabel: "Reject application",
      tone: "danger",
      onConfirm: () => handleMoveToColumn(applicationId, column),
    });
  };

  const askConfirmHire = () =>
    confirm({
      title: "Mark this candidate as hired?",
      description:
        "This confirms the hire from your side. The candidate then confirms separately before it counts as a billable hire.",
      confirmLabel: "Mark as hired",
      onConfirm: handleConfirmHire,
    });

  const askReject = () =>
    confirm({
      title: "Reject this application?",
      description:
        "The candidate will be told their application was not taken forward. This cannot be undone.",
      confirmLabel: "Reject application",
      tone: "danger",
      onConfirm: handleRejectApplication,
    });

  usePageHeader(
    "Applications",
    "Track applicants through your hiring pipeline",
  );

  return (
    <div
      className="
        flex
        h-full
        min-h-0
        flex-col
        bg-[#f8f9fb]
        p-4
      "
    >
      {/* =====================================================
          FILTER
      ====================================================== */}

      <div
        className="
          shrink-0
          bg-[#f8f9fb]
          pb-4
        "
      >
        <ApplicationFilter
          value={jobFilter}
          total={shownInStage ?? applications.length}
          loadedTotal={shownInStage ?? loadedApplicationCount}
          pageSize={pageSize}
          hasNextPage={hasNextPage}
          isLoadingMore={isLoadingMore}
          options={jobOptions}
          search={jobSearch}
          isSearching={isSearchingJobs}
          isLoadingMoreJobOptions={isLoadingMoreJobOptions}
          jobOptionsHaveMore={jobOptionsHaveMore}
          onChange={handleJobFilterChange}
          onSearchChange={handleJobSearchChange}
          onJobMenuOpenChange={handleJobMenuOpenChange}
          onLoadMoreJobOptions={handleLoadMoreJobOptions}
          onLoadMore={handleLoadMore}
          stageLabel={stageColumn?.label.toLowerCase()}
          showStatus={
            !isLoading &&
            (view === "board" ||
              (stageFilter !== "invited" && stageFilter !== "declined"))
          }
        >
          <ViewSwitcher value={view} onChange={setView} />
        </ApplicationFilter>

        {error ? (
          <EmployerErrorState
            variant="inline"
            error={error}
            fallback="Something went wrong with that action. Please try again."
            className="mt-3"
          />
        ) : null}
      </div>

      {/* =====================================================
          GRID, LIST OR PIPELINE
      ====================================================== */}

      <div
        className="
          min-h-0
          flex-1
          overflow-hidden
        "
      >
        {view !== "board" ? (
          <ApplicationsBrowse
            key={refreshVersion}
            view={view}
            applications={applications}
            stage={stageFilter}
            onStageChange={handleStageFilterChange}
            counts={stageCounts}
            jobId={jobId}
            isLoading={isLoading}
            hasNextPage={hasNextPage}
            isLoadingMore={isLoadingMore}
            onLoadMore={handleLoadMore}
            onApplicationClick={handleOpenApplication}
          />
        ) : isLoading ? (
          <ApplicationsPipelineSkeleton />
        ) : (
          <ApplicationPipeline
            key={refreshVersion}
            jobId={jobId}
            focusStage={focusStage}
            applications={applications}
            loadedApplicationCount={loadedApplicationCount}
            hasNextPage={hasNextPage}
            isLoadingMore={isLoadingMore}
            onLoadMore={handleLoadMore}
            onApplicationClick={
              handleOpenApplication
            }
            onApplicationDrop={handleDropWithConfirm}
          />
        )}
      </div>

      {/* =====================================================
          APPLICATION DRAWER
      ====================================================== */}

      <ApplicationDrawer
        application={selectedApplication}
        onClose={handleCloseApplication}
        onMoveStage={handleMoveStage}
        onMeetingLinkChange={
          handleMeetingLinkChange
        }
        onConfirmHire={askConfirmHire}
        onReject={askReject}
        onChanged={() => {
          if (selectedApplication) handleOpenApplication(selectedApplication.id);
        }}
      />

      {dialog}
      {stageErrorToast !== null ? (
        <div
          role="alert"
          aria-atomic="true"
          className="fixed bottom-5 right-5 z-100 flex max-w-sm items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800 shadow-lg"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 font-semibold">This task cannot be performed.</span>
          <button
            type="button"
            onClick={dismissStageError}
            aria-label="Dismiss message"
            className="grid h-7 w-7 place-items-center rounded-md hover:bg-red-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

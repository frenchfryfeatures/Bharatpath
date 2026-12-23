"use client";

import { usePageSearch } from "@/lib/hooks/use-page-search";
import { useRouter } from "next/navigation";
import { usePageHeader } from "@/components/layout/header-context";
import { EmployerErrorState } from "@/features/employer/components/employer-error-state";

import { JobsTable } from "./jobs-table";
import { JobsToolbar } from "./jobs-toolbar";
import {
    useGetEmployerJobsQuery,
    useGetEmployerJobLocationsQuery,
    resetJobsFilters,
    selectJobsApplicantsFilter,
    selectJobsLocationFilter,
    selectJobsSort,
    selectJobsStatusFilter,
    setJobsApplicantsFilter,
    setJobsLocationFilter,
    setJobsSort,
    setJobsStatusFilter,
} from "@/store/employer/jobs";
import type { JobsSort, JobsStatusFilter } from "@/store/employer/jobs";
import type { EmployerJobsQuery } from "@/store/employer/jobs/jobs.api";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { givesWay } from "@/lib/api/error-message";
import { useCursorPagination } from "@/lib/pagination/use-cursor-pagination";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import type { ApiJobStatus, EmployerJob } from "../types";

const DEFAULT_PAGE_SIZE = 10;
const EMPTY_JOBS: EmployerJob[] = [];
const EMPTY_LOCATIONS: string[] = [];
const DEFAULT_SORT: JobsSort = "created_desc";
const STATUS_TO_API: Record<Exclude<JobsStatusFilter, "all">, ApiJobStatus> = {
    live: "PUBLISHED",
    draft: "DRAFT",
    paused: "PAUSED",
    closed: "CLOSED",
};

export function JobsPage() {
    const router = useRouter();
    const dispatch = useAppDispatch();

    /*
     * IMPORTANT:
     * The global PortalHeader is responsible for rendering:
     *
     * Jobs
     * Manage job postings and track how each one is performing
     *
     * Therefore there must NOT be another Jobs header inside this page.
     */
    usePageHeader(
        "Jobs",
        "Manage job postings and track how each one is performing"
    );

    const [search, setSearch] = usePageSearch();
    const statusFilter = useAppSelector(selectJobsStatusFilter);
    const location = useAppSelector(selectJobsLocationFilter);
    const applicants = useAppSelector(selectJobsApplicantsFilter);
    const sort = useAppSelector(selectJobsSort);
    const debouncedSearch = useDebouncedSearch(search);

    const [sortBy, order] = sort.split("_") as [
        NonNullable<EmployerJobsQuery["sort"]>,
        NonNullable<EmployerJobsQuery["order"]>,
    ];
    const pagination = useCursorPagination(
        [debouncedSearch, statusFilter, location, applicants, sort],
        DEFAULT_PAGE_SIZE,
    );
    const {
        currentData,
        isFetching,
        error,
    } = useGetEmployerJobsQuery(
        {
            status:
                statusFilter === "all"
                    ? undefined
                    : STATUS_TO_API[statusFilter],
            q: debouncedSearch || undefined,
            location: location || undefined,
            hasApplicants:
                applicants === "all" ? undefined : applicants === "with",
            sort: sortBy,
            order,
            cursor: pagination.cursor,
            limit: pagination.pageSize,
        },
        { refetchOnMountOrArgChange: true },
    );
    const { data: locations = EMPTY_LOCATIONS } =
        useGetEmployerJobLocationsQuery(undefined, {
            refetchOnMountOrArgChange: true,
        });
    const employerJobs = currentData?.items ?? EMPTY_JOBS;
    const nextCursor = currentData?.nextCursor ?? null;

    const filtered =
        Boolean(search.trim()) ||
        statusFilter !== "all" ||
        Boolean(location) ||
        applicants !== "all";
    const isBusy = isFetching && !currentData;
    const isEmpty =
        !isBusy && pagination.currentPage === 1 && employerJobs.length === 0;

    function handleClear() {
        setSearch("");
        dispatch(resetJobsFilters());
    }

    function handleViewApplicants(job: EmployerJob) {
        router.push(
            `/employer/applications?jobId=${job.id}`
        );
    }

    function handleViewJob(job: EmployerJob) {
        router.push(
            `/employer/jobs/${job.id}`
        );
    }

    function handleEditJob(job: EmployerJob) {
        router.push(
            `/employer/jobs/${job.id}/edit`
        );
    }

    return (
        <main className="min-h-full bg-[#f7f8fa]">
            <section
                className="
          overflow-hidden
          rounded-[12px]
          border
          border-[#e5e8ed]
          bg-white
          shadow-[0_2px_8px_rgba(19,26,38,0.02)]
        "
            >
                <JobsToolbar
                    search={search}
                    status={statusFilter}
                    location={location}
                    locations={locations}
                    applicants={applicants}
                    sort={sort}
                    canClear={filtered || sort !== DEFAULT_SORT}
                    onSearchChange={setSearch}
                    onStatusChange={(value) => dispatch(setJobsStatusFilter(value))}
                    onLocationChange={(value) => dispatch(setJobsLocationFilter(value))}
                    onApplicantsChange={(value) => dispatch(setJobsApplicantsFilter(value))}
                    onSortChange={(value) => dispatch(setJobsSort(value))}
                    onClear={handleClear}
                />

                {givesWay({ currentData, error }) ? (
                    <div className="px-5 py-14">
                        <EmployerErrorState
                            variant="block"
                            error={error}
                            title="Couldn't load jobs"
                            fallback="Something went wrong while fetching your job postings."
                        />
                    </div>
                ) : isEmpty ? (
                    <div role="status" className="px-5 py-14 text-center">
                        <p className="text-[14px] font-semibold text-[#303747]">
                            {filtered ? "No jobs match" : "No jobs yet"}
                        </p>
                        <p className="mt-1 text-[12px] text-[#777f90]">
                            {filtered
                                ? "Try a different search or filter."
                                : "Your job postings will appear here."}
                        </p>
                        {filtered ? (
                            <button
                                type="button"
                                onClick={handleClear}
                                className="mt-4 cursor-pointer rounded-[9px] border border-[#e1e5ea] bg-white px-4 py-2 text-[12px] font-semibold text-[#151b2b] hover:bg-[#f7f8fa]"
                            >
                                Clear all filters
                            </button>
                        ) : null}
                    </div>
                ) : (
                    <JobsTable
                        jobs={employerJobs}
                        currentPage={pagination.currentPage}
                        pageSize={pagination.pageSize}
                        hasNextPage={Boolean(nextCursor)}
                        isLoading={isBusy}
                        onNextPage={() => pagination.goToNextPage(nextCursor)}
                        onPreviousPage={pagination.goToPreviousPage}
                        onPageSizeChange={pagination.setPageSize}
                        onViewApplicants={handleViewApplicants}
                        onViewJob={handleViewJob}
                        onEditJob={handleEditJob}
                    />
                )}
            </section>
        </main>
    );
}

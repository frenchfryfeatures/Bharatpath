"use client";

import { RankedCard } from "@/features/student/jobs/ranked-card";
import { usePageSearch } from "@/lib/hooks/use-page-search";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { BriefcaseBusiness, Loader2, Search, SlidersHorizontal, X } from "lucide-react";

import { StudentJobCardSkeleton, StudentJobGridSkeleton } from "@/features/student/loading";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  selectJobQualifiedOnly,
  selectJobWorkMode,
  setJobWorkMode,
  toggleQualifiedOnly,
  useGetStudentJobFeedCountQuery,
  useLazyGetStudentJobFeedQuery,
} from "@/store/student";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { useCursorLoadMore } from "@/lib/pagination/use-cursor-load-more";
import { EmptyState, JobCard, StudentErrorState } from "@/features/student/components";
import { StudentPage } from "@/features/student/shell";
import type { JobSort } from "@/features/student/types";
import { ExternalJobCard } from "./external-job-card";
import { NO_JOB_FILTERS, sameFilters, type JobFilterValues } from "./job-filter-values";
import { JobFiltersDrawer } from "./job-filters-drawer";

const JOBS_PAGE_SIZE = 10;
const number = new Intl.NumberFormat("en-IN");

/** What a candidate can order the feed by. "Relevant" is the job engine's own ranking. */
const SORTS: ReadonlyArray<{ value: JobSort; label: string; hint: string }> = [
  { value: "relevant", label: "Relevant", hint: "Jobs that suit you first" },
  { value: "newest", label: "Newest", hint: "Most recently posted first" },
  { value: "deadline", label: "Closing soon", hint: "Closing soonest first, then jobs with no deadline" },
];

export function JobFeed() {
  const dispatch = useAppDispatch();
  const [search, setSearch] = usePageSearch();
  const debouncedSearch = useDebouncedSearch(search);
  const qualifiedOnly = useAppSelector(selectJobQualifiedOnly);
  const workMode = useAppSelector(selectJobWorkMode);
  const [fetchJobs] = useLazyGetStudentJobFeedQuery();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [location, setLocation] = useState("");
  const [skill, setSkill] = useState("");
  const [minSalaryMinor, setMinSalaryMinor] = useState<number | null>(null);
  const [verifiedOnly,setVerifiedOnly]=useState(false);
  const [sort, setSort] = useState<JobSort>("relevant");
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  // How many jobs the feed lists in all, so the label is not just what has loaded so far.
  const total = useGetStudentJobFeedCountQuery({
    q: debouncedSearch || undefined,
    location: location || undefined,
    workMode: workMode ?? undefined,
    skill: skill || undefined,
    minSalaryMinor: minSalaryMinor ?? undefined,
    verifiedOnly, eligibleOnly: qualifiedOnly || undefined,
  });

  const jobs = useCursorLoadMore(
    useCallback(
      (cursor: string | undefined) =>
        fetchJobs({
          q: debouncedSearch || undefined,
          location: location || undefined,
          workMode: workMode ?? undefined,
          skill: skill || undefined,
          minSalaryMinor: minSalaryMinor ?? undefined,
          verifiedOnly, eligibleOnly: qualifiedOnly,
          sort,
          cursor,
          limit: JOBS_PAGE_SIZE,
        }).unwrap(),
      [fetchJobs, debouncedSearch, location, workMode, skill, minSalaryMinor, qualifiedOnly, sort, verifiedOnly],
    ),
    // A new order starts again from the first page: a cursor belongs to the order it came from.
    [debouncedSearch, location, workMode, skill, minSalaryMinor, qualifiedOnly, sort, verifiedOnly],
    true,
    { keepPreviousData: true, refreshOnFocus: true },
  );
  const loadMoreFromObserver = useEffectEvent(jobs.loadMore);
  const listed = total.data ?? jobs.items.length;

  const filters: JobFilterValues = { verifiedOnly, qualifiedOnly, workMode, location, skill, minSalaryMinor };
  const filtered = !sameFilters(filters, NO_JOB_FILTERS);
  // What is said in place of jobs is about what was last answered, never about what is
  // being typed or asked: it stays, dimmed like the list, until the next answer.
  const waiting = jobs.isLoading || jobs.isRefreshing;
  const now = { items: jobs.items, error: jobs.error, searched: debouncedSearch !== "", filtered };
  const [before, setBefore] = useState(now);
  const answered = !waiting && (before.items !== now.items || before.error !== now.error);
  if (answered) setBefore(now);
  const told = answered ? now : before;

  function applyFilters(next: JobFilterValues) {
    if (next.qualifiedOnly !== qualifiedOnly) dispatch(toggleQualifiedOnly());
    if (next.workMode !== workMode) dispatch(setJobWorkMode(next.workMode));
    setVerifiedOnly(next.verifiedOnly);
    setLocation(next.location);
    setSkill(next.skill);
    setMinSalaryMinor(next.minSalaryMinor);
  }

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (
      !sentinel ||
      !jobs.hasMore ||
      jobs.isLoading ||
      jobs.isLoadingMore ||
      jobs.isRefreshing ||
      jobs.error
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          loadMoreFromObserver();
        }
      },
      { rootMargin: "240px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [jobs.error, jobs.hasMore, jobs.isLoading, jobs.isLoadingMore, jobs.isRefreshing]);

  return (
    <StudentPage
      className={jobs.isLoading && !told.error ? "flex min-h-[calc(100dvh-4rem)] flex-col" : ""}
    >
      <div className="flex flex-1 flex-col gap-5">
        <div className="flex flex-col gap-3.5">
          <div className="flex gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-[#E7E0D4] bg-white px-4 py-3">
              {jobs.isRefreshing ? <Loader2 size={16} aria-label="Updating jobs" className="animate-spin text-[#5F4DB2]" /> : <Search size={16} className="text-[#5F6B80]" />}
              <input value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} placeholder="Role, company or skill" aria-label="Search jobs" className="min-w-0 flex-1 bg-transparent text-[16px] leading-5 text-[#0A1931] outline-none placeholder:text-[#8891a0] sm:text-[15px]" />
              {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="-my-1.5 -mr-2 grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-[#5F6B80] transition-colors hover:text-[#0A1931] focus-visible:outline-2 focus-visible:outline-[#5F4DB2]"><X size={16} aria-hidden="true" /></button>}
            </label>
            <button type="button" onClick={() => setFiltersOpen(true)} aria-label="Open job filters" aria-haspopup="dialog" className="relative grid h-12 w-12 shrink-0 cursor-pointer place-items-center rounded-full border border-[#E7E0D4] bg-white text-[#0A1931] transition hover:border-[#C9BEEB] hover:bg-[#F7F4EC]">
              <SlidersHorizontal size={19} />
              {filtered && <span className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#5F4DB2]" />}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="text-[11px] font-bold uppercase leading-4 tracking-[0.12em] text-[#5F6B80]">
            {told.error && !jobs.items.length
              ? ""
              : jobs.isLoading
                ? "Finding jobs"
                : `${number.format(listed)} ${listed === 1 ? "job" : "jobs"}`}
          </span>
          <div role="radiogroup" aria-label="Sort jobs" className="flex items-center gap-1.5">
            <span className="mr-0.5 hidden text-[12px] font-medium text-[#5F6B80] sm:inline">Sort by</span>
            {SORTS.map((option) => {
              const selected = sort === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={option.hint}
                  onClick={() => setSort(option.value)}
                  className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold leading-4 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/30 ${
                    selected
                      ? "border-[#5F4DB2] bg-[#5F4DB2] text-white"
                      : "border-[#E7E0D4] bg-white text-[#0A1931] hover:border-[#C9BEEB] hover:bg-[#F7F4EC]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {told.error && !jobs.items.length ? (
          <div aria-busy={waiting} className={`transition-opacity ${waiting ? "opacity-55" : ""}`}>
            <StudentErrorState
              icon={<Search size={22} />}
              title="Jobs unavailable"
              error={told.error}
              fallback="Could not load jobs."
              onRetry={jobs.retry}
            />
          </div>
        ) : jobs.isLoading ? (
          <StudentJobGridSkeleton count={6} label="Finding jobs for you" />
        ) : jobs.items.length ? (
          <>
            <div aria-busy={jobs.isRefreshing} className={`grid auto-rows-fr gap-3 transition-opacity sm:grid-cols-2 xl:grid-cols-3 ${jobs.isRefreshing ? "opacity-55" : ""}`}>
              {jobs.items.map(job=><RankedCard key={job.id} job={job}>
              {"provider" in job ? <ExternalJobCard job={job}/> : <JobCard job={job} matchReasons={job.fit_reasons}/>}
              </RankedCard>)}
              {jobs.isLoadingMore ? (
                <>
                  <span role="status" className="sr-only">Loading more jobs</span>
                  {Array.from({ length: 3 }).map((_, index) => <StudentJobCardSkeleton key={`loading-${index}`} />)}
                </>
              ) : null}
            </div>

            {told.error ? (
              <StudentErrorState
                variant="inline"
                error={told.error}
                message="Could not update jobs. Your last results are shown."
                onRetry={jobs.retry}
              />
            ) : null}

            <div
              ref={loadMoreSentinelRef}
              aria-hidden="true"
              className="h-px w-full"
            />
          </>
        ) : (
          <div aria-busy={waiting} className={`transition-opacity ${waiting ? "opacity-55" : ""}`}>
            <EmptyState
              icon={told.searched || told.filtered ? <Search size={22} /> : <BriefcaseBusiness size={22} />}
              title={told.searched ? "No results found" : told.filtered ? "No jobs match these filters" : "No jobs match right now"}
              message={told.searched ? "Try a different search or clear your search." : told.filtered ? "Try clearing a filter." : "Change your filters, or check back soon."}
              action={
                <div className="flex flex-wrap justify-center gap-2.5">
                  <button type="button" onClick={() => setFiltersOpen(true)} className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#C9BEEB] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#5F4DB2] transition hover:bg-[#F1EAF7]"><SlidersHorizontal size={16} />Change filters</button>
                  {(told.searched || filtered) && (
                    <button type="button" onClick={() => { setSearch(""); applyFilters(NO_JOB_FILTERS); }} className="cursor-pointer rounded-xl bg-[#5F4DB2] px-4 py-2.5 text-[13px] font-semibold text-white transition hover:bg-[#4A3E8F]">Reset filters</button>
                  )}
                </div>
              }
            />
          </div>
        )}
      </div>
      <JobFiltersDrawer
        open={filtersOpen}
        current={filters}
        search={debouncedSearch}
        onClose={() => setFiltersOpen(false)}
        onApply={applyFilters}
      />
    </StudentPage>
  );
}

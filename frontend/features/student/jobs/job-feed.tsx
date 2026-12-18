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
import { BriefcaseBusiness, Loader2, Search, SlidersHorizontal } from "lucide-react";

import { StudentJobCardSkeleton, StudentJobGridSkeleton } from "@/features/student/loading";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  selectJobQualifiedOnly,
  selectJobWorkMode,
  setJobWorkMode,
  toggleQualifiedOnly,
  useRankEventMutation, useGetStudentJobFeedCountQuery,
  useLazyGetStudentJobFeedQuery,
} from "@/store/student";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { useCursorLoadMore } from "@/lib/pagination/use-cursor-load-more";
import { EmptyState, JobCard, StudentErrorState } from "@/features/student/components";
import { StudentPage } from "@/features/student/shell";
import type { JobSort } from "@/features/student/types";
import { ExternalJobCard } from "./external-job-card";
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
  const [revision,bump]=useState(0);
  const [reset,resetStatus]=useRankEventMutation();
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
    [debouncedSearch, location, workMode, skill, minSalaryMinor, qualifiedOnly, sort, verifiedOnly, revision],
    true,
    { keepPreviousData: true, refreshOnFocus: true },
  );
  const loadMoreFromObserver = useEffectEvent(jobs.loadMore);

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
      className={jobs.isLoading ? "flex min-h-[calc(100dvh-4rem)] flex-col" : ""}
    >
      <div className="flex flex-1 flex-col gap-5">
        <div className="flex flex-col gap-3.5">
          <div className="flex gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-[#E7E0D4] bg-white px-4 py-3">
              {jobs.isRefreshing ? <Loader2 size={16} aria-label="Updating jobs" className="animate-spin text-[#5F4DB2]" /> : <Search size={16} className="text-[#5F6B80]" />}
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Role, company or skill" aria-label="Search jobs" className="min-w-0 flex-1 bg-transparent text-[15px] leading-5 text-[#0A1931] outline-none placeholder:text-[#8891a0]" />
            </label>
            <button type="button" onClick={() => setFiltersOpen(true)} aria-label="Open job filters" className="relative grid h-12 w-12 shrink-0 cursor-pointer place-items-center rounded-full border border-[#E7E0D4] bg-white text-[#0A1931] transition hover:border-[#C9BEEB] hover:bg-[#F7F4EC]">
              <SlidersHorizontal size={19} />
              {(verifiedOnly || qualifiedOnly || workMode || location || skill || minSalaryMinor) && <span className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#5F4DB2]" />}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="text-[11px] font-bold uppercase leading-4 tracking-[0.12em] text-[#5F6B80]">
            {jobs.isLoading ? "Finding jobs" : `${number.format(total.data ?? jobs.items.length)} jobs`}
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

        {jobs.isLoading ? (
          <StudentJobGridSkeleton count={6} label="Finding jobs for you" />
        ) : jobs.error && !jobs.items.length ? (
          <StudentErrorState
            icon={<Search size={22} />}
            title="Jobs unavailable"
            error={jobs.error}
            fallback="Could not load jobs."
          />
        ) : jobs.items.length ? (
          <>
            <div aria-busy={jobs.isRefreshing} className={`grid gap-3 transition-opacity sm:grid-cols-2 xl:grid-cols-3 ${jobs.isRefreshing ? "opacity-60" : ""}`}>
              {jobs.items.map(job=><RankedCard key={job.id} job={job} onChange={()=>{bump(v=>v+1); void total.refetch();}}>
              {"provider" in job ? <ExternalJobCard job={job}/> : <JobCard job={job} matchReasons={job.fit_reasons}/>}
              </RankedCard>)}
              {jobs.isLoadingMore ? (
                <>
                  <span role="status" className="sr-only">Loading more jobs</span>
                  {Array.from({ length: 3 }).map((_, index) => <StudentJobCardSkeleton key={`loading-${index}`} />)}
                </>
              ) : null}
            </div>

            {jobs.error ? (
              <div className="flex flex-col items-center gap-2 pt-1">
                <span className="text-[13px] text-[#5F6B80]">
                  Could not update jobs. Your last results are shown.
                </span>
                <button
                  type="button"
                  onClick={jobs.retry}
                  className="rounded-full border border-[#E7E0D4] bg-white px-5 py-2.5 text-[13px] font-semibold text-[#0A1931] transition-colors hover:bg-[#F7F3EC] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Try again
                </button>
              </div>
            ) : null}

            <div
              ref={loadMoreSentinelRef}
              aria-hidden="true"
              className="h-px w-full"
            />
          </>
        ) : jobs.isRefreshing ? <p role="status">Finding jobs…</p> : (
          <EmptyState
            icon={debouncedSearch.trim() || verifiedOnly || qualifiedOnly || workMode || location || skill || minSalaryMinor ? <Search size={22} /> : <BriefcaseBusiness size={22} />}
            title={debouncedSearch.trim() ? "No results found" : verifiedOnly || qualifiedOnly || workMode || location || skill || minSalaryMinor ? "No jobs match these filters" : "No jobs in your area yet"}
            message={debouncedSearch.trim() ? "Try a different search or clear your search." : verifiedOnly || qualifiedOnly || workMode || location || skill || minSalaryMinor ? "Try clearing a filter." : "Adjust your filters to explore opportunities in other locations."}
            action={!debouncedSearch.trim() && !(verifiedOnly || qualifiedOnly || workMode || location || skill || minSalaryMinor) ? <button type="button" onClick={() => setFiltersOpen(true)} className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#C9BEEB] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#5F4DB2] transition hover:bg-[#F1EAF7]"><SlidersHorizontal size={16} />Change filters</button> : undefined}
          />
        )}
      </div>
      <div className="text-center text-xs text-slate-600">
        <button type="button" className="py-3 underline" onClick={async()=>{
          if(window.confirm("Clear ranking history and restore hidden jobs and employers? Your applications, profile and saved jobs will stay intact.") && "data" in await reset({event:"reset"})){bump(v=>v+1);void total.refetch();}
        }}>Reset job personalization</button>
        {resetStatus.isError && <p role="alert">Could not reset. Try again.</p>}
      </div>
      {filtersOpen && (
        <JobFiltersDrawer
          search={debouncedSearch}
          verifiedOnly={verifiedOnly} qualifiedOnly={qualifiedOnly}
          workMode={workMode}
          location={location}
          skill={skill}
          minSalaryMinor={minSalaryMinor}
          onClose={() => setFiltersOpen(false)}
          onApply={(next) => {
            if (next.qualifiedOnly !== qualifiedOnly) dispatch(toggleQualifiedOnly());
            if (next.workMode !== workMode) dispatch(setJobWorkMode(next.workMode));
            setVerifiedOnly(next.verifiedOnly);
            setLocation(next.location);
            setSkill(next.skill);
            setMinSalaryMinor(next.minSalaryMinor);
            setFiltersOpen(false);
          }}
        />
      )}
    </StudentPage>
  );
}

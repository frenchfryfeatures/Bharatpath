"use client";

import { usePageSearch } from "@/lib/hooks/use-page-search";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { BriefcaseBusiness, Check, Funnel, IndianRupee, MapPin, Loader2, Search, SlidersHorizontal, Wrench, X } from "lucide-react";

import { StudentJobCardSkeleton, StudentJobGridSkeleton } from "@/features/student/loading";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  selectJobQualifiedOnly,
  selectJobWorkMode,
  setJobWorkMode,
  toggleQualifiedOnly,
  useGetStudentJobSkillsQuery,
  useLazyGetStudentJobFeedQuery,
} from "@/store/student";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { useCursorLoadMore } from "@/lib/pagination/use-cursor-load-more";
import { EmptyState, JobCard, StudentErrorState } from "@/features/student/components";
import { StudentPage } from "@/features/student/shell";
import { CityCombobox } from "@/components/ui/city-combobox";

import { ExternalJobCard } from "./external-job-card";

const WORK_MODES = ["ONSITE", "HYBRID", "REMOTE"] as const;
const JOBS_PAGE_SIZE = 10;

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
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  const jobs = useCursorLoadMore(
    useCallback(
      (cursor: string | undefined) =>
        fetchJobs({
          q: debouncedSearch || undefined,
          location: location || undefined,
          workMode: workMode ?? undefined,
          skill: skill || undefined,
          minSalaryMinor: minSalaryMinor ?? undefined,
          eligibleOnly: qualifiedOnly,
          cursor,
          limit: JOBS_PAGE_SIZE,
        }).unwrap(),
      [fetchJobs, debouncedSearch, location, workMode, skill, minSalaryMinor, qualifiedOnly],
    ),
    [debouncedSearch, location, workMode, skill, minSalaryMinor, qualifiedOnly],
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
              {(qualifiedOnly || workMode || location || skill || minSalaryMinor) && <span className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#5F4DB2]" />}
            </button>
          </div>
        </div>

        <div className="flex items-baseline justify-between">
          <span className="text-[11px] font-bold uppercase leading-4 tracking-[0.12em] text-[#5F6B80]">
            {jobs.isLoading ? "Finding jobs" : `${jobs.items.length} jobs`}
          </span>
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
              {jobs.items.map((job) => "provider" in job
                ? <ExternalJobCard key={"external:" + job.id} job={job} />
                : <JobCard key={"native:" + job.id} job={job} />)}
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
            icon={debouncedSearch.trim() || qualifiedOnly || workMode || location || skill || minSalaryMinor ? <Search size={22} /> : <BriefcaseBusiness size={22} />}
            title={debouncedSearch.trim() ? "No results found" : qualifiedOnly || workMode || location || skill || minSalaryMinor ? "No jobs match these filters" : "No jobs in your area yet"}
            message={debouncedSearch.trim() ? "Try a different search or clear your search." : qualifiedOnly || workMode || location || skill || minSalaryMinor ? "Try clearing a filter." : "Adjust your filters to explore opportunities in other locations."}
            action={!debouncedSearch.trim() && !(qualifiedOnly || workMode || location || skill || minSalaryMinor) ? <button type="button" onClick={() => setFiltersOpen(true)} className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#C9BEEB] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#5F4DB2] transition hover:bg-[#F1EAF7]"><SlidersHorizontal size={16} />Change filters</button> : undefined}
          />
        )}
      </div>
      {filtersOpen && (
        <JobFiltersDrawer
          qualifiedOnly={qualifiedOnly}
          workMode={workMode}
          location={location}
          skill={skill}
          minSalaryMinor={minSalaryMinor}
          onClose={() => setFiltersOpen(false)}
          onApply={(next) => {
            if (next.qualifiedOnly !== qualifiedOnly) dispatch(toggleQualifiedOnly());
            if (next.workMode !== workMode) dispatch(setJobWorkMode(next.workMode));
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

interface JobFilterValues {
  qualifiedOnly: boolean;
  workMode: string | null;
  location: string;
  skill: string;
  minSalaryMinor: number | null;
}

const SALARIES = [
  { label: "₹1.2 LPA", value: 1_000_000 },
  { label: "₹1.8 LPA", value: 1_500_000 },
  { label: "₹2.4 LPA", value: 2_000_000 },
  { label: "₹3 LPA+", value: 2_500_000 },
];

function JobFiltersDrawer({ onClose, onApply, ...initial }: JobFilterValues & {
  onClose: () => void;
  onApply: (filters: JobFilterValues) => void;
}) {
  const [draft, setDraft] = useState<JobFilterValues>(initial);
  // Skills live jobs ask for: every suggestion leads to at least one job.
  const skillOptions = useGetStudentJobSkillsQuery({ limit: 60 });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const update = <K extends keyof JobFilterValues>(key: K, value: JobFilterValues[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const reset = () => setDraft({ qualifiedOnly: false, workMode: null, location: "", skill: "", minSalaryMinor: null });

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0A1931]/35" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside role="dialog" aria-modal="true" aria-label="Job filters" className="flex h-full w-full max-w-[460px] flex-col bg-[#FFFCF7] font-sans text-[13px] leading-5 shadow-[-16px_0_48px_rgba(10,25,49,0.18)] lg:text-[14px]">
        <header className="flex shrink-0 items-center justify-between border-b border-[#E7E0D4] px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#F1EAF7] text-[#5F4DB2]"><Funnel size={17} /></span><h2 className="text-[18px] font-semibold text-[#0A1931]">Filters</h2></div>
          <div className="flex items-center gap-2"><button type="button" onClick={reset} className="cursor-pointer px-2 py-2 text-[12px] font-semibold text-[#5F6B80] hover:text-[#0A1931] lg:text-[13px]">Reset</button><button type="button" onClick={onClose} aria-label="Close filters" className="grid h-9 w-9 cursor-pointer place-items-center rounded-full border border-[#E7E0D4] bg-white"><X size={16} /></button></div>
        </header>

        <div className="bp-scrollbar flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          <FilterGroup icon={<Funnel size={16} />} label="Show me">
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-[#E7E0D4] bg-[#F7F4EC] px-3.5 py-3 text-[13px] font-semibold text-[#0A1931] lg:text-[14px]">
              <input type="checkbox" checked={draft.qualifiedOnly} onChange={(event) => update("qualifiedOnly", event.target.checked)} className="peer sr-only" />
              <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${draft.qualifiedOnly ? "border-[#5F4DB2] bg-[#5F4DB2] text-white" : "border-[#9AA2AF] bg-white"}`}>{draft.qualifiedOnly ? <Check size={13} strokeWidth={3} /> : null}</span>
              Only jobs I can apply to on BharatPath
            </label>
          </FilterGroup>

          <FilterGroup icon={<MapPin size={16} />} label="Location">
            <CityCombobox value={draft.location} ariaLabel="Location" onChange={(next) => update("location", next)} placeholder="Search a city" inputClassName="w-full rounded-xl border border-[#E7E0D4] bg-white px-3.5 py-3 text-[13px] text-[#0A1931] outline-none placeholder:text-[#8891A0] focus:border-[#5F4DB2] lg:text-[14px]" />
          </FilterGroup>

          <FilterGroup icon={<BriefcaseBusiness size={16} />} label="Work mode">
            <div className="flex flex-wrap gap-2">{WORK_MODES.map((mode) => <Choice key={mode} active={draft.workMode === mode} onClick={() => update("workMode", draft.workMode === mode ? null : mode)}>{mode[0] + mode.slice(1).toLowerCase()}</Choice>)}</div>
          </FilterGroup>

          <FilterGroup icon={<IndianRupee size={16} />} label="Minimum salary">
            <div className="flex flex-wrap gap-2">{SALARIES.map((salary) => <Choice key={salary.value} active={draft.minSalaryMinor === salary.value} onClick={() => update("minSalaryMinor", draft.minSalaryMinor === salary.value ? null : salary.value)}>{salary.label}</Choice>)}</div>
          </FilterGroup>

          <FilterGroup icon={<Wrench size={16} />} label="Skill">
            <input value={draft.skill} maxLength={80} list="student-job-skill-options" onChange={(event) => update("skill", event.target.value)} placeholder="e.g. React, Nursing, Tally" className="w-full rounded-xl border border-[#E7E0D4] bg-white px-3.5 py-3 text-[13px] text-[#0A1931] outline-none placeholder:text-[#8891A0] focus:border-[#5F4DB2] lg:text-[14px]" />
            <datalist id="student-job-skill-options">
              {(skillOptions.data ?? []).map((option) => <option key={option} value={option} />)}
            </datalist>
          </FilterGroup>
        </div>

        <footer className="shrink-0 border-t border-[#E7E0D4] bg-white p-4 sm:px-6">
          <button type="button" onClick={() => onApply(draft)} className="w-full cursor-pointer rounded-full bg-[#5F4DB2] px-5 py-3.5 text-[13px] font-bold text-white shadow-[0_8px_20px_rgba(95,77,178,0.22)] transition hover:bg-[#4A3E8F] lg:text-[14px]">Show jobs</button>
        </footer>
      </aside>
    </div>
  );
}

function FilterGroup({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return <section className="flex flex-col gap-2.5"><div className="flex items-center gap-2 text-[#A77B0D]">{icon}<h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5F6B80] lg:text-[12px]">{label}</h3></div>{children}</section>;
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`cursor-pointer rounded-xl border px-3.5 py-2.5 text-[12px] font-semibold transition lg:text-[13px] ${active ? "border-[#C9BEEB] bg-[#F1EAF7] text-[#4A3E8F]" : "border-transparent bg-[#F7EFD6] text-[#3A4761] hover:border-[#E0D5B5]"}`}>
      {children}
    </button>
  );
}

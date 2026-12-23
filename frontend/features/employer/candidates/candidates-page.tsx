"use client";

import { usePageSearch } from "@/lib/hooks/use-page-search";
import { useEffect, useMemo, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";

import { CursorPagination } from "@/components/ui";
import { EmployerErrorState } from "@/features/employer/components/employer-error-state";
import { usePageHeader } from "@/components/layout/header-context";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { useScrollLock } from "@/hooks/use-scroll-lock";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  goToNextCandidatePage,
  goToPreviousCandidatePage,
  resetCandidateFilters,
  selectEmployerCandidateCursor,
  selectEmployerCandidateFilters,
  selectEmployerCandidatePage,
  selectEmployerCandidatePageSize,
  setCandidatePageSize,
  setCandidateSearch,
  setCandidateState,
  toggleCandidateBand,
  toggleCandidateFilter,
  useSearchEmployerCandidatesQuery,
  useLazyRevealEmployerCandidateQuery,
  type RevealedCandidateResponse,
} from "@/store/employer/candidates";

import {useRecordSearchImpressionsMutation} from "@/features/student/insights/api";
import { CandidateCard } from "./candidate-card";
import { countOf } from "@/lib/format/labels";
import { CandidateDetailsDialog } from "./candidate-details-dialog";
import { CandidateFilters } from "./candidate-filters";
import { CandidateListSkeleton } from "./candidate-list-skeleton";
import type { Candidate } from "./types";

const EMPTY_CANDIDATES: Candidate[] = [];
const CANDIDATE_PAGE_SIZES = [10, 25, 50, 100] as const;

export function CandidatesPage() {
  usePageHeader(
    "Candidates",
    "Search candidates by Bharatpath Score, skills and location"
  );

  const impressionRoot=useRef<HTMLDivElement>(null);
  const seenReceipts=useRef(new Set<string>());
  const [recordImpressions]=useRecordSearchImpressionsMutation();
  const dispatch = useAppDispatch();
  const filters = useAppSelector(selectEmployerCandidateFilters);
  const page = useAppSelector(selectEmployerCandidatePage);
  const cursor = useAppSelector(selectEmployerCandidateCursor);
  const storedPageSize = useAppSelector(selectEmployerCandidatePageSize);
  const pageSize = CANDIDATE_PAGE_SIZES.includes(
    storedPageSize as (typeof CANDIDATE_PAGE_SIZES)[number],
  )
    ? storedPageSize
    : 10;
  // The box is local; the store (and with it the query and its cursor
  // reset) only hears the text once typing has settled.
  const [searchInput, setSearchInput] = usePageSearch();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  useScrollLock(mobileFiltersOpen);

  useEffect(() => {
    if (!mobileFiltersOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileFiltersOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [mobileFiltersOpen]);

  useEffect(() => {
    const desktopLayout = window.matchMedia("(min-width: 1024px)");
    const closeOnResize = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileFiltersOpen(false);
    };
    desktopLayout.addEventListener("change", closeOnResize);
    return () => desktopLayout.removeEventListener("change", closeOnResize);
  }, []);
  const debouncedSearch = useDebouncedSearch(searchInput);
  const committedSearch = filters.search;

  useEffect(() => {
    if (debouncedSearch !== committedSearch) {
      dispatch(setCandidateSearch(debouncedSearch));
    }
  }, [committedSearch, debouncedSearch, dispatch]);

  const query = useMemo(() => ({
    q: committedSearch.trim() || undefined,
    band: filters.bands.length ? filters.bands : undefined,
    skill: filters.skills.length ? filters.skills : undefined,
    state: filters.state || undefined,
    city: filters.locations.length ? filters.locations : undefined,
    min_experience_years: filters.experiences.length
      ? Number(filters.experiences[0])
      : undefined,
    cursor: cursor || undefined,
    limit: pageSize,
  }), [
    cursor,
    committedSearch,
    filters.bands,
    filters.experiences,
    filters.locations,
    filters.skills,
    filters.state,
    pageSize,
  ]);

  const { currentData, error, isFetching } = useSearchEmployerCandidatesQuery(query);
  const candidates = currentData?.items ?? EMPTY_CANDIDATES;
  useEffect(()=>{
    const seen=seenReceipts.current;
    const root=impressionRoot.current;if(!root||typeof IntersectionObserver==='undefined')return;
    const timers=new Map<Element,ReturnType<typeof setTimeout>>();const pending=new Set<string>();let batch:ReturnType<typeof setTimeout>|undefined;
    const queue=(receipt:string)=>{pending.add(receipt);if(batch)return;batch=setTimeout(()=>{const receipts=Array.from(pending);pending.clear();batch=undefined;if(receipts.length)void recordImpressions({receipts}).unwrap().catch(()=>{receipts.forEach(item=>seen.delete(item));});},150);};
    const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
      const receipt=(entry.target as HTMLElement).dataset.insightReceipt;
      if(!receipt||seen.has(receipt))return;
      if(!entry.isIntersecting||entry.intersectionRatio<0.5){const timer=timers.get(entry.target);if(timer)clearTimeout(timer);timers.delete(entry.target);return;}
      if(timers.has(entry.target))return;
      timers.set(entry.target,setTimeout(()=>{timers.delete(entry.target);if(entry.target.isConnected&&document.visibilityState==='visible'&&!seen.has(receipt)){seen.add(receipt);queue(receipt);}},500));
    }),{threshold:0.5});
    const observe=()=>root.querySelectorAll('[data-insight-receipt]').forEach(node=>observer.observe(node));
    const visibilityChanged=()=>{timers.forEach(clearTimeout);timers.clear();observer.disconnect();if(document.visibilityState==='visible')observe();};
    observe();document.addEventListener('visibilitychange',visibilityChanged);
    return()=>{observer.disconnect();document.removeEventListener('visibilitychange',visibilityChanged);timers.forEach(clearTimeout);if(batch)clearTimeout(batch);const receipts=Array.from(pending);if(receipts.length)void recordImpressions({receipts}).unwrap().catch(()=>{receipts.forEach(item=>seen.delete(item));});};
  },[candidates,recordImpressions]);

  const nextCursor = currentData?.nextCursor ?? null;
  // Not while the same list is asked for again, which every return to the tab does.
  const isCandidateListLoading = isFetching && !currentData;
  const [revealCandidate, revealState] = useLazyRevealEmployerCandidateQuery();
  const [selectedCandidateId, setSelectedCandidateId] =
    useState<string | null>(null);
  const [revealed, setRevealed] = useState<RevealedCandidateResponse | null>(null);
  const [openedCandidates, setOpenedCandidates] = useState<Record<string, RevealedCandidateResponse>>({});
  const profileRequest = useRef(0);

  async function openCandidateProfile(candidateId: string) {
    const request = ++profileRequest.current;
    setSelectedCandidateId(candidateId);
    setRevealed(null);
    revealState.reset();

    const result = await revealCandidate(candidateId);
    if (result.data) {
      if (request === profileRequest.current) setRevealed(result.data);
      setOpenedCandidates((previous) => ({ ...previous, [candidateId]: result.data! }));
    }
  }

  function closeCandidateProfile() {
    profileRequest.current += 1;
    setSelectedCandidateId(null);
    setRevealed(null);
    revealState.reset();
  }

  /* =====================================================
     PAGE
     ===================================================== */

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-[#f7f8fa] text-[#202a3b]">

      {/* =================================================
          MAIN CANDIDATES SECTION
          ================================================= */}

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">

        {/* -------------------------------------------------
            TOOLBAR
            ------------------------------------------------- */}

        <div className="flex h-[54px] shrink-0 items-center justify-between px-4">

          <div
            role="status"
            aria-live="polite"
            className="text-[12px] text-[#647083]"
          >
            {isCandidateListLoading
              ? "Loading candidates..."
              : `Showing ${countOf(candidates.length, "candidate")}`}
          </div>

          <span className="hidden text-[11px] text-[#697385] sm:block">
            Ordered by match band
          </span>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            aria-label="Open candidate filters"
            aria-controls="candidate-filters"
            aria-expanded={mobileFiltersOpen}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#d7dce5] bg-white px-3 text-[12px] font-semibold text-[#172033] lg:hidden"
          >
            <SlidersHorizontal size={15} /> Filters
          </button>
        </div>

        {/* -------------------------------------------------
            CANDIDATE LIST

            THIS IS THE ONLY SCROLLABLE AREA
            ------------------------------------------------- */}

        <div
          aria-busy={isCandidateListLoading}
          className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pt-3 pb-4"
        >

          {/* min-h-full, not h-full: a fixed-height column would let the cards
              overflow it and scroll past the bottom padding. */}
          <div ref={impressionRoot} className="flex min-h-full flex-col gap-3">

            {isCandidateListLoading && (
              <CandidateListSkeleton count={Math.min(pageSize, 10)} />
            )}

            {!isCandidateListLoading && candidates.map((candidate) => (
              <div key={candidate.candidateId} data-insight-receipt={candidate.impressionReceipt||undefined}><CandidateCard
                candidate={{ ...candidate, fullName: openedCandidates[candidate.candidateId]?.full_name ?? candidate.fullName }}
                onReveal={() =>
                  void openCandidateProfile(candidate.candidateId)
                }
              /></div>
            ))}

            {!isCandidateListLoading && error && (
              <EmployerErrorState
                error={error}
                fallback="Candidates could not be loaded. Please try again."
              />
            )}

            {!isCandidateListLoading && !error && candidates.length === 0 && (
              <div className="rounded-[12px] border border-dashed border-[#dfe3e9] bg-white p-10 text-center text-[12px] text-[#737d8c]">
                {committedSearch.trim()
                  ? "No results found. Try a different search or clear your search."
                  : "No candidates match the selected filters."}
              </div>
            )}

          </div>
        </div>

        {/* -------------------------------------------------
            PAGINATION

            FIXED - NEVER SCROLLS
            ------------------------------------------------- */}

        <CursorPagination
          currentPage={page}
          itemCount={candidates.length}
          pageSize={pageSize}
          hasNextPage={Boolean(nextCursor)}
          isLoading={isCandidateListLoading}
          onPreviousPage={() => dispatch(goToPreviousCandidatePage())}
          onNextPage={() => {
            if (nextCursor) {
              dispatch(goToNextCandidatePage(nextCursor));
            }
          }}
          onPageSizeChange={(size) => dispatch(setCandidatePageSize(size))}
          itemLabel={candidates.length === 1 ? "candidate" : "candidates"}
          className="min-h-[58px] shrink-0 px-4"
        />
      </main>

      {/* =================================================
          FILTER SIDEBAR
          ================================================= */}

      {mobileFiltersOpen && (
        <button
          type="button"
          aria-label="Close filters"
          onClick={() => setMobileFiltersOpen(false)}
          className="fixed inset-0 z-[55] bg-[#0a1931]/40 lg:hidden"
        />
      )}
      <CandidateFilters
        mobileOpen={mobileFiltersOpen}
        onClose={() => setMobileFiltersOpen(false)}
        filters={filters}
        search={searchInput}
        onSearch={setSearchInput}
        onStateChange={(value) => dispatch(setCandidateState(value))}
        onToggleBand={(value) => dispatch(toggleCandidateBand(value))}
        onToggleFilter={(key, value) => dispatch(toggleCandidateFilter({ key, value }))}
        onReset={() => {
          // The box too, or its settled text would be applied again.
          setSearchInput("");
          dispatch(resetCandidateFilters());
        }}
      />

      <CandidateDetailsDialog
        open={selectedCandidateId !== null}
        candidate={revealed}
        isLoading={revealState.isFetching}
        error={revealState.error}
        onRetry={() => {
          if (selectedCandidateId) {
            void openCandidateProfile(selectedCandidateId);
          }
        }}
        onClose={closeCandidateProfile}
      />
    </div>
  );
}

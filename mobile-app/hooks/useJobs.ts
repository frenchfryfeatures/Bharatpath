/**
 * BharatPath - useJobs hook
 *
 * Cursor-paginated loader for the candidate job board (`GET /candidate/job-feed`).
 * Supports infinite scroll via `next_cursor`, debounced text search, and
 * filter changes. A page carries no total: the filter sheet asks for the count
 * separately (`useJobCount`), and the list itself renders cards only.
 *
 * `eligibility` is the only signal a candidate gets (R11). Never show the
 * threshold or the gap.
 */
import { readScreenCache, writeScreenCache } from '@/services/cache/screenCache';
import { useState, useEffect, useCallback, useRef } from 'react';
import { searchJobs } from '@/services/api/jobs';
import { ApiError } from '@/services/api/client';
import {
  JobFeedEntry,
  JobBoardQuery,
  JobFilters,
  JobSort,
  DEFAULT_JOB_FILTERS,
} from '@/types/job';

export interface UseJobsResult {
  /** All jobs loaded so far across pages. */
  jobs: JobFeedEntry[];
  /** True only while the very first page is loading (nothing to show yet). */
  loading: boolean;
  /** A search or filter change is fetching; the previous results stay on
   *  screen until the new ones arrive (2026-11-23). */
  searching: boolean;
  /** True while an additional page is loading (infinite scroll). */
  loadingMore: boolean;
  /** True when `next_cursor` is null - no more pages. */
  hasReachedEnd: boolean;
  /** Error message from the last failed load, or null. When `jobs` is not
   *  empty it is a failed *refresh*: the last good results are still shown. */
  error: string | null;
  /** The board answered 402: the candidate needs a membership, and the
   *  screen offers one instead of a retry that cannot succeed (BP-40). */
  membershipRequired: boolean;
  /** Load the next page, if one exists. No-op at the end. */
  loadMore: () => void;
  /** Re-run the search from page 1 with the given text. */
  setSearch: (q: string) => void;
  /** Current search text. */
  search: string;
  /** Apply a new filter set and reload from page 1. */
  setFilters: (filters: JobFilters) => void;
  /** Current filters. */
  filters: JobFilters;
  /** The order the list is in. An order is a choice of view, not a filter. */
  sort: JobSort;
  /** Read the list in another order, from page 1. */
  setSort: (sort: JobSort) => void;
  /** Whether any non-default filter is active. */
  hasActiveFilters: boolean;
  /** Reset filters and search to defaults and reload. */
  reset: () => void;
  /** Reload from page 1 with current search + filters. */
  reload: () => Promise<void>;
  /** Ask again for whatever failed: the next page, or the list from its start. */
  retry: () => Promise<void>;
  /** Reload page 1 without showing the loading state (focus refresh). */
  refreshSilently: () => Promise<void>;
}

/** Map the UI filter state to the backend query params. */
export function filtersToQuery(
  search: string,
  filters: JobFilters,
  cursor?: string,
  sort: JobSort = 'relevant',
): JobBoardQuery {
  // The jobs tab never shows a job already applied to (those live on the
  // Applications board), so the server leaves them out before paging.
  const query: JobBoardQuery = { limit: 20, exclude_applied: !search.trim() };
  if (search.trim()) query.q = search.trim();
  if(filters.verified_only) query.verified_only=true;
  if (filters.eligible_only) query.eligible_only = true;
  if (filters.location.trim()) query.location = filters.location.trim();
  if (filters.work_mode) query.work_mode = filters.work_mode;
  if (filters.min_salary_minor != null)
    query.min_salary_minor = filters.min_salary_minor;
  if (filters.skill.trim()) query.skill = filters.skill.trim();
  if (sort !== 'relevant') query.sort = sort;
  if (cursor) query.cursor = cursor;
  return query;
}

function filtersEqual(a: JobFilters, b: JobFilters): boolean {
  return (
    !!a.verified_only === !!b.verified_only &&
    a.eligible_only === b.eligible_only &&
    a.location === b.location &&
    a.work_mode === b.work_mode &&
    a.min_salary_minor === b.min_salary_minor &&
    a.skill === b.skill
  );
}

function hasActiveFiltersImpl(filters: JobFilters): boolean {
  return !filtersEqual(filters, DEFAULT_JOB_FILTERS);
}

function isMembershipError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'subscription_required' || error.status === 402);
}

function queryKey(search: string, filters: JobFilters, sort: JobSort): string {
  return JSON.stringify(filtersToQuery(search, filters, undefined, sort));
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code === 'subscription_required' || error.status === 402) {
      return 'Membership is required to see jobs.';
    }
    return error.problem.title || fallback;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

const JOBS_CACHE_KEY = 'jobs:mixed-first-page';

export function useJobs(): UseJobsResult {
  // The unfiltered first page from the last visit, if any: drawn at once,
  // then refreshed in the background (2026-11-23).
  const cachedFirstPage = readScreenCache<{ items: JobFeedEntry[]; next: string | null }>(JOBS_CACHE_KEY);
  const [jobs, setJobs] = useState<JobFeedEntry[]>(cachedFirstPage?.items ?? []);
  const [loading, setLoading] = useState(!cachedFirstPage);
  const [searching, setSearching] = useState(false);
  const hasLoadedOnce = useRef(Boolean(cachedFirstPage));
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasReachedEnd, setHasReachedEnd] = useState(Boolean(cachedFirstPage && !cachedFirstPage.next));
  const [error, setError] = useState<string | null>(null);
  const [search, setSearchState] = useState('');
  const [filters, setFiltersState] = useState<JobFilters>(DEFAULT_JOB_FILTERS);
  const [sort, setSortState] = useState<JobSort>('relevant');

  // The cursor for the next page. Stored in a ref so loadMore doesn't need it
  // as a dependency and doesn't re-trigger the load effect.
  const nextCursorRef = useRef<string | null>(cachedFirstPage?.next ?? null);
  // The opening load refreshes cached data quietly (no dimming).
  const openingLoad = useRef(Boolean(cachedFirstPage));
  // Which first-page request is current. Bumped only by a new first page,
  // so a stale page-2 response can never be mistaken for the current search
  // (BP-04). A page request carries the generation it was made in.
  const generationRef = useRef(0);
  const loadingMoreRef = useRef(false);
  // The query whose results `jobs` holds, so a failed refresh of the same
  // query keeps them (BP-05) while a failed new search does not pretend the
  // old results answer it.
  const shownQueryRef = useRef<string | null>(cachedFirstPage ? queryKey('', DEFAULT_JOB_FILTERS, 'relevant') : null);
  const [membershipRequired, setMembershipRequired] = useState(false);
  const nextPageFailed = useRef(false);

  const loadFirstPage = useCallback(
    async (searchText: string, currentFilters: JobFilters, currentSort: JobSort, silent = false) => {
      const generation = ++generationRef.current;
      // A new search owns its own pagination: whatever page an older search
      // was fetching is abandoned, and its spinner with it (BP-04).
      loadingMoreRef.current = false;
      setLoadingMore(false);
      // The full loading state is for the first page only. After that a new
      // search keeps the current results visible and marks them `searching`,
      // so the screen never blanks while someone types. `silent` (a refetch
      // on return to the screen) shows nothing at all.
      if (!hasLoadedOnce.current) setLoading(true);
      else if (!silent) setSearching(true);
      setError(null);
      nextPageFailed.current = false;
      const key = queryKey(searchText, currentFilters, currentSort);
      try {
        const page = await searchJobs(
          filtersToQuery(searchText, currentFilters, undefined, currentSort),
        );
        if (generation !== generationRef.current) return; // stale
        hasLoadedOnce.current = true;
        setMembershipRequired(false);
        setJobs(page.items);
        shownQueryRef.current = key;
        nextCursorRef.current = page.next_cursor;
        // Only the default view is cached: it is what the screen opens with.
        if (
          !searchText.trim() &&
          currentSort === 'relevant' &&
          filtersEqual(currentFilters, DEFAULT_JOB_FILTERS)
        ) {
          writeScreenCache(JOBS_CACHE_KEY, { items: page.items, next: page.next_cursor });
        }
        setHasReachedEnd(!page.next_cursor);
      } catch (err) {
        if (generation !== generationRef.current) return; // stale
        const gated = isMembershipError(err);
        setMembershipRequired(gated);
        if (!gated && shownQueryRef.current === key) {
          // A failed refresh of what is on screen: keep it, and say the
          // refresh failed (BP-05). Paging carries on from where it was.
          setError(errorMessage(err, 'Could not refresh jobs. Pull to retry.'));
          return;
        }
        setJobs([]);
        shownQueryRef.current = null;
        nextCursorRef.current = null;
        setHasReachedEnd(true);
        setError(errorMessage(err, 'Could not load jobs. Pull to retry.'));
      } finally {
        if (generation === generationRef.current) {
          setLoading(false);
          setSearching(false);
        }
      }
    },
    [],
  );

  // Initial load + reload on search/filters change (debounced for text).
  useEffect(() => {
    const handle = setTimeout(
      () => {
        loadFirstPage(search, filters, sort, openingLoad.current);
        openingLoad.current = false;
      },
      search ? 300 : 0,
    ); // debounce typing; results stay on screen meanwhile
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, filters, sort]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || hasReachedEnd || loading) return;
    const cursor = nextCursorRef.current;
    if (!cursor) return;
    const generation = generationRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await searchJobs(filtersToQuery(search, filters, cursor, sort));
      if (generation !== generationRef.current) return; // an older search's page
      setJobs((prev) => [...prev, ...page.items]);
      nextCursorRef.current = page.next_cursor;
      setHasReachedEnd(!page.next_cursor);
      setError(null);
      nextPageFailed.current = false;
    } catch (err) {
      if (generation !== generationRef.current) return; // stale
      nextPageFailed.current = true;
      setMembershipRequired(isMembershipError(err));
      setError(errorMessage(err, 'Could not load more jobs.'));
    } finally {
      // Only the page request of the current search clears its own spinner;
      // a newer search has already reset it.
      if (generation === generationRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [hasReachedEnd, loading, search, filters, sort]);

  const setSearch = useCallback((q: string) => {
    setSearchState(q);
  }, []);

  const setFilters = useCallback((next: JobFilters) => {
    setFiltersState(next);
  }, []);

  const setSort = useCallback((next: JobSort) => {
    setSortState(next);
  }, []);

  // Clearing the search and the filters leaves the order alone: it is how the
  // candidate chose to read the list, not something that narrows it.
  const reset = useCallback(() => {
    setSearchState('');
    setFiltersState(DEFAULT_JOB_FILTERS);
  }, []);

  const reload = useCallback(() => {
    return loadFirstPage(search, filters, sort);
  }, [loadFirstPage, search, filters, sort]);

  const retry = useCallback(() => (nextPageFailed.current ? loadMore() : reload()), [loadMore, reload]);

  const refreshSilently = useCallback(() => {
    return loadFirstPage(search, filters, sort, true);
  }, [loadFirstPage, search, filters, sort]);

  return {
    jobs,
    loading,
    searching,
    loadingMore,
    hasReachedEnd,
    error,
    membershipRequired,
    loadMore,
    setSearch,
    search,
    setFilters,
    filters,
    sort,
    setSort,
    hasActiveFilters: hasActiveFiltersImpl(filters),
    reset,
    reload,
    retry,
    refreshSilently,
  };
}

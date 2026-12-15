/**
 * BharatPath - useJobCount hook
 *
 * How many jobs the feed lists for the search text and the filters being chosen
 * (`GET /candidate/job-feed/count`), for the filter sheet's header and button.
 *
 * Asked a moment after the choices stop changing, and only the newest answer is
 * kept, so tapping through chips is a few requests rather than one per tap. The
 * last count stays on screen while the next is fetched, so the number does not
 * flicker to a spinner and back.
 */
import { useEffect, useState } from 'react';
import { getJobCount } from '@/services/api/jobs';
import { filtersToQuery } from '@/hooks/useJobs';
import type { JobFilters } from '@/types/job';

const SETTLE_MS = 350;

export interface UseJobCountResult {
  /** The latest count, or null until the first answer arrives. */
  count: number | null;
  /** A count for the current choices is on its way. */
  loading: boolean;
  /** The last request failed: show no number rather than a stale one. */
  error: boolean;
}

export function useJobCount(
  enabled: boolean,
  search: string,
  filters: JobFilters,
): UseJobCountResult {
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const key = JSON.stringify(filtersToQuery(search, filters));

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      getJobCount(filtersToQuery(search, filters))
        .then((next) => {
          if (!active) return;
          setCount(next);
          setError(false);
        })
        .catch(() => {
          if (active) setError(true);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, SETTLE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // `key` is every input the query is built from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);

  return { count, loading, error };
}

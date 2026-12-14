/**
 * BharatPath - Saved jobs (the bookmark), 2026-12-01.
 *
 *   PUT    /candidate/jobs/{id}/saved   save (needs an active subscription)
 *   DELETE /candidate/jobs/{id}/saved   remove (never paywalled)
 *   GET    /candidate/saved-jobs        the list, most recent first
 *
 * One app-wide store of what is saved, so every screen showing a job's
 * bookmark agrees the moment one of them changes it. A toggle is optimistic:
 * the icon flips at once, the request goes out, and a failure puts it back
 * and rethrows so the screen can say so. Rapid taps are safe -- only the
 * latest tap's outcome is kept, and an older request's failure never
 * reverts a newer choice.
 *
 * Bookmarks are the candidate's alone: no employer is told, and nothing
 * ranks or scores on them.
 */
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './client';
import type { SavedJob } from '@/types/job';

export interface SavedJobState {
  job_id: string;
  saved: boolean;
  saved_at: string | null;
}

export interface SavedJobPage {
  items: SavedJob[];
  next_cursor: string | null;
}

type Listener = (jobId: string, saved: boolean) => void;

const known = new Map<string, boolean>();
const latestTap = new Map<string, number>();
const listeners = new Set<Listener>();
let tapCounter = 0;

function publish(jobId: string, saved: boolean): void {
  known.set(jobId, saved);
  for (const listener of Array.from(listeners)) {
    try {
      listener(jobId, saved);
    } catch {
      // One screen failing to update must not stop the others.
    }
  }
}

/** What the store believes, or `fallback` (usually the server's `saved`). */
export function isJobSaved(jobId: string, fallback = false): boolean {
  return known.get(jobId) ?? fallback;
}

/**
 * Record the server's answer from a job response. Ignored while a toggle
 * for that job is in flight, so a refetch cannot undo a tap mid-request.
 */
export function rememberSaved(jobId: string, saved: boolean | undefined): void {
  if (saved === undefined || latestTap.has(jobId)) return;
  if (known.get(jobId) !== saved) publish(jobId, saved);
}

/**
 * Forget every bookmark this phone knows, on sign-out. The store outlives
 * screens, so without this the next account signed in here would see the
 * last one's saved jobs until each job was fetched again. A request still in
 * flight finds its tap gone and changes nothing.
 */
export function forgetSavedJobs(): void {
  known.clear();
  latestTap.clear();
}

export function subscribeToSavedJobs(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function saveJob(jobId: string): Promise<SavedJobState> {
  return apiRequest<SavedJobState>(`/candidate/jobs/${jobId}/saved`, { method: 'PUT' });
}

export function unsaveJob(jobId: string): Promise<SavedJobState> {
  return apiRequest<SavedJobState>(`/candidate/jobs/${jobId}/saved`, { method: 'DELETE' });
}

export async function listSavedJobs(cursor?: string | null, limit = 20): Promise<SavedJobPage> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  const page = await apiRequest<SavedJobPage>(`/candidate/saved-jobs?${params.toString()}`);
  for (const item of page.items) rememberSaved(item.id, true);
  return page;
}

/**
 * Set a job's bookmark optimistically. Resolves with the final state;
 * rejects (after restoring the previous state) when the request fails and
 * no newer tap has superseded it.
 */
export async function setJobSaved(jobId: string, next: boolean): Promise<boolean> {
  const before = isJobSaved(jobId);
  const tap = ++tapCounter;
  latestTap.set(jobId, tap);
  publish(jobId, next);
  try {
    const state = next ? await saveJob(jobId) : await unsaveJob(jobId);
    if (latestTap.get(jobId) === tap) {
      latestTap.delete(jobId);
      publish(jobId, state.saved);
    }
    return state.saved;
  } catch (err) {
    if (latestTap.get(jobId) === tap) {
      latestTap.delete(jobId);
      publish(jobId, before);
      throw err;
    }
    // A newer tap owns this job's state now; its own request decides.
    return isJobSaved(jobId);
  }
}

/**
 * The bookmark for one job, kept in step with every other screen.
 * `initial` is the server's `saved` from the job response.
 */
export function useSavedJob(jobId: string, initial: boolean | undefined) {
  const [saved, setSaved] = useState(() => isJobSaved(jobId, initial ?? false));
  const [pending, setPending] = useState(false);

  useEffect(() => {
    rememberSaved(jobId, initial);
    setSaved(isJobSaved(jobId, initial ?? false));
    return subscribeToSavedJobs((id, value) => {
      if (id === jobId) setSaved(value);
    });
  }, [jobId, initial]);

  const toggle = useCallback(async () => {
    const next = !isJobSaved(jobId, saved);
    setPending(true);
    try {
      return await setJobSaved(jobId, next);
    } finally {
      setPending(false);
    }
  }, [jobId, saved]);

  return { saved, pending, toggle };
}

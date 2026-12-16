"use client";

import { useSyncExternalStore } from "react";

/** Grid and List are plain lists of people; Board is the drag and drop one. */
export type ApplicationsView = "grid" | "list" | "board";

const DEFAULT_VIEW: ApplicationsView = "grid";
const STORAGE_KEY = "bharatpath.employer.applications.view";

const listeners = new Set<() => void>();
// Also the fallback when the browser refuses storage.
let chosen: string | null = null;

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => void listeners.delete(onChange);
}

function read(): ApplicationsView {
  let saved = chosen;
  if (saved === null) {
    try {
      saved = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      saved = null;
    }
  }
  return saved === "list" || saved === "board" ? saved : DEFAULT_VIEW;
}

function save(view: ApplicationsView) {
  chosen = view;
  try {
    window.localStorage.setItem(STORAGE_KEY, view);
  } catch {
    // Kept for this visit only.
  }
  listeners.forEach((notify) => notify());
}

/** The view this browser was last left on; Grid until somebody changes it. */
export function useApplicationsView() {
  const view = useSyncExternalStore(subscribe, read, () => DEFAULT_VIEW);
  return [view, save] as const;
}

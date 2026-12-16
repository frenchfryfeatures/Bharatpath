"use client";

import { useSyncExternalStore } from "react";

/*
 * Notifications a person has deleted on this browser. The inbox has no delete
 * route, so this is kept in localStorage and shared by the bell's panel and
 * the full screen: deleting in one hides it in the other straight away.
 */

const KEY = "bharatpath-dismissed-notifications";
const NONE: ReadonlySet<string> = new Set();

let cache: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function read(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored)
      ? new Set(stored.filter((id): id is string => typeof id === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

function snapshot(): ReadonlySet<string> {
  cache ??= read();
  return cache;
}

function changed() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  // Another tab may have deleted something since this one last looked.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    cache = null;
    listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function dismissNotification(id: string) {
  const next = new Set(snapshot()).add(id);
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(Array.from(next).slice(-500)));
  } catch {
    // Storage can be unavailable in private browsing; dismissal still works in memory.
  }
  changed();
}

export function useDismissedNotifications(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, snapshot, () => NONE);
}

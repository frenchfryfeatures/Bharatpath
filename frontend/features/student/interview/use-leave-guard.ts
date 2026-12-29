"use client";

/**
 * Asks before an interview in progress is left (2026-12-25), in
 * `leave-interview-dialog.tsx`. Asked by a button of the interview's own, leaving
 * goes back to the interview page.
 */
import { useLeaveGuard as useGuard } from "@/hooks/use-leave-guard";

const HOME = "/student/interview";

export function useLeaveGuard(active: boolean) {
  const guard = useGuard(active);
  return { ...guard, ask: () => guard.ask(HOME) };
}

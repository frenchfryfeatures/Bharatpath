/**
 * How long to wait before asking again (`attempt` counts from 0): often at
 * first, when the answer usually comes, and less often after. The same as the
 * app's `utils/backoff.ts`.
 */
export function backoffDelay(attempt: number, startMs: number, maxMs: number, factor = 1.35): number {
  return Math.min(maxMs, Math.round(startMs * factor ** Math.max(0, attempt)));
}

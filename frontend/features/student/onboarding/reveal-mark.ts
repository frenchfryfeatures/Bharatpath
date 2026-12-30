/**
 * Whether this account's first score has been revealed in this browser.
 * `waiting`: they had none when we first asked, so the next one is their
 * first. An account that already had one is `seen` from the start.
 */
export type RevealMark = "waiting" | "seen";

/** Signing out deletes every key that names us or the session: this one must outlive it, or the reveal plays again. */
const keyOf = (userId: string) => `score-reveal:${userId}`;

export function getRevealMark(userId: string): RevealMark | null {
  try {
    const kept = window.localStorage.getItem(keyOf(userId));
    return kept === "waiting" || kept === "seen" ? kept : null;
  } catch {
    return null;
  }
}

export function setRevealMark(userId: string | null | undefined, mark: RevealMark): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(keyOf(userId), mark);
  } catch { /* A browser that keeps nothing: the score is simply shown. */ }
}

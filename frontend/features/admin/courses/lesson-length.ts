/** A lesson's video length, as the form types it and the server stores it. */

/** The server refuses more (`CreateCourseLessonRequest.duration_seconds`). */
export const MAX_LESSON_SECONDS = 14_400;

/** Null when the server would refuse it. */
export function toSeconds(minutes: string, seconds: string): number | null {
  const m = whole(minutes);
  const s = whole(seconds);
  if (m === null || s === null || s > 59) return null;
  const total = m * 60 + s;
  return total > 0 && total <= MAX_LESSON_SECONDS ? total : null;
}

export function fromSeconds(total: number) {
  return { minutes: String(Math.floor(total / 60)), seconds: String(total % 60) };
}

/** An empty box is zero; anything but digits is refused. */
function whole(text: string): number | null {
  const trimmed = text.trim();
  return /^\d*$/.test(trimmed) ? Number(trimmed) : null;
}

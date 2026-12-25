/** A question as shown: without the label a stand-in question writer adds. */
export function formatQuestionPrompt(raw: string): string {
  if (!raw) return '';
  const cleaned = raw.replace(/^Stub question \d+ \([a-f0-9]+\):\s*/i, '').trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function formatTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

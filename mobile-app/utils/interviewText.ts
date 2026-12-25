/** A question as shown: every word the server sent, its first letter raised. */
export function formatQuestionPrompt(raw: string): string {
  if (!raw) return '';
  const words = raw.trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function formatTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

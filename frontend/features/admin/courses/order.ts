/** `ids` with `id` moved to `index`, or null when nothing would move. */
export function moveTo(ids: readonly string[], id: string, index: number): string[] | null {
  const from = ids.indexOf(id);
  if (from < 0 || index < 0 || index >= ids.length || index === from) return null;
  const next = ids.filter((item) => item !== id);
  next.splice(index, 0, id);
  return next;
}

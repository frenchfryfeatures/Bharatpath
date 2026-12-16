export type Checkpoint = {
  id: string;
  number: number;
  name: string;
  bookmarked: boolean;
  saved_at: string;
  source: string;
  restored_from: number | null;
  current: boolean;
  partial: boolean;
  filename: string;
  layout: string;
  changed: string[];
  score: number | null;
  scored_at: string | null;
};
export type HistoryList = { items: Checkpoint[]; score_access: boolean };
export type Selection = { id: string; current_id: string };
export type Change = {
  section: string;
  status: 'added' | 'removed' | 'changed' | 'same';
  left: [string, boolean][];
  right: [string, boolean][];
};
export type Comparison = { rows: Change[]; structured: boolean };
export type Advice = {
  stronger: 'previous' | 'current' | 'similar';
  explanation: string;
  suggestion: string;
};
export type PreviewSection = {
  heading: string;
  entries: {
    title: string;
    meta: string[];
    paragraphs: string[];
    bullets: string[];
    tags: string[];
  }[];
};
export type DocumentView = {
  sections?: PreviewSection[];
  pages: string[];
  text: string;
  truncated: boolean;
  rendered?: boolean;
};
export type RestoreResult = { id: string; number: number; conflicts: string[] };
export const versionTitle = (item: Checkpoint) =>
  'V' + item.number + (item.name ? ' · ' + item.name : '');
export function origin(item: Checkpoint) {
  if (item.restored_from) return 'Restored from V' + item.restored_from;
  const sources: Record<string, string> = {
    PROFILE: 'Profile update',
    UPLOAD: 'Upload',
    BUILDER: 'Resume builder',
    PASTE: 'Pasted text',
    EDIT: 'Edited resume',
    MANUAL: 'Manual entry',
  };
  return sources[item.source] ?? 'Saved resume';
}
export function restoreMessage(item: Checkpoint) {
  const action = item.partial
    ? 'This older save has no full profile snapshot. Available resume details will be merged into your profile. Check the result for missing or duplicate entries.'
    : 'This will also restore shared professional details, including hidden entries. Changes made since this save may be replaced.';
  return (
    'A new primary version will use the original document from V' +
    item.number +
    ', including the contact details printed on it. ' +
    action +
    ' Your account details, past applications and existing score stay unchanged. No scoring credit will be used.'
  );
}
export function scoreChange(old: Checkpoint, current: Checkpoint) {
  if (old.score == null || current.score == null)
    return 'A difference is available when both versions have scores.';
  const delta = current.score - old.score;
  return delta === 0
    ? 'No score change'
    : (delta > 0 ? '+' : '') +
        delta +
        ' points from V' +
        old.number +
        ' to V' +
        current.number;
}
export const recommendation = (
  a: Advice,
  old: Checkpoint,
  current: Checkpoint,
) =>
  a.stronger === 'similar'
    ? 'Similar writing quality'
    : 'V' +
      (a.stronger === 'previous' ? old.number : current.number) +
      ' reads stronger';

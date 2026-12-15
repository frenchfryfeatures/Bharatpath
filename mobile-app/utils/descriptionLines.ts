/**
 * Finds the sub-headings in a job description, so they can be drawn bold (2026-12-15).
 *
 * A description reaches the screen as plain text, one block per line: the company's markup is
 * stripped before it is stored, so nothing says which line was a heading. The shape of the
 * lines does. The rule below was measured on the 1,184 company descriptions stored at the time
 * (about 49,000 lines) and is cautious on purpose -- drawing a list item bold is worse than
 * leaving a heading plain. What it looks for, strongest first:
 *
 *   - a line ending in a colon ("Responsibilities:") or in ALL CAPS ("ABOUT THE ROLE");
 *   - a Title Case line ("About the Team" -> "About the Team", "Key Responsibilities"), unless
 *     it sits in a run of three or more short lines, which is a list;
 *   - a sentence-case line only when it stands alone and begins like a heading ("What you'll do",
 *     "About the team", "Preferred qualifications"). Without that, short sentence-case lines
 *     were nearly all list items ("Parental leave options").
 *
 * A heading is short, has no sentence punctuation at its end, is not a list item or a link, and
 * has a line after it to introduce. Separately, "Label: value" lines get a bold label
 * ("Company: InMobi", "Client-first mindset: You build trust ...").
 *
 * This file exists twice, as `frontend/features/jobs/description-lines.ts` and
 * `mobile-app/utils/descriptionLines.ts`, and the copies must stay identical:
 * `mobile-app/tests/description-headings.cjs` loads both and fails if they read a text
 * differently. It imports nothing, so that test can run it as it is.
 */

export type DescriptionLine =
  | { kind: 'blank' }
  | { kind: 'heading'; text: string }
  | { kind: 'label'; label: string; rest: string }
  | { kind: 'text'; text: string };

const MAX_HEADING_CHARS = 80;
const MAX_HEADING_WORDS = 10;
const MAX_LABEL_WORDS = 4;
/** A list marker: a dash, a bullet, "1." or "a)". */
const BULLET = /^([-•·–—*▪●◦]|\d+[.)]|[a-z][.)])\s+/;
const SENTENCE_END = /[.,;!…]$/;
const LATIN = /[A-Za-z]/;
/** Left lower-case inside a Title Case heading ("Life at the Heart of Technology"). */
const SMALL_WORDS = new Set([
  'a', 'an', 'and', 'or', 'of', 'the', 'in', 'for', 'to', 'with', 'on', 'at', 'by', 'vs', 'is',
  'as', 'from', 'into', 'our', 'your', 'you', 'we', 'us', 'it', 'be', 'are', 'this', 'that',
  'will', 'do', 'can',
]);
const QUESTION_STARTERS = /^(about|what|who|why|how|where|when)\b/i;
const LEAD_STARTERS =
  /^(key|required|preferred|minimum|desired|basic|additional|nice to have|good to have|bonus|our|your|the (role|team|opportunity|position))\b/i;
/** Only as the whole of a short line: "Experience" is a heading, "Experience with Java" is not. */
const TOPIC_WORDS =
  /^(role|job|position|responsibilities|requirements|qualifications|skills|benefits|perks|compensation|salary|overview|summary|description|education|experience|location|team|company|mission|values|diversity|equal|disclaimer|note|apply|application)\b/i;

type Style = 'strong' | 'title' | 'sentence';

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Could this line be a heading at all? */
function isCandidate(line: string): boolean {
  if (line.length < 2 || line.length > MAX_HEADING_CHARS) return false;
  if (BULLET.test(line) || /https?:|www\./i.test(line)) return false;
  if (wordCount(line) > MAX_HEADING_WORDS) return false;
  const colon = line.indexOf(':');
  if (colon !== -1 && colon !== line.length - 1) return false; // "Company: Acme" is a label
  if (SENTENCE_END.test(line)) return false;
  // Scripts without capitals (Devanagari, Bengali, ...) give nothing to go on but the colon.
  if (!LATIN.test(line)) return line.endsWith(':');
  return /^[A-Z0-9"“(]/.test(line);
}

function styleOf(line: string): Style {
  if (line.endsWith(':')) return 'strong';
  const letters = line.replace(/[^A-Za-z]/g, '');
  if (letters.length > 1 && letters === letters.toUpperCase()) {
    // One short capitalised word is an acronym (SQL, AWS) or a code (GAQ427R213), not a heading.
    const lone = wordCount(line) === 1;
    return lone && (letters.length <= 4 || /\d/.test(line)) ? 'sentence' : 'strong';
  }
  const words = line.replace(/[()?]/g, '').split(/\s+/).filter(Boolean);
  const titled = words.every(
    (word, index) =>
      (index > 0 && SMALL_WORDS.has(word.toLowerCase())) || /[A-Z]/.test(word) || !LATIN.test(word),
  );
  return titled ? 'title' : 'sentence';
}

function startsLikeHeading(line: string): boolean {
  const words = wordCount(line);
  if (QUESTION_STARTERS.test(line)) return words <= 7;
  if (LEAD_STARTERS.test(line)) return words <= 5;
  return TOPIC_WORDS.test(line) && words <= 3;
}

function labelOf(line: string): { label: string; rest: string } | null {
  const match = /^([A-Z][^:.!?]{0,38}?):\s+(\S.*)$/.exec(line);
  if (!match) return null;
  const label = match[1];
  if (wordCount(label) > MAX_LABEL_WORDS) return null;
  if (label.split('(').length !== label.split(')').length) return null; // "Zscaler (NASDAQ: ZS)"
  return { label: `${label}:`, rest: match[2] };
}

/** The lines of a description, each marked as a heading, a label with its value, or plain text. */
export function describeLines(description: string): DescriptionLine[] {
  if (!description.trim()) return [];
  const raw = description.split(/\r?\n/).map((line) => line.trim());
  const filled: number[] = [];
  raw.forEach((line, index) => {
    if (line) filled.push(index);
  });
  const styles = filled.map((index) => (isCandidate(raw[index]) ? styleOf(raw[index]) : null));

  const headings = new Set<number>();
  let at = 0;
  while (at < filled.length) {
    const style = styles[at];
    if (!style) {
      at += 1;
    } else if (style === 'strong') {
      if (at < filled.length - 1) headings.add(filled[at]);
      at += 1;
    } else {
      // A run of short lines with no full stops: a heading or two over a paragraph, or a list.
      let end = at;
      while (end + 1 < filled.length && styles[end + 1] && styles[end + 1] !== 'strong') end += 1;
      const run = end - at + 1;
      if (end < filled.length - 1) {
        for (let k = at; k <= end; k += 1) {
          const line = raw[filled[k]];
          const title = styles[k] === 'title' && run <= 2;
          const sentence = styles[k] === 'sentence' && run === 1 && startsLikeHeading(line);
          if (title || sentence) headings.add(filled[k]);
        }
      }
      at = end + 1;
    }
  }

  const lines: DescriptionLine[] = raw.map((line, index) => {
    if (!line) return { kind: 'blank' };
    if (headings.has(index)) return { kind: 'heading', text: line };
    const label = labelOf(line);
    return label ? { kind: 'label', label: label.label, rest: label.rest } : { kind: 'text', text: line };
  });
  // Blank lines between paragraphs stay; at either end they only push the text away.
  while (lines.length && lines[0].kind === 'blank') lines.shift();
  while (lines.length && lines[lines.length - 1].kind === 'blank') lines.pop();
  return lines;
}

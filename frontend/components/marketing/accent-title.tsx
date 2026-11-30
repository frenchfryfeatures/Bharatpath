import { Fragment } from "react";

/**
 * The one heading treatment used across the marketing site: ink text with
 * the key words in violet over a hand-drawn swoosh ("Roles open right now").
 *
 * Mark the words to highlight with asterisks: "Roles open *right now*".
 * Without a marker, the last word is highlighted. The swoosh is kept for a
 * few headings only (`underline`), so it stays special.
 */
export function AccentTitle({ text, underline = false }: { text: string; underline?: boolean }) {
  const parts = text.includes("*") ? text.split("*") : splitLast(text);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="bp-accent">
            {part}
            {underline && <Swoosh />}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export function Swoosh() {
  return (
    <svg viewBox="0 0 240 16" fill="none" preserveAspectRatio="none" aria-hidden="true">
      <path d="M4 12C65 1 155 1 236 9" stroke="currentColor" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Plain text of a marked title, for places that need a string. */
export function plainTitle(text: string) {
  return text.replaceAll("*", "");
}

function splitLast(text: string) {
  const at = text.trimEnd().lastIndexOf(" ");
  return at < 0 ? ["", text, ""] : [text.slice(0, at + 1), text.slice(at + 1), ""];
}

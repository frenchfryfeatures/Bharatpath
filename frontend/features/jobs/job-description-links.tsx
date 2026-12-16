"use client";

import { type ReactNode, useState } from "react";

import { ConfirmModal } from "@/components/ui/confirm-modal";

import { describeLines } from "./description-lines";

type Segment =
  | { key: number; before: string; link: string; after: string; url: URL }
  | string;

function parseSegments(text: string): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'\\]+/gi)) {
    const start = match.index;
    const before = text.slice(cursor, start);
    cursor = start + match[0].length;
    let link = match[0].replace(/[.,!?;:]+$/, "");
    while (
      link.endsWith(")") &&
      link.split(")").length > link.split("(").length
    ) {
      link = link.slice(0, -1);
    }
    const after = match[0].slice(link.length);
    try {
      const url = new URL(link);
      if (url.username || url.password) {
        segments.push(before + match[0]);
      } else {
        segments.push({ key: start, before, link, after, url });
      }
    } catch {
      segments.push(before + match[0]);
    }
  }
  if (cursor < text.length) {
    segments.push(text.slice(cursor));
  }
  return segments;
}

export function JobDescriptionLinks({
  text,
  formatted,
}: {
  formatted?: boolean;
  text: string;
}) {
  const [pending, setPending] = useState<URL | null>(null);

  // Links inside one line; a link never spans lines.
  const withLinks = (line: string): ReactNode[] =>
    parseSegments(line).map((segment) =>
      typeof segment === "string" ? (
        !formatted ? (
          segment
        ) : (
          segment
            .split(/(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/g)
            .map((v, i) => {
              if (i % 2 === 0) return v;
              const n = v.startsWith("**") || v.startsWith("__") ? 2 : 1;
              return (
                <span
                  key={i}
                  className={
                    v.startsWith("__")
                      ? "underline"
                      : v.startsWith("**")
                        ? "font-bold"
                        : "italic"
                  }
                >
                  {v.slice(n, -n)}
                </span>
              );
            })
        )
      ) : (
        <span key={segment.key}>
          {segment.before}
          <button
            type="button"
            className="cursor-pointer break-all text-left text-blue-700 underline"
            onClick={() => setPending(segment.url)}
          >
            {segment.link}
          </button>
          {segment.after}
        </span>
      ),
    );

  // Sub-headings and "Label:" lead-ins are bold (see description-lines.ts for the rule).
  const parts: ReactNode[] = describeLines(text).map((line, index) => {
    if (line.kind === "blank")
      return <span key={index} className="block h-3" aria-hidden="true" />;
    if (
      line.kind === "heading" ||
      (formatted && line.kind === "text" && line.text.startsWith("## "))
    ) {
      return (
        <span
          key={index}
          className="mt-4 block font-bold text-[#0A1931] first:mt-0"
        >
          {withLinks(formatted ? line.text.replace(/^## /, "") : line.text)}
        </span>
      );
    }
    if (line.kind === "label") {
      return (
        <span key={index} className="block">
          <strong className="font-bold text-[#0A1931]">{line.label}</strong>{" "}
          {withLinks(line.rest)}
        </span>
      );
    }
    return (
      <span key={index} className="block">
        {withLinks(line.text)}
      </span>
    );
  });

  return (
    <>
      {parts}
      <ConfirmModal
        open={Boolean(pending)}
        title="Leave BharatPath?"
        description={
          pending ? "Open " + pending.hostname + " in a new tab?" : ""
        }
        cancelLabel="Stay here"
        confirmLabel="Open site"
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (pending)
            window.open(pending.href, "_blank", "noopener,noreferrer");
          setPending(null);
        }}
      />
    </>
  );
}

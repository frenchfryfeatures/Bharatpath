"use client";

import { useState } from "react";

import { ConfirmModal } from "@/components/ui/confirm-modal";

export function JobDescriptionLinks({ text }: { text: string }) {
  const [pending, setPending] = useState<URL | null>(null);
  let cursor = 0;
  const parts = Array.from(text.matchAll(/https?:\/\/[^\s<>"'\\]+/gi), (match) => {
    const start = match.index;
    const before = text.slice(cursor, start);
    cursor = start + match[0].length;
    let link = match[0].replace(/[.,!?;:]+$/, "");
    while (link.endsWith(")") && link.split(")").length > link.split("(").length) {
      link = link.slice(0, -1);
    }
    const after = match[0].slice(link.length);
    let url: URL;
    try {
      url = new URL(link);
      if (url.username || url.password) return before + match[0];
    } catch {
      return before + match[0];
    }
    return (
      <span key={start}>
        {before}
        <button
          type="button"
          className="cursor-pointer break-all text-left text-blue-700 underline"
          onClick={() => setPending(url)}
        >
          {link}
        </button>
        {after}
      </span>
    );
  });

  return (
    <>
      {parts}{text.slice(cursor)}
      <ConfirmModal
        open={Boolean(pending)}
        title="Leave BharatPath?"
        description={pending ? "Open " + pending.hostname + " in a new tab?" : ""}
        cancelLabel="Stay here"
        confirmLabel="Open site"
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (pending) window.open(pending.href, "_blank", "noopener,noreferrer");
          setPending(null);
        }}
      />
    </>
  );
}

"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import s from "./colorsheet02.module.css";

export function CopyHex({ hex }: { hex: string }) {
  const [feedback, setFeedback] = useState("");
  const copied = feedback === `Copied ${hex}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(hex);
      setFeedback(`Copied ${hex}`);
    } catch {
      setFeedback("Select the hex code to copy it manually.");
    }
  }

  return (
    <div className={s.hexRow}>
      <code>{hex}</code>
      <button
        type="button"
        className={s.copyButton}
        onClick={copy}
        aria-label={`Copy ${hex}`}
        title={feedback || "Copy hex code"}
      >
        {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      </button>
      <span role="status" className="sr-only">{feedback}</span>
    </div>
  );
}

"use client";

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { CODE_LENGTH, CodeBoxes } from "./code-boxes";

interface EmailedCodeProps {
  title: string;
  /** Where the code went, and what it is for. */
  children: ReactNode;
  code: string;
  onCode: (code: string) => void;
  onSubmit: () => void;
  submitLabel: string;
  busy?: boolean;
  /** Seconds before another may be asked for. */
  wait: number;
  onResend: () => void;
}

/** The emailed code on the sign-in page: for an email never confirmed, and for a new password. */
export function EmailedCode({ title, children, code, onCode, onSubmit, submitLabel, busy = false, wait, onResend }: Readonly<EmailedCodeProps>) {
  return (
    <form
      onSubmit={(event) => { event.preventDefault(); if (!busy && code.length === CODE_LENGTH) onSubmit(); }}
      noValidate
      className="space-y-4"
    >
      <div className="rounded-lg border border-[#e0e7ff] bg-[#eef2ff] p-3 text-sm text-[#3730a3]">
        <p className="font-semibold">{title}</p>
        <p className="mt-1 break-words text-xs">{children}</p>
      </div>

      <CodeBoxes label="Verification code" value={code} onChange={onCode} disabled={busy} autoFocus />

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onResend}
          disabled={busy || wait > 0}
          className="h-11 flex-1 rounded-lg border border-[#dfe2e8] bg-white text-xs font-semibold text-[#4b5563] hover:bg-[#f9fafb] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
        </button>
        <button
          type="submit"
          disabled={busy || code.length < CODE_LENGTH}
          className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[#17233a] text-sm font-semibold text-white hover:bg-[#223453] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

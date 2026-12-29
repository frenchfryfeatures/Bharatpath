"use client";

/** What the profile still needs, one chip each. Pressing one opens the form at that answer. */
import Link from "next/link";
import { Plus } from "lucide-react";

interface MissingChipsProps {
  fields: readonly { key: string; label: string }[];
  /** How many to name before "+2 more". */
  most?: number;
  /** Where each one leads: a button that calls `onPick`, or a link to `hrefFor`. */
  onPick?: (key: string) => void;
  hrefFor?: (key: string) => string;
}

const chip =
  "inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full bg-[#F7EFD6] px-3 py-1 text-left text-[13px] font-medium leading-[18px] text-[#7A5C0E] transition-colors hover:bg-[#F1E5BF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]";

export function MissingChips({ fields, most = Infinity, onPick, hrefFor }: Readonly<MissingChipsProps>) {
  const more = fields.length - most;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {fields.slice(0, most).map(({ key, label }) => {
        const spoken = `Add ${label.toLowerCase()}`;
        const words = (
          <>
            <Plus size={12} strokeWidth={2.5} aria-hidden="true" className="shrink-0" />
            <span className="min-w-0 break-words">{label}</span>
          </>
        );
        return hrefFor ? (
          <Link key={key} href={hrefFor(key)} aria-label={spoken} onClick={() => onPick?.(key)} className={chip}>{words}</Link>
        ) : (
          <button key={key} type="button" aria-label={spoken} onClick={() => onPick?.(key)} className={chip}>{words}</button>
        );
      })}
      {more > 0 && <span className="text-[13px] font-medium leading-[18px] text-[#5F6B80]">{`+${more} more`}</span>}
    </div>
  );
}

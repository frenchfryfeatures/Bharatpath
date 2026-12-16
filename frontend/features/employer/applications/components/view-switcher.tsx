"use client";

import { LayoutGrid, List, SquareKanban } from "lucide-react";

import type { ApplicationsView } from "../view-preference";

const VIEWS = [
  { value: "grid", label: "Grid", title: "Candidates as cards", Icon: LayoutGrid },
  { value: "list", label: "List", title: "Candidates as rows", Icon: List },
  {
    value: "board",
    label: "Board",
    title: "Columns by stage, with drag and drop",
    Icon: SquareKanban,
  },
] as const;

export function ViewSwitcher({
  value,
  onChange,
}: Readonly<{
  value: ApplicationsView;
  onChange: (value: ApplicationsView) => void;
}>) {
  return (
    <div
      role="group"
      aria-label="View"
      className="inline-flex rounded-[9px] border border-[#e1e5eb] bg-white p-0.5"
    >
      {VIEWS.map(({ value: view, label, title, Icon }) => (
        <button
          key={view}
          type="button"
          title={title}
          aria-pressed={value === view}
          onClick={() => onChange(view)}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[12px] font-semibold text-[#687384] transition-colors hover:text-[#151b2b] aria-pressed:bg-[#edf2fb] aria-pressed:text-[#28578f]"
        >
          <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

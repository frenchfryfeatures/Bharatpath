"use client";

import { useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  GripVertical,
  RotateCcw,
} from "lucide-react";
import type { BuilderStyle } from "@/store/student";

const labels: Record<string, string> = {
  summary: "Summary",
  experience: "Experience",
  projects: "Projects",
  education: "Education",
  achievements: "Achievements",
  other_sections: "Other sections",
  skills: "Skills",
  certifications: "Certifications",
  languages: "Languages",
  interests: "Interests",
};
const defaults = Object.keys(labels);
const action =
  "grid size-8 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-[#F1ECFC] hover:text-[#5944AC] disabled:opacity-30";
export function ResumeVisibility({
  style,
  columns,
  sidebarLeft,
  projects,
  disabled,
  onChange,
}: {
  columns: number;
  sidebarLeft: boolean;
  style: BuilderStyle;
  projects: { name: string }[];
  disabled: boolean;
  onChange: (style: BuilderStyle) => void;
}) {
  const custom = !!style.section_order?.length;
  const order = custom ? style.section_order! : defaults;
  const split = style.two_columns ?? (!custom && columns === 2);
  const side = new Set(style.sidebar_sections ?? defaults.slice(6));
  const groups = [
    order.filter((k) => !split || !side.has(k)),
    split ? order.filter((k) => side.has(k)) : [],
  ];
  const layout = (keys: string[], sidebar: string[], two: boolean) => {
    onChange({
      ...style,
      section_order: keys,
      sidebar_sections: sidebar,
      two_columns: two,
    });
  };
  const names = Array.from(
    new Set(projects.map((p) => p.name).filter(Boolean)),
  );
  const hidden = style.hidden_sections ?? [];
  const lists = useRef<(HTMLOListElement | null)[]>([]);
  type Position = { column: number; index: number };
  const [drag, setDrag] = useState<{ key: string; to: Position | null } | null>(
    null,
  );
  const [notice, setNotice] = useState("");
  function move(key: string, to: Position) {
    const { column, index } = to;
    if (disabled || index < 0 || groups[column][index] === key) return;
    const next = groups.map((items) => items.filter((k) => k !== key));
    next[column].splice(index, 0, key);
    const keys = next.flat();
    layout(keys, split ? next[1] : keys.filter((k) => side.has(k)), split);
    setNotice(
      labels[key] +
        " moved to " +
        (column ? "sidebar" : "main column") +
        ", position " +
        (index + 1),
    );
  }
  function toggle(field: "hidden_sections" | "hidden_projects", key: string) {
    const previous = style[field] ?? [];
    onChange({
      ...style,
      [field]: previous.includes(key)
        ? previous.filter((item) => item !== key)
        : [...previous, key],
    });
  }
  function target(x: number, y: number): Position | null {
    for (const [column, list] of lists.current.entries()) {
      if (!list) continue;
      const rect = list.getBoundingClientRect();
      if (
        x < rect.left - 5 ||
        x > rect.right + 5 ||
        y < rect.top - 38 ||
        y > rect.bottom + 30
      )
        continue;
      const items = Array.from(list.children).filter((el) =>
        el.hasAttribute("data-section"),
      );
      const index = items.findIndex((row) => {
        const box = row.getBoundingClientRect();
        return y <= box.top + box.height / 2;
      });
      const slot = index < 0 ? items.length : index;
      const from = groups[column].indexOf(drag?.key ?? "");
      return { column, index: from >= 0 && slot > from ? slot - 1 : slot };
    }
    return null;
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
        <span className="rounded-full bg-[#F1ECFC] px-2.5 py-1 text-[#5944AC]">
          {custom ? "Custom resume" : "Template layout"}
        </span>
        <button
          type="button"
          disabled={disabled || !custom}
          onClick={() => {
            onChange({
              ...style,
              section_order: undefined,
              two_columns: undefined,
              sidebar_sections: undefined,
            });
            setNotice("Template layout restored");
          }}
          className="flex items-center gap-1 text-[#5944AC] disabled:text-slate-400"
        >
          <RotateCcw size={14} />
          Reset layout
        </button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">Second column</span>
        <button
          type="button"
          role="switch"
          aria-label="Second column"
          aria-checked={split}
          disabled={disabled}
          onClick={() =>
            layout(
              [...order],
              order.filter((k) => side.has(k)),
              !split,
            )
          }
          className={
            "flex h-6 w-11 items-center rounded-full p-1 " +
            (split ? "justify-end bg-[#604AB7]" : "bg-slate-300")
          }
        >
          <span className="size-4 rounded-full bg-white" />
        </button>
      </div>
      <p className="text-xs leading-5 text-slate-600">
        {split ? "Drag to reorder or move between columns." : "Drag to reorder sections."} Hidden
        sections stay on your profile and are excluded from the PDF and scoring.
      </p>
      <span role="status" className="sr-only">
        {notice}
      </span>
      <div className={"grid gap-2 " + (split ? "grid-cols-2" : "grid-cols-1")}>
        {(split ? (sidebarLeft ? [1, 0] : [0, 1]) : [0]).map((column) => {
          const name = column ? "Sidebar" : "Main column";
          const items = groups[column];
          const position = drag?.to?.column === column ? drag.to.index : -1;
          const from = items.indexOf(drag?.key ?? "");
          return (
            <div
              key={column}
              className="flex min-w-0 flex-col rounded-xl border border-[#E7E0D4] bg-[#FAF8F5] p-1.5"
            >
              <h3 className="px-1 py-2 text-xs font-semibold text-slate-600">
                {name} · {items.length}
              </h3>
              <ol
                ref={(node) => {
                  lists.current[column] = node;
                }}
                aria-label={name}
                className={
                  "min-h-20 flex-1 space-y-1.5 rounded-lg " +
                  (position >= 0 ? "bg-[#EEE9FD]" : "")
                }
              >
                {!items.length && (
                  <li className="rounded-lg border border-dashed border-[#C6B9ED] p-3 text-center text-xs text-[#5944AC]">
                    Drop sections here
                  </li>
                )}
                {items.map((key, index) => {
                  const enabled = !hidden.includes(key);
                  const title = labels[key];
                  const marker =
                    position === index && from !== index
                      ? from >= 0 && from < index
                        ? "shadow-[inset_0_-3px_#6953BC]"
                        : "shadow-[inset_0_3px_#6953BC]"
                      : "";
                  return (
                    <li
                      data-section={key}
                      key={key}
                      className={
                        "rounded-lg border border-[#EAE5DD] bg-white p-1 " +
                        (drag?.key === key ? "opacity-50 " : "") +
                        marker
                      }
                    >
                      <div className="flex flex-wrap items-center">
                        <div
                          className={
                            "flex min-w-0 flex-1 items-center " +
                            (split ? "basis-full" : "basis-36")
                          }
                        >
                          <button
                            type="button"
                            disabled={disabled}
                            aria-label={"Reorder " + title}
                            title="Drag or use the arrow keys"
                            className={
                              action +
                              " touch-none select-none cursor-grab active:cursor-grabbing"
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                setDrag(null);
                                return;
                              }
                              if (
                                e.key === "ArrowUp" ||
                                e.key === "ArrowDown"
                              ) {
                                e.preventDefault();
                                move(key, {
                                  column,
                                  index: Math.min(
                                    items.length - 1,
                                    index + (e.key === "ArrowUp" ? -1 : 1),
                                  ),
                                });
                              }
                            }}
                            onPointerDown={(e) => {
                              if (e.button !== 0 || !e.isPrimary) return;
                              e.currentTarget.setPointerCapture(e.pointerId);
                              setDrag({ key, to: null });
                            }}
                            onPointerMove={(e) => {
                              if (
                                !drag ||
                                !e.currentTarget.hasPointerCapture(e.pointerId)
                              )
                                return;
                              const pane =
                                e.currentTarget.closest(".overflow-y-auto");
                              if (pane) {
                                const rect = pane.getBoundingClientRect();
                                pane.scrollBy(
                                  0,
                                  e.clientY < rect.top + 40
                                    ? -14
                                    : e.clientY > rect.bottom - 40
                                      ? 14
                                      : 0,
                                );
                              }
                              setDrag({
                                key,
                                to: target(e.clientX, e.clientY),
                              });
                            }}
                            onLostPointerCapture={() => setDrag(null)}
                            onPointerUp={(e) => {
                              if (
                                drag?.to &&
                                e.currentTarget.hasPointerCapture(e.pointerId)
                              ) {
                                const to = target(e.clientX, e.clientY);
                                if (to) move(key, to);
                              }
                              setDrag(null);
                            }}
                          >
                            <GripVertical size={16} />
                          </button>
                          <span
                            className={
                              "min-w-0 flex-1 text-xs font-semibold [overflow-wrap:anywhere] " +
                              (enabled ? "text-[#15243B]" : "text-slate-500")
                            }
                          >
                            {title}
                          </span>
                        </div>
                        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end">
                          <button
                            type="button"
                            aria-label={"Move " + title + " up"}
                            className={action}
                            disabled={disabled || !index}
                            onClick={() =>
                              move(key, { column, index: index - 1 })
                            }
                          >
                            <ChevronUp size={15} />
                          </button>
                          <button
                            type="button"
                            aria-label={"Move " + title + " down"}
                            className={action}
                            disabled={disabled || index === items.length - 1}
                            onClick={() =>
                              move(key, { column, index: index + 1 })
                            }
                          >
                            <ChevronDown size={15} />
                          </button>
                          {split && (
                            <button
                              type="button"
                              aria-label={
                                "Move " +
                                title +
                                " to " +
                                (column ? "main column" : "sidebar")
                              }
                              title={
                                column
                                  ? "Move to main column"
                                  : "Move to sidebar"
                              }
                              className={action}
                              disabled={disabled}
                              onClick={() =>
                                move(key, {
                                  column: 1 - column,
                                  index: groups[1 - column].length,
                                })
                              }
                            >
                              <ArrowLeftRight size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            role="switch"
                            aria-label={"Include " + title}
                            aria-checked={enabled}
                            disabled={disabled}
                            onClick={() => toggle("hidden_sections", key)}
                            className="flex h-8 w-8 items-center"
                          >
                            <span
                              className={
                                "flex h-[18px] w-8 rounded-full p-[3px] " +
                                (enabled
                                  ? "justify-end bg-[#604AB7]"
                                  : "bg-slate-300")
                              }
                            >
                              <span className="size-3 rounded-full bg-white shadow-sm" />
                            </span>
                          </button>
                        </div>
                      </div>
                      {key === "projects" && enabled && names.length > 0 && (
                        <details className="px-1 pb-2 text-xs">
                          <summary className="cursor-pointer font-medium text-[#5944AC]">
                            Choose projects (
                            {
                              names.filter(
                                (name) =>
                                  !style.hidden_projects?.includes(name),
                              ).length
                            }
                            /{names.length})
                          </summary>
                          {names.map((name) => (
                            <label
                              key={name}
                              className="mt-2 flex items-center gap-2 break-words text-slate-700"
                            >
                              <input
                                type="checkbox"
                                className="size-4 shrink-0 accent-[#604AB7]"
                                checked={!style.hidden_projects?.includes(name)}
                                disabled={disabled}
                                onChange={() => toggle("hidden_projects", name)}
                              />
                              <span className="min-w-0 [overflow-wrap:anywhere]">
                                {name}
                              </span>
                            </label>
                          ))}
                        </details>
                      )}
                    </li>
                  );
                })}
                {position === items.length && items.length > 0 && (
                  <li className="h-1 rounded bg-[#6953BC]" />
                )}
              </ol>
            </div>
          );
        })}
      </div>
    </div>
  );
}

"use client";

/** Short names added one by one and shown as badges: skills, technologies, interests. A pasted list is split. */
import { useId, useState } from "react";
import { Plus, X } from "lucide-react";

import { fieldBorder, fieldClass } from "@/features/student/onboarding/components/ui";
import { withArticle } from "@/lib/format/labels";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { useGetBuilderSkillsQuery } from "@/store/student";

export function BadgeListField({
  label, singular, plural = label.toLowerCase(), value, onChange, maxItems, maxLength, suggest = false, placeholder, hint, error, listLabel, addButton = false,
}: {
  label: string; singular: string;
  /** What several are called, when the label is not that word. */
  plural?: string;
  value: string[]; onChange: (value: string[]) => void; maxItems: number; maxLength: number;
  /** Offer skill names as the user types. Anything typed can still be added. */
  suggest?: boolean;
  placeholder?: string; hint?: string;
  /** What the page says is wrong. A problem with what was just typed is said in its place. */
  error?: string;
  /** Written above the badges. */
  listLabel?: string;
  /** An "Add" button beside the box, for people who do not think of Enter. */
  addButton?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const problem = message || error;

  // Only the part after the last comma is still being typed.
  const typing = (draft.split(",").pop() ?? "").trim();
  const term = useDebouncedValue(typing, 200);
  const { data, isError } = useGetBuilderSkillsQuery(term, { skip: !suggest || !open || term.length < 2 });
  const known = (names: string[], name: string) => names.some((existing) => existing.toLocaleLowerCase() === name.toLocaleLowerCase());
  const suggestions = suggest && open && !isError && typing.length >= 2 ? (data ?? []).filter((name) => !known(value, name)) : [];

  const add = (text = draft) => {
    // An achievement is a sentence, and may hold a comma.
    const parts = text.split(singular === "achievement" ? /\r?\n/ : /[,\r\n]+/).map((part) => part.trim()).filter(Boolean);
    if (!parts.length) return;
    const next = [...value];
    for (const part of parts) {
      if (part.length > maxLength) { setMessage(`Keep each ${singular} under ${maxLength} characters.`); return; }
      if (known(next, part)) continue;
      if (next.length >= maxItems) { setMessage(`You can add up to ${maxItems} ${plural}.`); return; }
      next.push(part);
    }
    if (next.length !== value.length) onChange(next);
    setDraft("");
    setMessage("");
    setActive(-1);
  };
  // A suggestion replaces the part being typed; anything before a comma is added with it.
  const pick = (name: string) => add([...draft.split(",").slice(0, -1), name].join(","));

  const badges = value.length > 0 && (
    <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label={listLabel ?? `Added ${plural}`}>
      {value.map((item, index) => (
        <li key={`${item}-${index}`} className="flex max-w-full items-center gap-1 rounded-full border border-[#D6C9F0] bg-[#F1EAF7] py-1 pl-3 pr-1 text-[13px] font-medium text-[#4A3E8F]">
          <span className="min-w-0 break-words">{item}</span>
          <button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(value.filter((_, position) => position !== index))}
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-[#E2D6F5] focus-visible:outline-2 focus-visible:outline-[#5F4DB2]">
            <X size={13} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {listLabel && badges && <div className="mb-2 space-y-1.5"><p className="m-0 text-[13px] font-semibold text-[#0A1931]">{listLabel}</p>{badges}</div>}
      <label htmlFor={id} className="text-[13px] font-semibold text-[#0A1931]">{label}</label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          {/* No `maxLength`: it is one item's limit, and a pasted list would be cut in silence. `add` checks each. */}
          <input id={id} className={`${fieldClass} ${fieldBorder(Boolean(problem))}`} value={draft}
            placeholder={placeholder ?? (suggest ? `Search or type ${withArticle(singular)}, then press Enter` : `Type ${withArticle(singular)} and press Enter`)}
            role={suggest ? "combobox" : undefined} aria-autocomplete={suggest ? "list" : undefined}
            aria-expanded={suggest ? suggestions.length > 0 : undefined} aria-controls={suggest ? `${id}-list` : undefined}
            aria-activedescendant={suggestions[active] ? `${id}-list-${active}` : undefined} autoComplete="off"
            aria-describedby={[hint && `${id}-hint`, problem && `${id}-error`].filter(Boolean).join(" ") || undefined} aria-invalid={Boolean(problem) || undefined}
            onChange={(event) => { setDraft(event.target.value); setMessage(""); setOpen(true); setActive(-1); }}
            onFocus={() => setOpen(true)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (suggestions[active]) pick(suggestions[active]);
                else add();
              } else if (event.key === "ArrowDown" && suggestions.length) {
                event.preventDefault();
                setActive((index) => Math.min(index + 1, suggestions.length - 1));
              } else if (event.key === "ArrowUp" && suggestions.length) {
                event.preventDefault();
                setActive((index) => Math.max(index - 1, -1));
              } else if (event.key === "Escape" && suggestions.length) {
                // Closes the names, and not the panel this may be in.
                event.stopPropagation();
                setOpen(false);
              }
            }}
            onBlur={() => { setOpen(false); add(); }} />
          {suggestions.length > 0 && <ul id={`${id}-list`} role="listbox" aria-label={`Suggested ${plural}`}
            className="absolute left-0 right-0 top-full z-30 m-0 mt-1 max-h-64 list-none overflow-y-auto rounded-xl border border-[#E7E0D4] bg-white p-1 shadow-lg">
            {suggestions.map((name, index) => (
              <li key={name} id={`${id}-list-${index}`} role="option" aria-selected={index === active}
                // Keeps the box focused, so leaving it does not add the half-typed text first.
                onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => pick(name)}
                className={`cursor-pointer rounded-lg px-3 py-2 text-[14px] font-medium text-[#0A1931] ${index === active ? "bg-[#F7F4FC]" : ""}`}>
                {name}
              </li>
            ))}
          </ul>}
        </div>
        {addButton && (
          <button type="button" disabled={!draft.trim()} onClick={() => add()}
            className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[#CFC3EE] bg-white px-4 text-[14px] font-semibold text-[#5F4DB2] transition-colors hover:bg-[#F7F4FC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none">
            <Plus size={15} aria-hidden="true" /> Add
          </button>
        )}
      </div>
      {hint && <p id={`${id}-hint`} className="m-0 text-[13px] leading-[19px] text-[#5F6B80]">{hint}</p>}
      {problem && <p id={`${id}-error`} role="alert" className="m-0 text-[12px] font-medium text-[#993A22]">{problem}</p>}
      {!listLabel && badges && <div className="mt-1">{badges}</div>}
    </div>
  );
}

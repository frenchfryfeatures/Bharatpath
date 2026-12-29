"use client";

/** How the resume looks: its template, font, colour and photo, and the order of its sections. */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Info } from "lucide-react";

import type { ResumeChange } from "@/lib/resume/draft-changes";
import type { BuilderAccent, BuilderDraft, BuilderFont, BuilderStyle, BuilderTemplate } from "@/store/student";
import { changesTo } from "./resume-draft-changes";
import { ResumeStylePanel } from "./resume-style-panel";
import { ResumeVisibility } from "./resume-visibility";
import { TemplatePreview } from "./template-preview";

/** The templates whose second column is on the left. */
const SIDEBAR_LEFT = ["sidebar", "timeline", "prestige", "spotlight"];
const TEXT_BUTTON = "min-h-11 cursor-pointer self-start text-[14px] font-semibold text-[#5F4DB2] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[#5F4DB2]";

export interface LookProps {
  draft: BuilderDraft;
  catalogue: {
    data?: { version?: string; templates: BuilderTemplate[]; fonts?: BuilderFont[]; accents?: BuilderAccent[] };
    isLoading?: boolean; isError?: boolean; refetch?: () => unknown;
  };
  changes: ResumeChange[];
  disabled: boolean;
  onChange: (look: Partial<Pick<BuilderDraft, "template_key" | "style">>) => void;
  onAddPhoto: () => void;
}

/** The first page of the builder. */
export function TemplatePage({ about, ...look }: LookProps & { about: string[] }) {
  const { draft, catalogue, changes, disabled, onChange } = look;
  const template = catalogue.data?.templates.find((item) => item.key === draft.template_key);
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-1.5">
        <h2 className="text-[24px] font-semibold leading-[30px] tracking-[-0.01em] text-[#0A1931]">Choose your template</h2>
        <InfoHint label="About templates">{about.map((words) => <span key={words} className="block [&+&]:mt-2">{words}</span>)}</InfoHint>
      </div>
      <LookBoxes {...look} intro={template && (
        <div>
          <h3 className="text-[17px] font-semibold leading-6 text-[#0A1931]">{template.name}</h3>
          <p className="mt-1 text-[14px] leading-[21px] text-[#3A4761]">{template.description}</p>
        </div>
      )} />
      <details className="group rounded-[14px] border border-[#E7E0D4] bg-white">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-[14px] px-4 text-[15px] font-semibold text-[#0A1931] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] [&::-webkit-details-marker]:hidden">
          Section order
          <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-[#5F4DB2] transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="space-y-3 px-4 pb-4">
          <ResumeVisibility columns={template?.columns ?? 1} sidebarLeft={SIDEBAR_LEFT.includes(draft.template_key)} style={draft.style} disabled={disabled}
            onChange={(style: BuilderStyle) => onChange({ style })} />
        </div>
      </details>
      {changesTo(changes, ["Columns", "Section order"], true)}
    </div>
  );
}

/** The templates and the look, on the first page and in "Change template". */
export function LookBoxes({ draft, catalogue, changes, disabled, onChange, onAddPhoto, intro }: LookProps & { intro?: ReactNode }) {
  const group = useId();
  const { templates = [], fonts = [], accents = [] } = catalogue.data ?? {};
  const { style } = draft;
  const custom = Boolean(style.section_order?.length);
  const columns = (template: BuilderTemplate, chosen: boolean) => {
    const two = chosen && custom ? style.two_columns : template.columns === 2;
    return `${chosen && custom ? "Custom · " : ""}${two ? "Two column" : "One column"}`;
  };
  return (
    <div className="space-y-5">
      {catalogue.isLoading && !templates.length && <p role="status" className="text-[14px] text-[#5F6B80]">Loading templates…</p>}
      {catalogue.isError && !templates.length && <button type="button" className={TEXT_BUTTON} onClick={() => void catalogue.refetch?.()}>Retry loading templates</button>}
      <fieldset disabled={disabled} className="min-w-0 border-0 p-0">
        <legend className="sr-only">Resume template</legend>
        <div className="scrollbar-thin -mx-1 flex snap-x scroll-px-1 gap-3 overflow-x-auto px-1 pb-2 pt-1">
          {templates.map((template) => {
            const chosen = template.key === draft.template_key;
            return (
              <label key={template.key} className="group relative flex w-[140px] shrink-0 cursor-pointer snap-start flex-col items-center has-[:disabled]:cursor-not-allowed sm:w-[152px]">
                <input type="radio" name={group} checked={chosen} className="sr-only" onChange={() => onChange({ template_key: template.key })} />
                <span className={`relative block w-full rounded-[14px] border-[1.5px] p-2 transition-colors group-has-[:focus-visible]:outline-2 group-has-[:focus-visible]:outline-offset-2 group-has-[:focus-visible]:outline-[#5F4DB2] motion-reduce:transition-none ${chosen ? "border-[#5F4DB2] bg-[#F1EAF7]" : "border-[#E7E0D4] bg-white group-hover:border-[#5F4DB2]"}`}>
                  <TemplatePreview templateKey={template.key} name={template.name} version={catalogue.data?.version ?? ""} first={chosen} />
                  {chosen && <span className="absolute right-3 top-3 grid size-[22px] place-items-center rounded-full bg-[#5F4DB2] text-white"><Check size={13} strokeWidth={2.5} aria-hidden="true" /></span>}
                </span>
                <span className={`mt-2 break-words text-center text-[14px] font-medium leading-5 ${chosen ? "text-[#5F4DB2]" : "text-[#3A4761]"}`}>{template.name}</span>
                <span className="mt-1 rounded-full bg-[#F7F4EC] px-2 py-0.5 text-center text-[11px] font-medium leading-4 text-[#5F6B80]">{columns(template, chosen)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {changesTo(changes, ["Layout", "Template"], true)}
      {intro}
      <ResumeStylePanel template={templates.find((item) => item.key === draft.template_key)} fonts={fonts} accents={accents} style={style}
        photoAvailable={draft.photo_available} disabled={disabled} onChange={(next) => onChange({ style: next })} onAddPhoto={onAddPhoto}
        changed={(label) => changesTo(changes, [label])} />
    </div>
  );
}

/** An (i) that explains a control: opens on hover or focus, and on tap where there is no hover. */
function InfoHint({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <span ref={ref} className="relative inline-flex"
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setOpen(true); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") setOpen(false); }}>
      <button type="button" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
        onClick={() => setOpen(true)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
        className="grid size-8 cursor-pointer place-items-center rounded-full text-[#5F4DB2] transition-colors hover:bg-[#F1EAF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/40">
        <Info size={18} aria-hidden="true" />
      </button>
      {open && (
        // The padding, not a margin, so the pointer can travel into the box without leaving.
        <span id={id} role="tooltip" className="absolute right-0 top-full z-20 w-64 pt-1.5">
          <span className="block rounded-xl border border-[#E7E0D4] bg-white p-3 text-left text-[13px] font-normal leading-5 text-[#3A4761] shadow-[0_10px_24px_rgba(10,25,49,0.12)]">{children}</span>
        </span>
      )}
    </span>
  );
}

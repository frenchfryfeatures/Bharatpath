"use client";

import Link from "next/link";
import { useId } from "react";
import { Check, ImageIcon } from "lucide-react";

import type { BuilderAccent, BuilderFont, BuilderStyle, BuilderTemplate } from "@/store/student";

/**
 * The resume's look: font, accent colour and whether the profile photo is
 * printed. `null` font or accent means "the template's own", which is what a
 * new draft starts with. The photo is off unless the candidate turns it on,
 * and it is printed only in the resume itself -- never on a card or a list.
 */
export function ResumeStylePanel({
  template,
  fonts,
  accents,
  style,
  photoAvailable,
  disabled = false,
  onChange,
  photoHref = "/student/profile",
}: {
  template?: BuilderTemplate;
  fonts: BuilderFont[];
  accents: BuilderAccent[];
  style: BuilderStyle;
  photoAvailable: boolean;
  disabled?: boolean;
  onChange: (next: BuilderStyle) => void;
  photoHref?: string;
}) {
  const fontId = useId();
  const photoId = useId();
  const effectiveFont = style.font ?? template?.font ?? "";
  const effectiveAccent = style.accent ?? template?.accent ?? null;
  const photoSupported = template?.supports_photo ?? true;
  const serif = fonts.filter((font) => font.category === "serif");
  const sans = fonts.filter((font) => font.category !== "serif");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fontId} className="text-[13px] font-semibold text-[#3A4761]">Font</label>
        <select
          id={fontId}
          value={style.font ?? ""}
          disabled={disabled || fonts.length === 0}
          onChange={(event) => onChange({ ...style, font: event.target.value || null })}
          className="h-10 rounded-xl border border-[#DDD6C7] bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2] disabled:opacity-60"
          style={effectiveFont ? { fontFamily: `"${effectiveFont}", system-ui, sans-serif` } : undefined}
        >
          <option value="">Template default{template ? ` (${template.font})` : ""}</option>
          {sans.length > 0 && (
            <optgroup label="Sans serif">
              {sans.map((font) => <option key={font.family} value={font.family}>{font.family}</option>)}
            </optgroup>
          )}
          {serif.length > 0 && (
            <optgroup label="Serif">
              {serif.map((font) => <option key={font.family} value={font.family}>{font.family}</option>)}
            </optgroup>
          )}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-[#3A4761]">Accent colour</span>
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Accent colour">
          <button
            type="button"
            role="radio"
            aria-checked={style.accent === null}
            disabled={disabled}
            onClick={() => onChange({ ...style, accent: null })}
            className={`h-8 rounded-full border px-3 text-[12px] font-medium transition disabled:opacity-60 ${style.accent === null ? "border-[#5F4DB2] bg-[#F1EAF7] text-[#5F4DB2]" : "border-[#DDD6C7] bg-white text-[#3A4761] hover:border-[#5F4DB2]"}`}
          >
            Template default
          </button>
          {accents.map((accent) => {
            const selected = effectiveAccent === accent.key && style.accent !== null;
            return (
              <button
                key={accent.key}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={accent.name}
                title={accent.name}
                disabled={disabled}
                onClick={() => onChange({ ...style, accent: accent.key })}
                className={`grid size-8 place-items-center rounded-full ring-offset-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2] disabled:opacity-60 ${selected ? "ring-2 ring-[#5F4DB2]" : ""}`}
                style={{ backgroundColor: accent.hex }}
              >
                {selected && <Check size={14} className="text-white" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-[#EFE9DC] bg-[#FFFCF7] p-3">
        <div className="flex items-center gap-3">
          <ImageIcon size={18} className="shrink-0 text-[#5F4DB2]" aria-hidden="true" />
          <label htmlFor={photoId} className="mr-auto text-[13px] font-semibold text-[#3A4761]">Show my profile photo on this resume</label>
          <button
            id={photoId}
            type="button"
            role="switch"
            aria-checked={style.show_photo}
            disabled={disabled || (!photoAvailable && !style.show_photo) || !photoSupported}
            onClick={() => onChange({ ...style, show_photo: !style.show_photo })}
            className={`relative h-6 w-11 shrink-0 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2] disabled:cursor-not-allowed disabled:opacity-50 ${style.show_photo ? "bg-[#5F4DB2]" : "bg-[#D6D0C4]"}`}
          >
            <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${style.show_photo ? "left-[22px]" : "left-0.5"}`} />
          </button>
        </div>
        <p className="text-[12px] leading-5 text-[#5F6B80]">
          Optional. Your photo is printed only in this resume, and only if you switch it on.
          {!photoAvailable && (
            <> You have not added a profile photo yet. <Link href={photoHref} className="font-semibold text-[#5F4DB2] underline">Add one on your profile</Link>.</>
          )}
          {photoAvailable && style.show_photo && " Employers see it when they open your resume."}
        </p>
      </div>
    </div>
  );
}

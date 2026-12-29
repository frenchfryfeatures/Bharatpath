"use client";

import { useEffect, useEffectEvent, useId, useState, type ReactNode } from "react";
import { Check, ImageIcon } from "lucide-react";

import { ProfilePhotoCard } from "@/components/profile-image/profile-photo-card";
import { Modal } from "@/components/ui/modal";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import { useGetProfileImageQuery } from "@/store/api/profile-image-api";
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
  onAddPhoto,
  changed,
}: {
  template?: BuilderTemplate;
  fonts: BuilderFont[];
  accents: BuilderAccent[];
  style: BuilderStyle;
  photoAvailable: boolean;
  disabled?: boolean;
  onChange: (next: BuilderStyle) => void;
  /** Opens `ResumePhotoDialog`. */
  onAddPhoto: () => void;
  /** What the draft changed on the font, the colour or the photo. */
  changed?: (label: string) => ReactNode;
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
        <SelectDropdown
          id={fontId}
          ariaLabel="Font"
          value={style.font ?? ""}
          disabled={disabled || fonts.length === 0}
          onChange={(font) => onChange({ ...style, font: font || null })}
          options={[
            {value:"",label:"Template default"+(template?" ("+template.font+")":""),fontFamily:effectiveFont||undefined},
            ...sans.map(({family})=>({value:family,label:family,group:"Sans serif",fontFamily:family})),
            ...serif.map(({family})=>({value:family,label:family,group:"Serif",fontFamily:family})),
          ]}
        />
        {changed?.("Font")}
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
        {changed?.("Colour")}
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
          {photoAvailable && style.show_photo && " Employers see it when they open your resume."}
        </p>
        {!photoAvailable && (
          <button type="button" disabled={disabled} onClick={onAddPhoto}
            className="min-h-11 cursor-pointer self-start rounded-lg text-[14px] font-semibold text-[#5F4DB2] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:opacity-50">
            Add a profile photo
          </button>
        )}
        {changed?.("Photo")}
      </div>
    </div>
  );
}

/** Their profile photo, added without leaving the resume. It is on the resume only once they switch it on. */
export function ResumePhotoDialog({ open, name, photoAvailable, onClose, onPhotoChanged }: {
  open: boolean;
  /** For the letters shown while there is no photo. */
  name: string;
  photoAvailable: boolean;
  onClose: () => void;
  /** They added one, or removed the one there was. */
  onPhotoChanged: (available: boolean) => void;
}) {
  const [asked, setAsked] = useState(open);
  if (open && !asked) setAsked(true);
  const { data } = useGetProfileImageQuery("photo", { skip: !asked });
  const available = data && Boolean(data.url);
  const tell = useEffectEvent((now: boolean) => { if (now !== photoAvailable) onPhotoChanged(now); });
  useEffect(() => { if (available !== undefined) tell(available); }, [available]);
  return (
    <Modal open={open} variant="student" title="Add a profile photo" onClose={onClose}>
      <ProfilePhotoCard embedded name={name || undefined} />
    </Modal>
  );
}

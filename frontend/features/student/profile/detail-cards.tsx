"use client";

/**
 * Profile details as it is read: how much is done, what must still be filled,
 * and each part with its required answers marked. The app has the same page.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, Pencil, Plus } from "lucide-react";

import type { StructuredResume } from "@/components/resume/structured-resume";
import { MissingChips } from "@/features/student/components/missing-chips";
import { describeFact } from "./career-api";
import type { DetailRow } from "./detail-rows";

const CARD = "scroll-mt-24 rounded-[18px] border border-[#E7E0D4] bg-white p-4 sm:p-5";
const EDIT = "relative inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[14px] font-semibold text-[#5F4DB2] hover:text-[#4A3E8F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]";
const MUTED = "m-0 text-[13px] leading-[19px] text-[#5F6B80]";
const LINK = "font-semibold text-[#5F4DB2] underline underline-offset-2";
const AMBER = "inline-flex items-center gap-1 rounded-full bg-[#F7EFD6] px-2.5 py-0.5 text-[12px] font-medium leading-4 text-[#7A5C0E]";
const leftOf = (count: number) => `${count} required ${count === 1 ? "detail" : "details"} left`;

/** "Complete", or how many it still needs. */
export const SectionStatus = ({ needed }: { needed: number }) => needed
  ? <span className={AMBER}>{`${needed} needed`}</span>
  : <span className="inline-flex items-center gap-1 text-[13px] font-medium leading-[18px] text-[#1F6B45]"><CheckCircle2 size={15} aria-hidden="true" />Complete</span>;

export function ProfileSummary({ percent, missing, onAdd }: {
  percent: number; missing: readonly { key: string; label: string }[]; onAdd: (key: string) => void;
}) {
  const done = !missing.length;
  return (
    <section aria-label="Profile completed" className={`${CARD} space-y-3`}>
      <div className="flex items-center gap-2">
        <h2 className="m-0 min-w-0 flex-1 text-[17px] font-semibold leading-6 text-[#0A1931]">{done ? "Your profile is complete" : `Your profile is ${percent}% complete`}</h2>
        {done && <CheckCircle2 size={22} aria-hidden="true" className="shrink-0 text-[#1F6B45]" />}
      </div>
      <div role="progressbar" aria-label="Profile completed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-[#F0EBDF]">
        <div className={`h-full rounded-full ${done ? "bg-[#1F6B45]" : "bg-[#5F4DB2]"}`} style={{ width: `${percent}%` }} />
      </div>
      <p className={MUTED}>{done ? "All the required details are filled in." : `${leftOf(missing.length)}. Add them to complete your profile.`}</p>
      {!done && <MissingChips fields={missing} onPick={onAdd} />}
    </section>
  );
}

/** `needed`: left out where nothing in it is ever needed. */
export function SectionCard({ id, title, needed, onEdit, children }: { id?: string; title: string; needed?: number; onEdit: () => void; children: ReactNode }) {
  return (
    <section id={id} aria-label={title} className={`${CARD} space-y-2`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 text-[16px] font-semibold leading-[22px] text-[#0A1931]">{title}</h2>
          {needed ? <p className="m-0 text-[13px] font-medium leading-[18px] text-[#7A5C0E]">{leftOf(needed)}</p> : needed === 0 && <SectionStatus needed={0} />}
        </div>
        <button type="button" aria-label={`Edit ${title}`} onClick={onEdit} className={EDIT}><Pencil size={14} aria-hidden="true" />Edit</button>
      </div>
      {children}
    </section>
  );
}

export const DetailSection = ({ id, title, rows, onEdit, onAdd }: { id?: string; title: string; rows: DetailRow[]; onEdit: () => void; onAdd: (key: string) => void }) => (
  <SectionCard id={id} title={title} needed={rows.some((row) => row.required) ? rows.filter((row) => row.needed).length : undefined} onEdit={onEdit}>
    <DetailRows rows={rows} onAdd={onAdd} />
  </SectionCard>
);

/** An empty answer says whether it is needed, and pressing its line opens the form there. */
export function DetailRows({ rows, onAdd }: { rows: DetailRow[]; onAdd: (key: string) => void }) {
  return (
    <dl className="m-0 divide-y divide-[#F0EBDF]">
      {rows.map((row, index) => (
        <div key={index} id={row.key === "headline" ? "profile-headline" : undefined}
          className={`relative scroll-mt-24 gap-x-6 py-2.5 sm:grid sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:items-center ${row.value ? "" : "flex min-h-11 items-center justify-between rounded-lg hover:bg-[#FBF9FE]"}`}>
          <dt className="text-[14px] leading-5 text-[#5F6B80]">
            {row.label}
            {row.required && <span aria-hidden="true" className="text-[#993A22]"> *</span>}
          </dt>
          <dd className="m-0 min-w-0 text-[14px] font-medium leading-5 text-[#0A1931] [overflow-wrap:anywhere]">
            {row.value ?? (
              <button type="button" aria-label={`Add ${row.label.toLowerCase()}, ${row.required ? "required" : "optional"}`} onClick={() => onAdd(row.key)}
                className="cursor-pointer rounded-full after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]">
                {row.required ? <span className={AMBER}><Plus size={11} strokeWidth={2.5} aria-hidden="true" />Add</span>
                  : <span className="text-[13px] font-normal leading-5 text-[#5F6B80]">Optional</span>}
              </button>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const FIRST = ["summary", "experience", "projects", "education", "certifications", "languages"];
/** Said elsewhere on this page, or not a detail of theirs. */
const HIDDEN = ["full_name", "location", "headline", "skills", "contacts"];
const LISTED = ["experience", "projects", "education"];
const MORE = ["certifications", "languages", "achievements", "interests", "other_sections"];
/** What an entry says about itself. Its name and dates are enough here. */
const PROSE = ["highlights", "description", "summary", "url", "technologies"];

function entriesOf(key: string, value: unknown): string[] {
  if (key === "languages" || !Array.isArray(value) || !value.some((item) => item && typeof item === "object")) return [describeFact(value)];
  return value.map((item) => {
    const short = describeFact(Object.fromEntries(Object.entries(item ?? {}).filter(([name]) => !PROSE.includes(name))));
    return short === "None" ? describeFact(item) : short;
  });
}

/**
 * What the resume holds and this page does not say. It is changed there.
 * `listed`: each job, project and study has a card of its own above. `more`: so have the rest.
 */
export function ResumeFacts({ facts, unchanged = false, listed = false, more = false }: {
  facts: StructuredResume | null;
  /** The file they uploaded does not hold what this page says. */
  unchanged?: boolean;
  listed?: boolean; more?: boolean;
}) {
  const place = (key: string) => (FIRST.includes(key) ? FIRST.indexOf(key) : FIRST.length);
  const parts = Object.entries(facts ?? {})
    .filter(([key, value]) => !HIDDEN.includes(key) && !(listed && LISTED.includes(key)) && !(more && MORE.includes(key)) && (Array.isArray(value) ? value.length : value))
    .sort(([one], [other]) => place(one) - place(other));
  const languages = !more && !facts?.languages?.length;
  if (!parts.length && !unchanged && !languages) return null;
  return (
    <section id="profile-resume" aria-label="From your resume" className={`${CARD} space-y-3`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-[16px] font-semibold leading-[22px] text-[#0A1931]">From your resume</h2>
        {facts && <Link href="/student/profile/resume" aria-label="Edit your resume" className={EDIT}><Pencil size={14} aria-hidden="true" />Edit</Link>}
      </div>
      {unchanged && (
        <p className="m-0 rounded-xl bg-[#F7EFD6] px-3.5 py-3 text-[13px] leading-5 text-[#7A5C0E]">
          Your uploaded file stays as it was. You can keep it, <Link href="/student/profile/resume" className="font-semibold underline underline-offset-2">replace it</Link> or{" "}
          <Link href="/student/profile/resume/edit?from=resume-details" className="font-semibold underline underline-offset-2">use the builder</Link> to generate a new PDF.
        </p>
      )}
      {parts.map(([key, value]) => (
        <div key={key} className="space-y-0.5">
          <h3 className="m-0 text-[14px] font-normal leading-5 text-[#5F6B80] first-letter:uppercase">{key.replaceAll("_", " ")}</h3>
          {entriesOf(key, value).map((said, index) => <p key={index} className="m-0 line-clamp-3 text-[14px] font-medium leading-5 text-[#0A1931] [overflow-wrap:anywhere]">{said}</p>)}
        </div>
      ))}
      {languages && (
        <p className={MUTED}>
          Your languages are kept on your resume.{" "}
          <Link href="/student/profile/resume/edit?from=resume-details&section=languages" className={LINK}>See or add languages</Link>
        </p>
      )}
    </section>
  );
}

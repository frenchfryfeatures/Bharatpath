"use client";

import { ChevronRight, MapPin } from "lucide-react";

import type { ScoreBand } from "../band";

/** One person as the Grid and List views draw them, applicant or invitee. */
export interface CandidateEntry {
  id: string;
  name: string;
  initials: string;
  band: ScoreBand | null;
  jobTitle: string;
  location: string;
  experienceYears: number | null;
  skills: string[];
  status: { label: string; background: string; color: string };
  date: string;
  /** What opening it offers, in words. */
  action: string;
  onOpen: () => void;
}

const SHOWN_SKILLS = 4;

function experienceLabel(years: number | null) {
  if (years === null) return null;
  return `${years} ${years === 1 ? "year" : "years"} experience`;
}

function Pill({
  label,
  background,
  color,
}: Readonly<{ label: string; background: string; color: string }>) {
  return (
    <span
      className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold"
      style={{ background, color }}
    >
      {label}
    </span>
  );
}

function Avatar({ entry }: Readonly<{ entry: CandidateEntry }>) {
  return (
    <span
      aria-hidden="true"
      className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-[12px] font-bold"
      style={{
        background: entry.band?.background ?? "#f0f2f5",
        color: entry.band?.color ?? "#687384",
      }}
    >
      {entry.initials}
    </span>
  );
}

export function CandidateGrid({
  entries,
}: Readonly<{ entries: CandidateEntry[] }>) {
  return (
    <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(280px,100%),1fr))]">
      {entries.map((entry) => (
        <li key={entry.id} className="flex">
          <button
            type="button"
            onClick={entry.onOpen}
            className="flex w-full min-w-0 cursor-pointer flex-col gap-3 rounded-xl border border-[#e1e5eb] bg-white p-4 text-left shadow-[0_1px_2px_rgba(19,26,38,0.04)] transition hover:border-[#a9bfdb] hover:shadow-[0_4px_12px_rgba(49,95,155,0.10)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#315f9b]/30"
          >
            <span className="flex min-w-0 items-center gap-3">
              <Avatar entry={entry} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-[#151b2b]">
                  {entry.name}
                </span>
                <span className="block truncate text-[12px] text-[#777f90]">
                  {entry.jobTitle}
                </span>
              </span>
            </span>

            <span className="flex flex-wrap items-center gap-2">
              <Pill {...entry.status} />
              {entry.band ? <Pill {...entry.band} /> : null}
            </span>

            <span className="flex flex-col gap-1 text-[12px] text-[#596579]">
              <span className="flex min-w-0 items-center gap-1.5">
                <MapPin size={13} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{entry.location}</span>
              </span>
              {experienceLabel(entry.experienceYears) ? (
                <span>{experienceLabel(entry.experienceYears)}</span>
              ) : null}
            </span>

            {entry.skills.length > 0 ? (
              <span className="flex flex-wrap gap-1.5">
                {entry.skills.slice(0, SHOWN_SKILLS).map((skill) => (
                  <span
                    key={skill}
                    className="max-w-full truncate rounded-full border border-[#e3e7ed] bg-[#f7f8fa] px-2 py-0.5 text-[11px] text-[#475063]"
                  >
                    {skill}
                  </span>
                ))}
                {entry.skills.length > SHOWN_SKILLS ? (
                  <span className="py-0.5 text-[11px] text-[#8a93a3]">
                    +{entry.skills.length - SHOWN_SKILLS} more
                  </span>
                ) : null}
              </span>
            ) : null}

            <span className="mt-auto flex items-center justify-between gap-2 border-t border-[#eef0f4] pt-3 text-[12px]">
              <span className="text-[#8a93a3]">{entry.date}</span>
              <span className="inline-flex items-center gap-0.5 font-semibold text-[#315f9b]">
                {entry.action}
                <ChevronRight size={13} aria-hidden="true" />
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const ROW_COLUMNS =
  "@min-[760px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_110px_130px_140px]";

export function CandidateList({
  entries,
}: Readonly<{ entries: CandidateEntry[] }>) {
  return (
    <div className="@container overflow-hidden rounded-[12px] border border-[#e1e5eb] bg-white">
      <div
        aria-hidden="true"
        className={`hidden gap-3 border-b border-[#edf0f3] bg-[#fafbfc] px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-[#6c7482] @min-[760px]:grid ${ROW_COLUMNS}`}
      >
        <span>Candidate</span>
        <span>Job</span>
        <span>Band</span>
        <span>Stage</span>
        <span>Date</span>
      </div>
      <ul className="divide-y divide-[#edf0f3]">
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={entry.onOpen}
              aria-label={`${entry.action}: ${entry.name}, ${entry.jobTitle}, ${entry.status.label}`}
              className={`grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[#f8fafd] focus:outline-none focus-visible:bg-[#f1f5fb] ${ROW_COLUMNS}`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Avatar entry={entry} />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-[#151b2b]">
                    {entry.name}
                  </span>
                  <span className="block truncate text-[12px] text-[#777f90] @min-[760px]:hidden">
                    {entry.jobTitle}
                  </span>
                  <span className="block truncate text-[12px] text-[#777f90]">
                    {entry.location}
                  </span>
                </span>
              </span>

              <span className="hidden min-w-0 truncate text-[13px] text-[#475063] @min-[760px]:block">
                {entry.jobTitle}
              </span>
              <span className="hidden @min-[760px]:block">
                {entry.band ? (
                  <Pill {...entry.band} />
                ) : (
                  <span className="text-[12px] text-[#9aa2af]">—</span>
                )}
              </span>
              <span>
                <Pill {...entry.status} />
              </span>
              <span className="hidden text-[12px] text-[#777f90] @min-[760px]:block">
                {entry.date}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

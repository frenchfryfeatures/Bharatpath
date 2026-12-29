import type { ReactNode } from "react";

import { careerGroups, openFacts, type CareerEntry, type CareerGroup, type CareerLists } from "@/lib/career/careerGroups";
import type { EntryType } from "@/lib/career/entryFields";
import { kindOf, type EntryRow } from "@/lib/career/quickResume";

/** One job, internship, project or study. `children` is what a page adds of its own. */
function Entry({ type, entry: { view }, children }: { type: EntryType; entry: CareerEntry; children?: ReactNode }) {
  const facts = openFacts(type, view);
  return (
    <li className="min-w-0 py-3 first:pt-0 last:pb-0">
      <h4 className="break-words text-[13px] font-semibold leading-5 text-[#172033]">{view.title || view.detail}</h4>
      {view.title && view.detail && <p className="mt-0.5 break-words text-[12px] leading-5 text-[#687182]">{view.detail}</p>}
      {view.lines.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-4 text-[13px] leading-5 text-[#344054]">
          {view.lines.map((line, index) => <li key={index} className="break-words">{line}</li>)}
        </ul>
      )}
      {facts.length > 0 && (
        <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {facts.map(({ label, value }) => (
            <div key={label} className="min-w-0">
              <dt className="text-[11px] font-medium text-[#687182]">{label}</dt>
              <dd className="mt-0.5 break-words text-[13px] leading-5 text-[#344054]">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </li>
  );
}

export function EntryList({ group: { type, entries }, extra }: { group: CareerGroup; extra?: (entry: CareerEntry) => ReactNode }) {
  return <ul className="divide-y divide-[#edf0f3]">{entries.map((entry, index) => <Entry key={index} type={type} entry={entry}>{extra?.(entry)}</Entry>)}</ul>;
}

/** Jobs, internships, projects and education, as every portal draws them. A list with nothing in it is left out. */
export function CareerEntries({ resume, studyLevels, jobDetails = [], studyDetails = [] }: {
  resume: CareerLists; studyLevels?: string[]; jobDetails?: ReactNode[]; studyDetails?: ReactNode[];
}) {
  // By the entry itself: the page may sort them again, and leaves out the empty ones.
  const jobs = ((resume.experience ?? []) as EntryRow[]).filter((row) => kindOf(row) === "job");
  const studies = (resume.education ?? []) as EntryRow[];
  const beside = ({ row }: CareerEntry) => jobDetails[jobs.indexOf(row)] ?? studyDetails[studies.indexOf(row)];
  return careerGroups(resume, studyLevels).filter(({ entries }) => entries.length > 0).map((group) => (
    <section key={group.type} aria-label={group.title} className="rounded-xl border border-[#e7e9ee] bg-white p-4">
      <h3 className="mb-3 text-[13px] font-semibold text-[#315c9f]">{group.title}</h3>
      <EntryList group={group} extra={beside} />
    </section>
  ));
}

"use client";

/**
 * Jobs, internships, projects and qualifications as they are read on Profile
 * details: each a line that opens to every answer, in the words and order of
 * `entryView`. What an employer never sees is marked, so this is for the
 * student's own page only: others are shown `CareerEntries`.
 */
import { useId, useState } from "react";
import { Lock, Plus } from "lucide-react";

import { EntryHead } from "@/features/student/career/entry-parts";
import { NEW_JOB, jobsBeside, recordsBeside } from "@/lib/career/careerRecords";
import { entryView, type EntryView } from "@/lib/career/entryView";
import { kindOf, workOrder, type EntryKind, type EntryRow } from "@/lib/career/quickResume";
import type { CareerLists } from "./career-api";
import { DetailRows, SectionCard } from "./detail-cards";
import type { DetailRow } from "./detail-rows";

/** `latest`: the one our team reads too, beside the rest of the profile. */
interface Shown { view: EntryView; latest: boolean }

function Entry({ view, latest }: Shown) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li>
      <EntryHead title={view.title || "Not filled in yet"} detail={view.detail} open={open} onToggle={() => setOpen(!open)} controls={id} />
      {open && (
        <div id={id} className="space-y-3 px-3.5 pb-4 pt-1">
          <dl className="m-0 grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {view.facts.map((fact) => (
              <div key={fact.label} className="min-w-0">
                <dt className="text-[13px] leading-[19px] text-[#5F6B80]">{fact.label}</dt>
                <dd className="m-0 text-[14px] font-medium leading-5 text-[#0A1931] [overflow-wrap:anywhere]">{fact.value}</dd>
                {fact.private && <dd className="m-0 flex items-center gap-1 text-[12px] leading-[17px] text-[#5F4DB2]"><Lock size={11} aria-hidden="true" />{latest ? "Only you and our team" : "Only you see this"}</dd>}
              </div>
            ))}
          </dl>
          {view.lines.length > 0 && (
            <ul className="m-0 list-disc space-y-1 pl-5 text-[14px] leading-5 text-[#0A1931] [overflow-wrap:anywhere]">
              {view.lines.map((line, index) => <li key={index}>{line}</li>)}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

function EntriesCard({ id, title, none, add, entries, rows = [], needed, onEdit, onAdd }: {
  id: string; title: string; none: string; add: string; entries: Shown[]; rows?: DetailRow[]; needed?: number;
  onEdit: () => void; onAdd: (key: string) => void;
}) {
  return (
    <SectionCard id={id} title={title} needed={needed} onEdit={onEdit}>
      {rows.length > 0 && <DetailRows rows={rows} onAdd={onAdd} />}
      {entries.length ? <ul className="-mx-3.5 m-0 list-none divide-y divide-[#F0EBDF] p-0">{entries.map((entry, index) => <Entry key={index} {...entry} />)}</ul> : <>
        <p className="m-0 text-[13px] leading-[19px] text-[#5F6B80]">{none}</p>
        <button type="button" onClick={onEdit}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg text-[14px] font-semibold text-[#5F4DB2] hover:text-[#4A3E8F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]">
          <Plus size={15} aria-hidden="true" />{add}
        </button>
      </>}
    </SectionCard>
  );
}

/** `profile-employment` and `profile-education` are the places older links name. */
const CARDS: { kind: EntryKind; id: string; title: string; none: string; add: string }[] = [
  { kind: "job", id: "profile-employment", title: "Jobs", none: "Each place you have worked.", add: "Add a job" },
  { kind: "internship", id: "profile-internships", title: "Internships", none: "Any internship, apprenticeship or articleship.", add: "Add an internship" },
  { kind: "project", id: "profile-projects", title: "Projects", none: "Something you made, at college, at work or on your own.", add: "Add a project" },
];

/** `jobRows` and `studyRows`: what is said of the work as a whole, and what is still needed. */
export function EntryCards({ lists, jobRows, studyRows, onEdit, onAdd }: {
  lists: CareerLists; jobRows: DetailRow[]; studyRows: DetailRow[];
  onEdit: (tab: "employment" | "education") => void; onAdd: (key: string) => void;
}) {
  const work = lists.experience as unknown as EntryRow[];
  const order = workOrder(work).map((i) => work[i]);
  const jobs = order.filter((row) => kindOf(row) === "job");
  const paid = jobsBeside(jobs, lists.records.jobs);
  const studies = lists.education as unknown as EntryRow[];
  const courses = recordsBeside(studies, lists.records.education);
  const shown: Record<EntryKind, Shown[]> = {
    job: jobs.map((row, i) => ({ view: entryView("job", row, { record: paid[i] ?? NEW_JOB }), latest: i === 0 })),
    internship: order.filter((row) => kindOf(row) === "internship").map((row) => ({ view: entryView("internship", row), latest: false })),
    project: (lists.projects as unknown as EntryRow[]).map((row) => ({ view: entryView("project", row), latest: false })),
  };
  const left = (rows: DetailRow[]) => rows.filter((row) => row.needed).length;
  return <>
    {CARDS.map(({ kind, ...card }) => (
      <EntriesCard key={kind} {...card} entries={shown[kind]} rows={kind === "job" ? jobRows : undefined} needed={kind === "job" ? left(jobRows) : undefined} onEdit={() => onEdit("employment")} onAdd={onAdd} />
    ))}
    <EntriesCard id="profile-education" title="Education" none="Your highest qualification, and each degree below it." add="Add your education" rows={studyRows} needed={left(studyRows)}
      entries={studies.map((row, i) => ({ view: entryView("study", row, { record: courses[i], level: lists.study_levels[i] }), latest: i === 0 }))} onEdit={() => onEdit("education")} onAdd={onAdd} />
  </>;
}

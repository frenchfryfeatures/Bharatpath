"use client";

import { useRef, useState } from "react";

import { ChoiceDialog } from "@/components/ui/choice-dialog";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { smooth } from "@/features/student/career/entry-parts";
import { latestJob, useWork } from "@/features/student/career/use-entries";
import { WORDS, WorkSection } from "@/features/student/career/work-section";
import { entryErrors, type EntryKind } from "@/lib/career/quickResume";
import { focusFormError } from "@/lib/ui/focus-form-error";
import type { QuickStepProps } from "./about-step";
import type { WorkStatus } from "./career-step";
import { QuickPage } from "./quick-page";

export function WorkStep({ content, records, patch, status, onStatus, onBack, onNext, notSaved }: Readonly<QuickStepProps & {
  status: WorkStatus | null;
  onStatus: (status: WorkStatus) => Promise<boolean>;
}>) {
  const work = useWork({ content, records, patch });
  const { added, isEmpty } = work;
  const experienced = status === "EXPERIENCED";
  const kinds: EntryKind[] = experienced ? ["job", "internship", "project"] : [...(added("job") ? ["job" as const] : []), "internship", "project"];
  // One tab at a time: a working professional starts at their job, a fresher at what they have added.
  const [tab, setTab] = useState<EntryKind>(() => (experienced ? "job" : kinds.find(added) ?? kinds[0]));
  const shown = kinds.includes(tab) ? tab : kinds[0];
  // Which entry is open on each tab. A tab with none yet shows a first one's boxes at once.
  const [open, setOpen] = useState<Partial<Record<EntryKind, number | null>>>(() => Object.fromEntries(kinds.map((kind) => [kind, work.rows(kind).length ? null : 0])));
  const [tried, setTried] = useState(false);
  const [wrong, setWrong] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const show = (kind: EntryKind, index: number | null) => {
    setTab(kind);
    setOpen((now) => ({ ...now, [kind]: index }));
  };

  const errorsOf = (kind: EntryKind, index: number): Record<string, string> => {
    const row = work.rows(kind)[index];
    if (!row || isEmpty(kind, index)) return {};
    // What their profile says is about the latest job, so that one is asked for its salary.
    const paid = kind === "job" && experienced && work.asksPrivate && index === latestJob(work.rows("job")) ? work.jobs[index] : null;
    return { ...entryErrors(kind, row, paid), ...work.mistakes(kind, index) };
  };
  const next = () => {
    setWrong(undefined);
    for (const kind of kinds) {
      const index = work.rows(kind).findIndex((_, i) => Object.keys(errorsOf(kind, i)).length);
      if (index < 0) continue;
      setTried(true);
      show(kind, index);
      focusFormError(page.current);
      return;
    }
    const jobs = added("job");
    if (experienced && !jobs) {
      setWrong("Add at least one job. An internship or a project is not counted as one. If you have not had a job yet, go back and choose Fresher.");
      show("job", 0);
      window.scrollTo({ top: 0, behavior: smooth() });
      return;
    }
    if (status === "FRESHER" && jobs) setAsking(true);
    else onNext();
  };
  const wasJob = async () => {
    setAsking(false);
    setBusy(true);
    const saved = await onStatus("EXPERIENCED");
    setBusy(false);
    if (saved) onNext();
  };

  const at = open[shown];
  return (
    <QuickPage step={3} title="Your work so far" subtitle={experienced ? "Start with your latest job." : "An internship, a project, or anything you have done."}
      onBack={onBack} onContinue={next} busy={busy} notSaved={notSaved} skip={status === "FRESHER" && !kinds.some(added) ? onNext : undefined}>
      <div ref={page} className="flex flex-col gap-4">
        <SlidingTabs label="What to add" selected={shown} disabled={busy} onChange={(kind) => { setWrong(undefined); setTab(kind); }}
          options={kinds.map((kind) => ({ key: kind, label: WORDS[kind].tab, count: added(kind) }))} />
        {wrong && <p role="alert" className="m-0 text-[13px] font-medium leading-[19px] text-[#993A22]">{wrong}</p>}
        <WorkSection key={shown} kind={shown} work={work} errorsOf={tried ? errorsOf : undefined}
          open={typeof at === "number" ? { kind: shown, index: at } : null}
          setOpen={(to) => { setWrong(undefined); show(to?.kind ?? shown, to ? to.index : null); }} />
      </div>
      <ChoiceDialog open={asking} title="Was this a job?"
        description="You said you are a fresher. A job makes you a working professional, and we will ask a few more details about it later."
        first={{ label: "Yes, a job", onPress: () => void wasJob() }}
        second={{ label: "It was an internship", onPress: () => { setAsking(false); work.noJobs(); onNext(); } }}
        onClose={() => setAsking(false)} />
    </QuickPage>
  );
}

/**
 * Work and Education in the resume builder: the same boxes as onboarding and
 * Profile details. It stays while they move between steps, so a half-typed
 * salary does too, and is made anew when another draft is loaded.
 */
import React, { useState, type MutableRefObject } from 'react';
import { BuilderScroll } from '@/components/resume-builder/BuilderFields';
import { SlidingTabs } from '@/components/ui/SlidingTabs';
import { StudySection, studyMistakes, useStudies } from '@/screens/onboarding/quick/StudySections';
import { WORDS, WorkSection, useWork, type OpenEntry, type SaveAnswers } from '@/screens/onboarding/quick/WorkSections';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';
import type { CareerRecords } from '@/utils/careerRecords';
import { isBlank, type EntryKind } from '@/utils/quickResume';

export type EntryStep = 'Work' | 'Education';
/** Opens the first entry of a step that cannot be true. */
export type OpenWrong = (step: EntryStep) => boolean;
const KINDS: EntryKind[] = ['job', 'internship', 'project'];

export function BuilderEntries({ content, records, patch, step, wrong, disabled, children }: {
  content: ResumeBuilderContent;
  records: CareerRecords;
  patch: SaveAnswers;
  step: EntryStep | null;
  wrong: MutableRefObject<OpenWrong | null>;
  disabled?: boolean;
  /** Drawn above the boxes. */
  children?: React.ReactNode;
}) {
  const work = useWork({ content, records, patch });
  const studies = useStudies({ content, records, patch });
  const added = (kind: EntryKind) => work.rows(kind).filter((row) => !isBlank(row)).length;
  const [tab, setTab] = useState<EntryKind>(() => KINDS.find(added) ?? 'job');
  const [open, setOpen] = useState<OpenEntry>(null);
  const [study, setStudy] = useState<number | null>(null);
  const [look, setLook] = useState(0);
  const show = (next: OpenEntry) => { if (next) setTab(next.kind); setOpen(next); setLook((now) => now + 1); };

  wrong.current = (at) => {
    if (at === 'Education') {
      const index = [...studies.asked, ...studies.others].findIndex((each) => Object.keys(studyMistakes(each)).length);
      if (index >= 0) setStudy(index);
      return index >= 0;
    }
    for (const kind of KINDS) {
      const index = work.rows(kind).findIndex((_, i) => Object.keys(work.mistakes(kind, i)).length);
      if (index >= 0) { show({ kind, index }); return true; }
    }
    return false;
  };

  if (!step) return null;
  return (
    <BuilderScroll key={step}>
      {children}
      {step === 'Education' ? <StudySection more studies={studies} open={study} setOpen={setStudy} /> : <>
        <SlidingTabs label="What to add" selected={tab} disabled={disabled} onChange={(kind) => { setLook(0); setTab(kind); }}
          options={KINDS.map((kind) => ({ key: kind, label: WORDS[kind].tab, count: added(kind) }))} />
        <WorkSection key={tab} kind={tab} work={work} titled={false} look={look} open={open} setOpen={show} lastOne />
      </>}
    </BuilderScroll>
  );
}

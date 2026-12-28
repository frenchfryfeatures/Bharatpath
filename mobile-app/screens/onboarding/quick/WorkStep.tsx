import React, { useRef, useState } from 'react';
import { AppAlert } from '@/components/feedback/AppAlert';
import { SlidingTabs } from '@/components/ui/SlidingTabs';
import { entryErrors, isBlank, type EntryKind } from '@/utils/quickResume';
import { isNewJob } from '@/utils/careerRecords';
import type { StepProps } from './AboutStep';
import type { WorkStatus } from './CareerStep';
import { FieldError, QuickPage } from './QuickParts';
import { WORDS, WorkSection, latestJob, useWork } from './WorkSections';

export function WorkStep({ content, records, patch, status, onStatus, onBack, onNext, notSaved }: StepProps & {
  status: WorkStatus | null;
  onStatus: (status: WorkStatus) => Promise<boolean>;
}) {
  const work = useWork({ content, records, patch });
  // The question below is answered after the empty ones were taken out.
  const latest = useRef(work);
  latest.current = work;
  const experienced = status === 'EXPERIENCED';
  const kinds: EntryKind[] = experienced ? ['job', 'internship', 'project'] : [...(work.rows('job').length ? ['job' as const] : []), 'internship', 'project'];
  // One tab at a time: a working professional starts at their job, a fresher at what they have added.
  const [tab, setTab] = useState<EntryKind>(() => (experienced ? 'job' : kinds.find((kind) => work.rows(kind).length) ?? kinds[0]));
  const shown = kinds.includes(tab) ? tab : kinds[0];
  // Which entry is open on each tab. One with nothing in it yet shows its boxes at once.
  const [open, setOpen] = useState<Partial<Record<EntryKind, number | null>>>(() => Object.fromEntries(kinds.map((kind) => [kind, work.rows(kind).length ? null : 0])));
  // A new number scrolls to what is open. Going to another tab leaves the page where it is.
  const [look, setLook] = useState(0);
  const [jump, setJump] = useState<{ y: number } | null>(null);
  const show = (kind: EntryKind, index: number | null) => {
    setTab(kind);
    setOpen((now) => ({ ...now, [kind]: index }));
    setLook((now) => now + 1);
  };
  const [tried, setTried] = useState(false);
  const [wrong, setWrong] = useState<string>();
  const [busy, setBusy] = useState(false);

  const isEmpty = (kind: EntryKind, index: number) => isBlank(work.rows(kind)[index]) && (kind !== 'job' || isNewJob(work.jobs[index]));
  const errorsOf = (kind: EntryKind, index: number) => {
    const row = work.rows(kind)[index];
    if (!row || isEmpty(kind, index)) return {};
    // What their profile says is about the latest job, so that one is asked for its salary.
    return entryErrors(kind, row, kind === 'job' && experienced && index === latestJob(work.rows('job')) ? work.jobs[index] : null);
  };
  const next = () => {
    setWrong(undefined);
    for (const kind of kinds) {
      const index = work.rows(kind).findIndex((_, i) => Object.keys(errorsOf(kind, i)).length);
      if (index < 0) continue;
      setTried(true);
      show(kind, index);
      return;
    }
    const jobs = work.rows('job').filter((_, i) => !isEmpty('job', i)).length;
    work.tidy();
    if (experienced && !jobs) {
      setWrong('Add at least one job. An internship or a project is not counted as one. If you have not had a job yet, go back and choose Fresher.');
      setTab('job');
      setOpen((now) => ({ ...now, job: 0 }));
      setLook(0);
      setJump({ y: 0 });
      return;
    }
    if (status !== 'FRESHER' || !jobs) { onNext(); return; }
    AppAlert.alert('Was this a job?', 'You said you are a fresher. A job makes you a working professional, and we will ask a few more details about it later.', [
      { text: 'It was an internship', style: 'secondary', onPress: () => { latest.current.noJobs(); onNext(); } },
      { text: 'Yes, a job', onPress: () => {
        setBusy(true);
        void onStatus('EXPERIENCED').then((saved) => { setBusy(false); if (saved) onNext(); });
      } },
    ], { showCloseButton: true, closeButtonLabel: 'Keep editing', stackActions: true });
  };

  const nothing = kinds.every((kind) => work.rows(kind).every((_, i) => isEmpty(kind, i)));
  return (
    <QuickPage step={3} title="Your work so far" subtitle={experienced ? 'Start with your latest job.' : 'An internship, a project, or anything you have done.'}
      onBack={onBack} onContinue={next} busy={busy} notSaved={notSaved} jump={jump} skip={status === 'FRESHER' && nothing ? onNext : undefined}>
      <SlidingTabs label="What to add" selected={shown} onChange={(kind) => { setWrong(undefined); setLook(0); setTab(kind); }}
        options={kinds.map((kind) => ({ key: kind, label: WORDS[kind].tab, count: work.rows(kind).filter((_, i) => !isEmpty(kind, i)).length }))} />
      <FieldError>{wrong}</FieldError>
      <WorkSection key={shown} kind={shown} work={work} titled={false} look={look} errorsOf={tried ? errorsOf : undefined}
        open={typeof open[shown] === 'number' ? { kind: shown, index: open[shown] } : null}
        setOpen={(to) => { setWrong(undefined); show(shown, to ? to.index : null); }} />
    </QuickPage>
  );
}

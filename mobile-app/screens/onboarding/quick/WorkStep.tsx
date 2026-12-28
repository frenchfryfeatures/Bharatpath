import React, { useRef, useState } from 'react';
import { AppAlert } from '@/components/feedback/AppAlert';
import { entryErrors, isBlank, type EntryKind } from '@/utils/quickResume';
import { isNewJob } from '@/utils/careerRecords';
import type { StepProps } from './AboutStep';
import type { WorkStatus } from './CareerStep';
import { FieldError, QuickPage } from './QuickParts';
import { WorkSection, latestJob, useWork, type OpenEntry } from './WorkSections';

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
  // A working professional starts at their job, with its boxes showing.
  const [open, setOpen] = useState<OpenEntry>(() => (experienced && !work.rows('job').length ? { kind: 'job', index: 0 } : null));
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
      setOpen({ kind, index });
      return;
    }
    const jobs = work.rows('job').filter((_, i) => !isEmpty('job', i)).length;
    work.tidy();
    if (experienced && !jobs) {
      setWrong('Add at least one job. An internship or a project is not counted as one. If you have not had a job yet, go back and choose Fresher.');
      setOpen({ kind: 'job', index: 0 });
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
      onBack={onBack} onContinue={next} busy={busy} notSaved={notSaved} skip={status === 'FRESHER' && nothing ? onNext : undefined}>
      {kinds.map((kind) => <WorkSection key={kind} kind={kind} work={work} open={open} setOpen={(to) => { setWrong(undefined); setOpen(to); }} errorsOf={tried ? errorsOf : undefined} />)}
      <FieldError>{wrong}</FieldError>
    </QuickPage>
  );
}

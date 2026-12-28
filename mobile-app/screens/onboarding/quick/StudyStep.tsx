import React, { useState } from 'react';
import type { Study } from '@/utils/careerRecords';
import { gradeError } from '@/utils/quickResume';
import type { StepProps } from './AboutStep';
import { QuickPage } from './QuickParts';
import { StudySection, studyErrors, useStudies } from './StudySections';

export function StudyStep({ content, records, patch, onBack, onNext, notSaved }: StepProps) {
  const studies = useStudies({ content, records, patch });
  const [open, setOpen] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const [top] = studies.asked;
  const highestError = top?.record.highest_qualification.trim() ? undefined : 'Choose your highest qualification.';
  const wrong = (study: Study) => Object.keys(studyErrors(study)).length > 0 || Boolean(gradeError(study.row.grade))
    || (Boolean(study.row.start_date && study.row.end_date) && String(study.row.end_date).slice(0, 4) < String(study.row.start_date).slice(0, 4));
  const next = () => {
    if (highestError) { setTried(true); return; }
    const index = studies.asked.findIndex(wrong);
    if (index >= 0) { setTried(true); setOpen(index); return; }
    onNext();
  };
  return (
    <QuickPage step={4} title="Where did you study?" subtitle="Start with your highest qualification. We ask for each degree below it." onBack={onBack} notSaved={notSaved}
      skip={() => { studies.tidy(); onNext(); }} onContinue={next}>
      <StudySection studies={studies} open={open} setOpen={setOpen} errorsOf={tried ? studyErrors : undefined} highestError={tried ? highestError : undefined} />
    </QuickPage>
  );
}

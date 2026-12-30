"use client";

import { useRef, useState } from "react";

import { StudySection } from "@/features/student/career/study-section";
import { studyErrors, studyMistakes, useStudies } from "@/features/student/career/use-entries";
import type { Study } from "@/lib/career/careerRecords";
import { focusFormError } from "@/lib/ui/focus-form-error";
import type { QuickStepProps } from "./about-step";
import { QuickPage } from "./quick-page";

const isWrong = (study: Study) => Object.keys({ ...studyErrors(study), ...studyMistakes(study) }).length > 0;

export function StudyStep({ content, records, patch, onBack, onNext, notSaved }: Readonly<QuickStepProps>) {
  const studies = useStudies({ content, records, patch });
  const [open, setOpen] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const highestError = studies.asked[0]?.record.highest_qualification.trim() ? undefined : "Choose your highest qualification.";
  const next = () => {
    const index = highestError ? -1 : studies.asked.findIndex(isWrong);
    if (!highestError && index < 0) { onNext(); return; }
    setTried(true);
    if (index >= 0) setOpen(index);
    focusFormError(page.current);
  };
  return (
    <QuickPage step={4} title="Where did you study?" subtitle="Start with your highest qualification. We ask for each degree below it." onBack={onBack} notSaved={notSaved}
      skip={() => { studies.tidy(); onNext(); }} onContinue={next}>
      <div ref={page}>
        <StudySection studies={studies} open={open} setOpen={setOpen} errorsOf={tried ? studyErrors : undefined} highestError={tried ? highestError : undefined} />
      </div>
    </QuickPage>
  );
}

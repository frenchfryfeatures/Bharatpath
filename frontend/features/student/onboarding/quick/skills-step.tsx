"use client";

import { useRef, useState } from "react";

import { BadgeListField } from "@/features/student/career/badge-list-field";
import { focusFormError } from "@/lib/ui/focus-form-error";
import type { QuickStepProps } from "./about-step";
import { QuickPage } from "./quick-page";

const ENOUGH = 3;

export function SkillsStep({ content, patch, busy, onBack, onNext, notSaved }: Readonly<QuickStepProps & { busy: boolean }>) {
  const skills = content.skills ?? [];
  const [tried, setTried] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  /** With what was still in the box, which is added as the button is pressed. */
  const now = useRef(skills);
  const left = ENOUGH - skills.length;
  return (
    <QuickPage step={5} title="Pick your skills" subtitle="Add at least 3 skills. Employers search by them." onBack={onBack} continueLabel="Create my resume" busy={busy} notSaved={notSaved}
      onContinue={() => {
        if (now.current.length >= ENOUGH) { onNext(); return; }
        setTried(true);
        focusFormError(page.current);
      }}>
      <div ref={page}>
        <BadgeListField label="Add a skill" singular="skill" plural="skills" listLabel="Your skills" value={skills} suggest addButton
          onChange={(next) => { now.current = next; patch({ skills: next }); }}
          maxItems={150} maxLength={300} placeholder="e.g. MS Excel" error={tried && left > 0 ? `Add ${left} more to go on.` : undefined} />
      </div>
    </QuickPage>
  );
}

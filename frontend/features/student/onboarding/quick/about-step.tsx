"use client";

import { useRef, useState } from "react";

import type { StructuredResume } from "@/components/resume/structured-resume";
import { PlaceBox, TextBox } from "@/features/student/career/entry-parts";
import type { CareerRecords } from "@/lib/career/careerRecords";
import { nameProblem } from "@/lib/career/full-name";
import { focusFormError } from "@/lib/ui/focus-form-error";
import { QuickPage } from "./quick-page";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];

export interface QuickStepProps {
  content: StructuredResume;
  /** What their jobs and courses hold beside the resume. */
  records?: CareerRecords;
  patch: (values: Partial<StructuredResume>, records?: CareerRecords) => void;
  onBack: () => void;
  onNext: () => void;
  notSaved: boolean;
}

/** What is wrong with the one answer a resume cannot do without. */
export const fullNameProblem = (name: string) => (name.trim() ? nameProblem(name) : "Enter your full name.") ?? undefined;

export function AboutStep({ content, patch, onBack, onNext, notSaved }: Readonly<QuickStepProps>) {
  const [tried, setTried] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const name = content.full_name ?? "";
  const problem = fullNameProblem(name);
  return (
    <QuickPage step={1} title="Let’s start with you" subtitle="This goes at the top of your resume." onBack={onBack} notSaved={notSaved} enterGoesOn
      onContinue={() => {
        if (!problem) { onNext(); return; }
        setTried(true);
        focusFormError(page.current);
      }}>
      <div ref={page} className="flex flex-col gap-5">
        <TextBox label="Full name" name="full_name" value={name} onChange={(full_name) => patch({ full_name })} error={tried ? problem : undefined}
          placeholder="e.g. Priya Sharma" autoCapitalize="words" autoCorrect="off" autoComplete="name" maxLength={200} />
        <div className="flex flex-col gap-3">
          <PlaceBox label="Where are you based?" name="location" optional value={content.location ?? ""} onChange={(location) => patch({ location })} />
          <div role="group" aria-label="Popular cities" className="flex flex-wrap gap-2">
            {CITIES.map((city) => {
              const chosen = content.location === city;
              return (
                <button key={city} type="button" aria-pressed={chosen} onClick={() => patch({ location: city })}
                  className={`min-h-10 cursor-pointer rounded-full border px-4 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] motion-reduce:transition-none ${chosen ? "border-[#5F4DB2] bg-[#5F4DB2] text-white" : "border-[#DDD6C7] bg-white text-[#0A1931] hover:border-[#5F4DB2]"}`}>
                  {city}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </QuickPage>
  );
}

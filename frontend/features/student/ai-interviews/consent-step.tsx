"use client";

/** What a student agrees to for one company, in the server's words. No box is
 * ticked beforehand. */
import { ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { PillButton, StudentErrorState } from "@/features/student/components";
import { SetupActions, SetupLayout } from "@/features/student/interview/setup-layout";
import type { InterviewConsent } from "@/store/student/ai-interviews.api";

export function ConsentStep({ consent, company, canChooseAudio, notice, onAgree, onChooseAudio, onBack }: {
  consent: InterviewConsent;
  company: string;
  /** The employer chose video: a student may still answer with sound alone. */
  canChooseAudio: boolean;
  notice: string | null;
  onAgree: () => void;
  onChooseAudio: () => void;
  onBack: () => void;
}) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [missing, setMissing] = useState(false);
  // The step before may have been scrolled down.
  useEffect(() => {
    document.getElementById("interview-setup")?.scrollIntoView({ block: "start" });
  }, []);
  const agreed = consent.confirmations.every((line) => ticked.includes(line));
  return (
    <SetupLayout video={consent.kind === "VIDEO"} onBack={onBack}>
      <div>
        <h1 id="setup-title" className="text-2xl font-semibold tracking-tight">What {company} will receive</h1>
        {notice && <StudentErrorState variant="inline" message={notice} className="mt-4" />}
        <ul className="mt-5 max-w-[66ch] space-y-3 text-[15px] leading-[23px] text-[#3A4761]">
          {consent.statements.map((line) => (
            <li key={line} className="flex items-start gap-3">
              <span aria-hidden className="mt-[9px] size-1.5 shrink-0 rounded-full bg-[#5F4DB2]" />
              {line}
            </li>
          ))}
        </ul>
      </div>
      <SetupActions sticky>
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <ShieldCheck size={20} className="text-[#5F4DB2]" aria-hidden /> Your agreement
        </h2>
        <div className="mt-4 space-y-3">
          {consent.confirmations.map((line) => {
            const on = ticked.includes(line);
            return (
              <label key={line} className={`flex cursor-pointer items-start gap-3 text-sm leading-[22px] ${missing && !on ? "font-semibold text-[#B42318]" : ""}`}>
                <input type="checkbox" checked={on} className="mt-0.5 size-[18px] shrink-0 cursor-pointer accent-[#5F4DB2]"
                  onChange={(event) => {
                    const { checked } = event.target;
                    setTicked((now) => (checked ? [...now, line] : now.filter((one) => one !== line)));
                    setMissing(false);
                  }} />
                {line}
              </label>
            );
          })}
        </div>
        {missing && !agreed && (
          <p role="alert" className="mt-3 text-sm font-semibold text-[#B42318]">
            {consent.confirmations.length === 1 ? "Tick the box to continue." : "Tick every box to continue."}
          </p>
        )}
        <PillButton className="mt-5 w-full !py-3" onClick={() => (agreed ? onAgree() : setMissing(true))}>Agree and continue</PillButton>
        {canChooseAudio && (
          <p className="mt-4 text-sm leading-[21px] text-[#3A4761]">
            Under 18, or no camera?{" "}
            <button type="button" onClick={onChooseAudio} className="cursor-pointer font-semibold text-[#5F4DB2] underline underline-offset-2 hover:text-[#4A3E8F]">
              Answer in audio instead
            </button>
          </p>
        )}
      </SetupActions>
    </SetupLayout>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { Camera, CameraOff, ChevronDown, FileText, Mic, ShieldCheck } from "lucide-react";
import { StudentErrorState } from "@/features/student/components";
import { CONTACT_EMAIL } from "@/lib/site";
import { interviewPrivacy, privacySummary } from "./privacy";
import { SetupActions, SetupLayout } from "./setup-layout";

type Props = {
  video: boolean;
  busy?: boolean;
  /** Why going on did not work. */
  error?: unknown;
  onBack: () => void;
  onContinue: () => void;
};

export function PrivacyStep({ video, busy = false, error = null, onBack, onContinue }: Props) {
  const [checked, setChecked] = useState(false);
  const [recording, camera] = privacySummary(video);
  const CameraIcon = video ? Camera : CameraOff;
  return (
    <SetupLayout video={video} onBack={onBack}>
      <div>
        <h1 id="setup-title" className="text-2xl font-semibold tracking-tight">Interview privacy</h1>
        <div className="mt-4 space-y-3 sm:mt-5 sm:space-y-5">
          {[
            { title: "Microphone and answers", body: recording, Icon: Mic },
            { title: video ? "Camera and live checks" : "Camera off", body: camera, Icon: CameraIcon },
          ].map(({ title, body, Icon }) => (
            <div key={title} className="flex gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#F1EAF7] text-[#5F4DB2]">
                <Icon aria-hidden size={18} />
              </span>
              <div>
                <h2 className="text-[15px] font-semibold">{title}</h2>
                <p className="mt-1 text-sm leading-[22px] text-[#3A4761]">{body}</p>
              </div>
            </div>
          ))}
        </div>
        <details className="group mt-3 rounded-xl border border-[#E3DCF3] text-sm sm:mt-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl bg-[#F8F6FF] px-3 py-2.5 font-semibold text-[#4A3E8F] transition-colors hover:bg-[#F1EAF7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] group-open:rounded-b-none sm:px-4">
            <FileText aria-hidden size={17} className="shrink-0" />
            Recording and data details
            <ChevronDown aria-hidden size={17} className="ml-auto shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="divide-y divide-[#EEEAF6] border-t border-[#E3DCF3] px-4 sm:px-5">
            {interviewPrivacy(video, CONTACT_EMAIL).map(([title, ...points]) => (
              <section key={title} className="py-4">
                <h2 className="font-semibold text-[#0A1931]">{title}</h2>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 leading-[21px] text-[#3A4761] marker:text-[#8B7ECC]">
                  {points.map((point) => <li key={point} className="pl-1 wrap-anywhere">{point}</li>)}
                </ul>
              </section>
            ))}
          </div>
        </details>
      </div>
      <SetupActions sticky>
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <ShieldCheck size={20} className="text-[#5F4DB2]" aria-hidden /> Your agreement
        </h2>
        <div className="mt-3 flex items-start gap-3 text-sm leading-5 sm:mt-4 sm:leading-[22px]">
          <input id="interview-agreement" type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)}
            className="mt-0.5 size-[18px] shrink-0 cursor-pointer accent-[#5F4DB2]" />
          <label htmlFor="interview-agreement" className="cursor-pointer">
            I have read and agree to the interview recording terms and the BharatPath{" "}
            <Link href="/student/profile/privacy-policy" target="_blank" rel="noopener" className="font-semibold text-[#5F4DB2] underline underline-offset-2 hover:text-[#4A3E8F]">Privacy Policy</Link>.
          </label>
        </div>
        <button type="button" disabled={!checked || busy} onClick={() => checked && !busy && onContinue()}
          className="mt-4 w-full cursor-pointer sm:mt-5 rounded-full bg-[#5F4DB2] py-3 text-[15px] font-semibold text-white enabled:hover:bg-[#4A3E8F] disabled:cursor-not-allowed disabled:bg-[#E5DFF5] disabled:text-[#4A3E8F]">
          Continue
        </button>
        {error != null && <StudentErrorState variant="inline" error={error} className="mt-4" />}
      </SetupActions>
    </SetupLayout>
  );
}

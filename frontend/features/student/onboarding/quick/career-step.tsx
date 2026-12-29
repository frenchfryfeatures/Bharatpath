"use client";

import { useRef, useState } from "react";
import { CircleCheck } from "lucide-react";

import { QuickPage } from "./quick-page";

export type WorkStatus = "FRESHER" | "EXPERIENCED";

const FresherPicture = () => (
  <svg width={72} height={64} viewBox="0 0 72 64" aria-hidden="true" className="shrink-0">
    <circle cx={36} cy={34} r={28} fill="#F1EAF7" />
    <path d="M36 15 66 28 36 41 6 28Z" fill="#5F4DB2" />
    <path d="M20 35v11c0 4 7 8 16 8s16-4 16-8V35l-16 7Z" fill="#FFFFFF" stroke="#4A3E8F" strokeWidth={1.8} strokeLinejoin="round" />
    <path d="M61 30v15" stroke="#4A3E8F" strokeWidth={1.8} strokeLinecap="round" />
    <circle cx={61} cy={48} r={3.4} fill="#F4D685" stroke="#4A3E8F" strokeWidth={1.5} />
  </svg>
);
const WorkingPicture = () => (
  <svg width={72} height={64} viewBox="0 0 72 64" aria-hidden="true" className="shrink-0">
    <circle cx={36} cy={34} r={28} fill="#F7EFD6" />
    <path d="M27 22v-5c0-2 1.6-3.6 3.6-3.6h10.8c2 0 3.6 1.6 3.6 3.6v5" fill="none" stroke="#4A3E8F" strokeWidth={2} />
    <rect x={11} y={22} width={50} height={31} rx={6} fill="#5F4DB2" />
    <path d="M11 34c8 5 16 7 25 7s17-2 25-7" fill="none" stroke="#FFFFFF" strokeWidth={1.8} />
    <rect x={32} y={37} width={8} height={8} rx={2} fill="#F4D685" stroke="#4A3E8F" strokeWidth={1.5} />
  </svg>
);

const CHOICES = [
  { value: "FRESHER", title: "Fresher", detail: "Studying, or looking for your first job. Internships and projects count.", Picture: FresherPicture },
  { value: "EXPERIENCED", title: "Working professional", detail: "You have had at least one job.", Picture: WorkingPicture },
] as const;

export function CareerStep({ saved, onSave, onBack, onNext, notSaved }: Readonly<{
  saved: WorkStatus | null;
  /** Resolves once the profile has it. */
  onSave: (status: WorkStatus) => Promise<boolean>;
  onBack: () => void;
  onNext: () => void;
  notSaved: boolean;
}>) {
  const [status, setStatus] = useState(saved);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const next = async () => {
    if (!status) { setTried(true); first.current?.focus(); return; }
    if (status !== saved) {
      setBusy(true);
      const kept = await onSave(status);
      setBusy(false);
      if (!kept) return;
    }
    onNext();
  };
  const wrong = tried && !status;
  return (
    <QuickPage step={2} title="Where are you in your career?" subtitle="So we ask only what fits you." onBack={onBack} onContinue={() => void next()} busy={busy} notSaved={notSaved} enterGoesOn>
      <fieldset disabled={busy} aria-describedby={wrong ? "career-error" : undefined} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="sr-only">Where are you in your career?</legend>
        {CHOICES.map(({ value, title, detail, Picture }, index) => {
          const chosen = status === value;
          return (
            <label key={value} className={`relative flex cursor-pointer items-center gap-3.5 rounded-[20px] border-[1.5px] p-[18px] transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#5F4DB2] motion-reduce:transition-none ${chosen ? "border-[#5F4DB2] bg-[#F1EAF7]" : "border-[#E7E0D4] bg-white hover:border-[#CFC3EE]"}`}>
              <input ref={index ? undefined : first} type="radio" name="career" value={value} checked={chosen} onChange={() => setStatus(value)} aria-label={`${title}. ${detail}`} className="absolute size-px opacity-0" />
              <Picture />
              <span className="min-w-0 flex-1 flex flex-col gap-1">
                <span className="block text-[17px] font-semibold leading-[23px] text-[#0A1931]">{title}</span>
                <span className="block text-[14px] leading-5 text-[#5F6B80]">{detail}</span>
              </span>
              <CircleCheck size={24} aria-hidden="true" className={`shrink-0 ${chosen ? "text-[#5F4DB2]" : "text-[#DDD6C7]"}`} />
            </label>
          );
        })}
      </fieldset>
      {wrong && <p id="career-error" role="alert" className="m-0 text-[13px] font-medium leading-[19px] text-[#993A22]">Choose one to go on.</p>}
    </QuickPage>
  );
}

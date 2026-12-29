"use client";

import { useRef, useState } from "react";
import { ArrowRight, NotebookPen, Send, Upload } from "lucide-react";

import { PasteStep, RESUME_ACCEPT, resumeFileProblem } from "./intake-steps";
import { StepTop } from "./step-top";
import { ErrorNote } from "./ui";

interface YourResumeStepProps {
  /** A member came from Home, and goes back there. A new student has no page behind this one. */
  member: boolean;
  /** Real applications sent yesterday. The server leaves it out when the number says little. */
  appliedYesterday?: number | null;
  onBack?: () => void;
  onBuild: () => void;
  onUpload: (file: File) => void;
  onPaste: (text: string) => void;
}

/** Your resume: upload one, or build one. */
export function YourResumeStep({ appliedYesterday, onBack, onBuild, onUpload, onPaste }: Readonly<YourResumeStepProps>) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);

  const accept = (file: File | undefined) => {
    if (!file) return;
    const wrong = resumeFileProblem(file);
    setProblem(wrong);
    if (!wrong) onUpload(file);
  };

  if (pasting) return <PasteStep onBack={() => setPasting(false)} onText={onPaste} />;

  return (
    <div className="flex flex-col gap-5">
      <StepTop title="Your resume" onBack={onBack} />
      <div className="flex flex-col gap-2">
        <h2 className="m-0 text-[26px] font-semibold leading-8 tracking-[-0.02em] text-[#0A1931]">Give us your resume</h2>
        <p className="m-0 text-[14px] leading-[21px] text-[#5F6B80]">We read it and fill in your details. You check them before anything is used.</p>
      </div>

      {problem && (
        <ErrorNote action={(
          <button type="button" onClick={() => setPasting(true)} className="cursor-pointer self-start font-semibold underline underline-offset-2">Paste text instead</button>
        )}>{problem}</ErrorNote>
      )}

      <input ref={input} type="file" accept={RESUME_ACCEPT} className="hidden" aria-label="Choose your resume file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file can be chosen again.
          event.target.value = "";
          accept(file);
        }} />

      <div className="grid gap-4 sm:grid-cols-2">
        <button type="button" aria-label="Upload your resume, PDF or DOCX, up to 10 MB" onClick={() => input.current?.click()}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); accept(event.dataTransfer.files?.[0]); }}
          className={`flex cursor-pointer flex-col gap-4 rounded-[20px] bg-[#5E4DB2] p-[22px] text-left text-white transition hover:bg-[#4A3E8F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] motion-reduce:transition-none ${dragging ? "ring-4 ring-[#5F4DB2]/30" : ""}`}>
          <span className="grid size-11 place-items-center rounded-full bg-[#4A3E8F]"><Upload size={22} aria-hidden="true" /></span>
          <span className="flex flex-1 flex-col gap-1">
            <span className="text-[21px] font-semibold leading-[27px] tracking-[-0.01em]">Upload your resume</span>
            <span className="text-[14px] leading-5 text-[#E9E3FA]">Choose a file or drop it here.</span>
          </span>
          <span className="flex items-center justify-between gap-3 border-t border-white/30 pt-3.5 text-[#E9E3FA]">
            <span className="text-[11px] font-semibold leading-4 tracking-[0.05em]">PDF · DOCX · UP TO 10 MB</span>
            <ArrowRight size={18} aria-hidden="true" />
          </span>
        </button>

        <button type="button" onClick={onBuild}
          className="flex cursor-pointer items-center gap-3 rounded-[20px] border border-[#DDD6C7] bg-white p-[18px] text-left transition hover:border-[#5F4DB2] hover:bg-[#FBF9FE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] motion-reduce:transition-none sm:flex-col sm:items-stretch sm:gap-4 sm:p-[22px]">
          <span className="grid size-11 shrink-0 place-items-center self-start rounded-full bg-[#5F4DB2] text-white"><NotebookPen size={22} aria-hidden="true" /></span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-[16px] font-semibold leading-[22px] text-[#0A1931] sm:text-[21px] sm:leading-[27px]">Build one in a minute</span>
            <span className="text-[13px] leading-[19px] text-[#3A4761] sm:text-[14px] sm:leading-5">No file? Answer 5 quick screens and we put it together for you.</span>
          </span>
          <ArrowRight size={18} className="shrink-0 text-[#5F4DB2] sm:self-end" aria-hidden="true" />
        </button>
      </div>

      {appliedYesterday != null && (
        <p className="m-0 flex items-center gap-2.5 rounded-2xl bg-[#F1EAF7] px-4 py-3 text-[14px] font-medium leading-5 text-[#4A3E8F]">
          <Send size={18} className="shrink-0" aria-hidden="true" />
          {`${appliedYesterday.toLocaleString("en-IN")} applications sent yesterday`}
        </p>
      )}
    </div>
  );
}

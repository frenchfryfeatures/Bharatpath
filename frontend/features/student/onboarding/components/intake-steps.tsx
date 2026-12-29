"use client";

import { useRef, useState } from "react";
import { ClipboardList, Sparkles, X } from "lucide-react";

import { usePinnedBar } from "@/components/assistant/pinned-bar";
import { StudentBackButton } from "@/features/student/components/student-back-button";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { useSubmitResumeTextMutation } from "@/store/student";

import { ErrorNote, fieldBorder, fieldClass, PillButton } from "./ui";

/* The backend's defaults (`resume_max_upload_bytes`, allowed types). The
   upload ticket carries the live values and those win. */
export const RESUME_MAX_BYTES = 10 * 1024 * 1024;
/** What the file picker offers. Both kinds of name, because some phones know only one. */
export const RESUME_ACCEPT = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const RESUME_EXTENSIONS = [".pdf", ".docx"];
const RESUME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

export function resumeFileProblem(file: File, maxBytes = RESUME_MAX_BYTES): string | null {
  const name = file.name.toLowerCase();
  const knownType = RESUME_TYPES.includes(file.type);
  const knownExtension = RESUME_EXTENSIONS.some((extension) => name.endsWith(extension));

  if (name.endsWith(".doc")) {
    return "Old .doc files cannot be read. Save it as a PDF or .docx and try again.";
  }
  if (!knownType && !knownExtension) {
    return "Choose a PDF or DOCX file.";
  }
  if (file.size === 0) {
    return "The selected file is empty. Choose another file.";
  }
  if (file.size > maxBytes) {
    return `The file is larger than ${Math.round(maxBytes / (1024 * 1024))} MB. Choose a smaller PDF or DOCX file.`;
  }
  return null;
}

/* -------------------------------------------------------------------------
 * Paste text
 * ---------------------------------------------------------------------- */
const MIN_PASTE_CHARS = 50;
/** The longest resume the server reads (`MAX_TEXT_CHARS`). Said before it is
 * sent, and never enforced by cutting: a resume cut short is a wrong one. */
const MAX_PASTE_CHARS = 30_000;
const COUNT_DOWN_FROM = 2_000;

const characters = (count: number) =>
  `${count.toLocaleString("en-IN")} ${count === 1 ? "character" : "characters"}`;

export function PasteStep({
  onBack,
  onCreated,
  onText,
}: {
  onBack: () => void;
} & (
  | { onCreated: (resumeVersionId: string) => void; onText?: undefined }
  /** Sign-up: the next page sends it, and shows what went wrong. */
  | { onText: (text: string) => void; onCreated?: undefined }
)) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitText, { isLoading }] = useSubmitResumeTextMutation();
  const pinnedBar = usePinnedBar();
  const box = useRef<HTMLTextAreaElement>(null);
  const characterCount = text.trim().length;
  const room = MAX_PASTE_CHARS - characterCount;
  const tooLong = room < 0;
  // For testing only: on the live site it would put an invented person's work
  // history into somebody's real profile.
  const sampleResume = process.env.NODE_ENV === "development" && "Priya Deshmukh\nPune, Maharashtra\n\nWork Experience\nQuality Lab Intern, Sahyadri Dairy, 2023–2024\nAssisted with sample testing, quality reports, and lab documentation.\n\nEducation\nB.Sc Microbiology, Fergusson College, 2022\n\nSkills\nMicrobial culturing, Lab reporting, MS Excel";

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (characterCount < MIN_PASTE_CHARS) {
      setError("That is too short to be a resume. Paste the whole thing.");
      return;
    }
    if (tooLong) {
      setError(`A resume can be up to ${characters(MAX_PASTE_CHARS)}. Take out what is not part of it and try again.`);
      return;
    }

    if (onText) {
      onText(text.trim());
      return;
    }
    try {
      const created = await submitText(text).unwrap();
      onCreated(created.resumeVersionId);
    } catch (failure) {
      setError(getApiErrorMessage(failure, "We could not read that text. Please try again."));
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-5 text-[#0A1931]">
      <header className="border-b border-[#E7E0D4] pb-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#F1EAF7] text-[#5F4DB2]"><ClipboardList size={23} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1"><h1 className="text-[18px] font-semibold leading-6 tracking-[-0.02em] sm:text-[21px]">Paste your CV / Resume</h1><p className="mt-0.5 text-[13px] text-[#5F6B80] sm:text-[14px]">No file needed · {MIN_PASTE_CHARS} to {characters(MAX_PASTE_CHARS)}</p></div>
          <button type="button" onClick={onBack} aria-label="Close paste resume" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#F3F0E8] text-[#0A1931] transition hover:bg-[#EAE5D9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/40"><X size={23} aria-hidden="true" /></button>
        </div>
      </header>

      <form id="paste-resume-form" onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-5">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {sampleResume ? <button type="button" onClick={() => { setText(sampleResume); setError(null); }} className="flex w-fit items-center gap-2 rounded-full border border-[#D9CFF0] bg-[#F1EAF7] px-4 py-2.5 text-[14px] font-medium text-[#5F4DB2] transition hover:bg-[#E8DFF2]"><Sparkles size={17} aria-hidden="true" />Use sample CV</button> : null}
        <textarea
          ref={box}
          id="paste-text"
          aria-label="Paste your full resume or CV text"
          aria-invalid={tooLong || undefined}
          aria-describedby="paste-length"
          autoFocus
          value={text}
          onChange={(event) => { setText(event.target.value); setError(null); }}
          placeholder="Paste your full resume or CV text here... Include your work experience, education, skills, and summary so we can read your profile properly."
          className={`${fieldClass} ${fieldBorder(Boolean(error) || tooLong)} min-h-[42vh] flex-1 resize-y rounded-[24px] border-2 px-5 py-5 text-[16px] font-normal leading-6 shadow-sm placeholder:text-[#8993A1] sm:min-h-[480px] sm:px-6 sm:py-6`}
        />
        <div id="paste-length" className={`flex items-center justify-between gap-3 px-1 text-[13px] font-semibold sm:text-[14px] ${tooLong ? "text-[#993A22]" : "text-[#85650F]"}`}>
          <span>{characterCount < MIN_PASTE_CHARS ? `${characterCount} / ${MIN_PASTE_CHARS} characters min` : `${characterCount.toLocaleString("en-IN")} of up to ${characters(MAX_PASTE_CHARS)}`}</span>
          <span className="text-right">
            {characterCount < MIN_PASTE_CHARS ? `${MIN_PASTE_CHARS - characterCount} more characters needed`
              : tooLong ? `${characters(-room)} over. Shorten it to continue.`
              : room <= COUNT_DOWN_FROM ? `${characters(room)} left`
              : "Ready to continue"}
          </span>
        </div>
        <section className="rounded-[20px] border border-[#E7E0D4] bg-[#F7F4EC] p-4 sm:p-5">
          <h2 className="mb-2 flex items-center gap-2 text-[14px] font-semibold text-[#0A1931]"><span aria-hidden="true">💡</span>What to include</h2>
          <ul className="m-0 list-disc space-y-1 pl-5 text-[13px] leading-5 text-[#5F6B80] sm:text-[14px]">
            <li>Job titles, company names, and dates of work</li>
            <li>Degrees, colleges, and completion years</li>
            <li>Technical and professional skills</li>
          </ul>
        </section>
      </form>

      <footer ref={pinnedBar} data-pinned-bar className="sticky bottom-0 z-20 border-t border-[#E7E0D4] bg-[#FFFCF7]/95 py-3 backdrop-blur">
        <div className="flex gap-3">
          <StudentBackButton onClick={onBack} />
          {text && <button type="button" onClick={() => { setText(""); setError(null); box.current?.focus(); }} className="inline-flex min-h-11 shrink-0 cursor-pointer items-center self-center rounded-full px-3 text-[14px] font-semibold text-[#5F4DB2] hover:bg-[#F1EAF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/40">Clear</button>}
          <PillButton type="submit" form="paste-resume-form" isLoading={isLoading} disabled={characterCount < MIN_PASTE_CHARS || tooLong} className="flex-1 rounded-[16px] py-3.5">Continue</PillButton>
        </div>
      </footer>
    </div>
  );
}

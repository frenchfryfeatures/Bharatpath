"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useIntakeCareerResumeMutation } from "@/features/student/profile/career-api";
import { useLazyGetResumeVersionQuery, useSubmitResumeTextMutation, type ResumeSection } from "@/store/student";
import { serverSaid } from "../server-said";
import { PasteStep, RESUME_ACCEPT, resumeFileProblem } from "./intake-steps";
import { ReadingCard, formatSize } from "./reading-card";
import { StepTop } from "./step-top";
import { ErrorNote, PillButton } from "./ui";

interface ReadingStepProps {
  source: { file: File } | { text: string };
  onBack: () => void;
  onTryAnother: (file: File) => void;
  onPaste: (text: string) => void;
  onWithoutCv: () => void;
  /** A failure is said here, and can be tried again. */
  onReady: (versionId: string) => void | Promise<void>;
}

const NOT_REACHED = "We could not reach BharatPath. Check your connection and try again.";

/**
 * One file or one pasted text, read from the start: give another one a new
 * `key`. Nothing is written to the profile here. What they approve on "Check
 * your details" is what is saved.
 */
export function ReadingStep({ source, onBack, onTryAnother, onPaste, onWithoutCv, onReady }: Readonly<ReadingStepProps>) {
  const [sendFile] = useIntakeCareerResumeMutation();
  const [sendText] = useSubmitResumeTextMutation();
  const [readVersion] = useLazyGetResumeVersionQuery();
  /** What the server found, once it has been read. */
  const [found, setFound] = useState<{ sections: ResumeSection[] | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [going, setGoing] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** Made by the server. Trying again reads this one: sending it twice would make a second resume. */
  const created = useRef<string | null>(null);
  const running = useRef(false);
  const isFile = "file" in source;

  const read = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setProblem(null);
    try {
      if (!created.current) {
        setSending(true);
        created.current = "file" in source
          ? (await sendFile(source.file).unwrap()).resume_version_id
          : (await sendText(source.text).unwrap()).resumeVersionId;
        setSending(false);
      }
      const { sections } = await readVersion(created.current).unwrap();
      setFound({ sections });
    } catch (error) {
      setProblem(serverSaid(error, NOT_REACHED));
    } finally {
      setSending(false);
      running.current = false;
    }
  }, [source, sendFile, sendText, readVersion]);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Asked for once the page is drawn.
    void Promise.resolve().then(read);
  }, [read]);

  // Only while it is on its way: once the server has it, coming back finds it.
  useEffect(() => {
    if (!sending) return;
    const leaving = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", leaving);
    return () => window.removeEventListener("beforeunload", leaving);
  }, [sending]);

  const review = async () => {
    if (!created.current) return;
    setGoing(true);
    setProblem(null);
    try { await onReady(created.current); } catch (error) { setProblem(serverSaid(error, NOT_REACHED)); } finally { setGoing(false); }
  };

  if (pasting) return <PasteStep onBack={() => setPasting(false)} onText={onPaste} />;

  const failed = Boolean(problem) && !found;
  return (
    <div className="flex flex-col gap-5">
      <StepTop title={isFile ? "Reading your resume" : "Analyzing pasted text"} onBack={onBack} />
      <p className="m-0 text-[15px] leading-[22px] text-[#3A4761]">
        {isFile
          ? "This takes about ten seconds, and you check it next. Scoring starts once you have a plan or a college seat."
          : "Extracting your work history, skills, and education from your text."}
      </p>

      {problem && (
        <ErrorNote>
          {failed && <strong className="block font-semibold">We could not read your resume</strong>}
          {problem}
        </ErrorNote>
      )}

      <ReadingCard
        name={isFile ? source.file.name : "Pasted text"}
        detail={`${isFile ? formatSize(source.file.size) : `${source.text.length.toLocaleString("en-IN")} characters`} · ${found ? "read" : failed ? "not read" : "reading"}`}
        state={found ? "found" : failed ? "failed" : "reading"}
        sections={found?.sections}
      />

      {failed ? (
        <div className="flex flex-col gap-3">
          <PillButton size="compact" onClick={() => void read()}>Retry</PillButton>
          <div className="grid gap-3 sm:grid-cols-2">
            <PillButton size="compact" variant="outline" onClick={() => setPasting(true)}>Paste text instead</PillButton>
            <PillButton size="compact" variant="outline" onClick={() => picker.current?.click()}>Try another file</PillButton>
          </div>
          <input ref={picker} type="file" accept={RESUME_ACCEPT} className="hidden" aria-label="Choose your resume file"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              const wrong = resumeFileProblem(file);
              setRefused(wrong);
              if (!wrong) onTryAnother(file);
            }} />
          {refused && <ErrorNote>{refused}</ErrorNote>}
          <PillButton variant="ghost" onClick={onWithoutCv} className="self-center text-[#5F4DB2] underline underline-offset-2">Go on without a CV</PillButton>
        </div>
      ) : (
        <PillButton onClick={() => void review()} disabled={!found} isLoading={going}>{found ? "Review what we found" : "Reading…"}</PillButton>
      )}
    </div>
  );
}

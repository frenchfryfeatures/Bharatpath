"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useGetInterviewSessionQuery, useGetInterviewQuestionAudioQuery, useGetInterviewUploadMutation, useCompleteInterviewAnswerMutation, useNextInterviewQuestionMutation, useCompleteInterviewMutation } from "@/store/student/learning.api";
import { StudentPage } from "@/features/student/shell";
import { Skeleton } from "@/components/common/loading";
import { getApiErrorCode, getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { Brain, Clock, LoaderCircle, Mic, Sparkles, Square, Volume2 } from "lucide-react";
import { MeterBar, PillButton, SectionEyebrow, StatusChip, StudentAudioPlayer, StudentCard, StudentErrorState } from "@/features/student/components";

// Match the interview API's minimum answer size and duration.
const MIN_ANSWER_BYTES = 1024;
const MIN_ANSWER_MS = 1_000;
const NO_ANSWER_MESSAGE = "The recording did not capture enough audio to save. Check that your microphone is selected and unmuted, then speak and record again.";
const RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

type AnswerClip = { blob: Blob; url: string; durationMs: number };

const clock = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

function ReadQuestionAloud({ prompt, autoPlay }: { prompt: string; autoPlay: boolean }) {
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState("");

  const stop = useCallback(() => {
    if (!utterance.current) return;
    utterance.current = null;
    window.speechSynthesis.cancel();
  }, []);

  const read = useCallback((automatic: boolean) => {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      setError("Read-aloud is unavailable in this browser.");
      return;
    }
    stop();
    setError("");
    const next = new SpeechSynthesisUtterance(prompt);
    utterance.current = next;
    next.onstart = () => {
      if (utterance.current === next) setSpeaking(true);
    };
    next.onend = () => {
      if (utterance.current !== next) return;
      utterance.current = null;
      setSpeaking(false);
    };
    next.onerror = () => {
      if (utterance.current !== next) return;
      utterance.current = null;
      setSpeaking(false);
      setError(automatic ? "Select Read question aloud to listen." : "Your browser could not read the question aloud.");
    };
    window.speechSynthesis.speak(next);
  }, [prompt, stop]);

  useEffect(() => {
    const timer = autoPlay ? setTimeout(() => read(true), 0) : undefined;
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [autoPlay, read, stop]);

  return (
    <div className="mt-4 space-y-2">
      <PillButton variant="secondary" icon={<Volume2 size={16} />} onClick={() => {
        if (speaking) {
          stop();
          setSpeaking(false);
        } else {
          read(false);
        }
      }}>
        {speaking ? "Stop reading" : "Read question aloud"}
      </PillButton>
      {error && <p role="status" className="text-xs text-[#5F6B80]">{error}</p>}
    </div>
  );
}

function QuestionAudio({ sessionId, index, prompt, audioOffered, autoPlay }: {
  sessionId: string;
  index: number;
  prompt: string;
  audioOffered: boolean;
  autoPlay: boolean;
}) {
  const audio = useGetInterviewQuestionAudioQuery({ id: sessionId, index }, { skip: !audioOffered });
  const [playbackFailed, setPlaybackFailed] = useState(false);
  if (audioOffered && audio.isLoading) return <p className="mt-3 flex items-center gap-2 text-[12px] text-[#5F6B80]"><LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Loading audio…</p>;
  if (!audioOffered || !audio.data?.url || playbackFailed) return <ReadQuestionAloud prompt={prompt} autoPlay={autoPlay} />;
  return <StudentAudioPlayer src={audio.data.url} autoPlay={autoPlay} label="the question" heading="Interviewer audio" className="mt-4" onPlaybackError={() => setPlaybackFailed(true)} />;
}

/** Shown from the moment an answer is sent until the next question is on screen. */
function NextQuestionWait() {
  // The core icon alternates between a question mark and the thinking brain until the question arrives.
  const [thinking, setThinking] = useState(false);
  useEffect(() => {
    const swap = setInterval(() => setThinking((value) => !value), 2200);
    return () => clearInterval(swap);
  }, []);
  return <div role="status" aria-live="polite" aria-busy="true" className="flex min-h-[420px] flex-col items-center justify-center px-6 py-10 text-center">
    <style>{`
      @keyframes bp-wait-ripple { 0% { transform: scale(0.62); opacity: 0.9; } 100% { transform: scale(1.12); opacity: 0; } }
      @keyframes bp-wait-breathe { 0%, 100% { transform: scale(0.94); opacity: 0.75; } 50% { transform: scale(1.06); opacity: 1; } }
      @keyframes bp-wait-float { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-6px) scale(1.05); } }
      @keyframes bp-wait-twinkle { 0%, 100% { transform: scale(1) rotate(0deg); } 50% { transform: scale(1.25) rotate(25deg); } }
      @keyframes bp-wait-swap { 0% { transform: scale(0.4) rotate(-12deg); opacity: 0; } 100% { transform: scale(1) rotate(0); opacity: 1; } }
      @keyframes bp-wait-dots { 0%, 20% { opacity: 0.2; } 50% { opacity: 1; } 100% { opacity: 0.2; } }
      @media (prefers-reduced-motion: reduce) { .bp-wait * { animation: none !important; } }
    `}</style>
    <span className="bp-wait relative grid h-[230px] w-[230px] place-items-center">
      <span className="absolute inset-0 rounded-full border-[3px] border-[#DCD3F3]" style={{ animation: "bp-wait-ripple 2.2s ease-out infinite" }} />
      <span className="absolute inset-0 rounded-full border-[3px] border-[#DCD3F3]" style={{ animation: "bp-wait-ripple 2.2s ease-out 1.1s infinite" }} />
      <span className="absolute inset-[34px] rounded-full bg-[#F1EDFA]" style={{ animation: "bp-wait-breathe 2.2s ease-in-out infinite" }} />
      <span className="relative grid h-[116px] w-[116px] place-items-center rounded-full bg-[#5F4DB2] text-white shadow-[0_12px_30px_rgba(95,77,178,0.35)]" style={{ animation: "bp-wait-float 2.2s ease-in-out infinite" }}>
        {thinking ? <>
          <span key="brain" className="grid place-items-center" style={{ animation: "bp-wait-swap 0.5s ease-out" }}><Brain size={52} fill="currentColor" strokeWidth={1.5} aria-hidden="true" /></span>
          <span key="spark" className="absolute -right-1 -top-1 grid h-9 w-9 place-items-center rounded-full bg-[#3B2E7E] text-[#FFC85A]" style={{ animation: "bp-wait-twinkle 1.6s ease-in-out infinite" }}><Sparkles size={18} fill="currentColor" aria-hidden="true" /></span>
        </> : <span key="question" className="grid place-items-center" style={{ animation: "bp-wait-swap 0.5s ease-out" }}><span className="text-[64px] font-bold leading-none" aria-hidden="true">?</span></span>}
      </span>
    </span>
    <p className="mt-6 max-w-[260px] text-[20px] font-bold leading-[26px] text-[#0A1931]">Please wait, next question is coming…</p>
  </div>;
}

export default function InterviewSessionPage() {
  const id = useParams<{ sessionId: string }>().sessionId;
  const session = useGetInterviewSessionQuery(id);
  const [upload] = useGetInterviewUploadMutation();
  const [completeAnswer] = useCompleteInterviewAnswerMutation();
  const [nextQuestion, nextState] = useNextInterviewQuestionMutation();
  const [complete, completeState] = useCompleteInterviewMutation();
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const started = useRef(0);
  const mounted = useRef(false);
  const [clip, setClip] = useState<AnswerClip | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [recording, setRecording] = useState(false);
  const [openingMic, setOpeningMic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = session.data?.questions.find((q) => session.data?.answers.find((a) => a.question_index === q.index)?.upload_state !== "STORED");
  useEffect(() => () => {
    if (clip) URL.revokeObjectURL(clip.url);
  }, [clip]);

  const releaseRecording = useCallback(() => {
    if (stopTimer.current !== null) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    const active = recorder.current;
    recorder.current = null;
    if (active && active.state !== "inactive") active.stop();
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      releaseRecording();
    };
  }, [releaseRecording]);

  useEffect(() => {
    if (!recording) return;
    const tick = setInterval(() => setElapsed(performance.now() - started.current), 250);
    return () => clearInterval(tick);
  }, [recording]);

  async function record() {
    setError("");
    setClip(null);
    setOpeningMic(true);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const track = media.getAudioTracks()[0];
      if (!track || !track.enabled || track.readyState !== "live") {
        throw new Error("The microphone did not open. Check your input device and try again.");
      }

      const mimeType = RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error("This browser cannot record in a supported audio format.");

      const chunks: Blob[] = [];
      const next = new MediaRecorder(media, { mimeType, audioBitsPerSecond: 48_000 });
      const failRecording = () => {
        if (recorder.current !== next) return;
        releaseRecording();
        setRecording(false);
        setError("The microphone stopped recording. Check your input device and record again.");
      };
      track.addEventListener("ended", failRecording, { once: true });
      next.onerror = failRecording;
      next.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      next.onstop = () => {
        if (recorder.current !== next || !mounted.current) return;
        const durationMs = Math.round(performance.now() - started.current);
        releaseRecording();
        setRecording(false);
        const blob = new Blob(chunks, { type: chunks[0]?.type || next.mimeType });
        if (durationMs < MIN_ANSWER_MS) {
          setError("Record at least one second before stopping.");
          return;
        }
        if (blob.size < MIN_ANSWER_BYTES) {
          setError(NO_ANSWER_MESSAGE);
          return;
        }
        setClip({ blob, url: URL.createObjectURL(blob), durationMs });
      };

      recorder.current = next;
      started.current = performance.now();
      setElapsed(0);
      next.start();
      setRecording(true);
      stopTimer.current = setTimeout(() => {
        if (next.state === "recording") next.stop();
      }, (current?.answer_seconds ?? 120) * 1000);
    } catch (cause) {
      if (!mounted.current) return;
      releaseRecording();
      setError(cause instanceof Error && cause.name === "Error" ? cause.message
        : "The microphone could not start recording. Check permission and try again.");
    } finally {
      if (mounted.current) setOpeningMic(false);
    }
  }

  function stop() {
    const active = recorder.current;
    if (active?.state === "recording") active.stop();
  }

  async function send() {
    if (!clip || !current || busy) return;
    setBusy(true);
    setError("");
    let answerSaved = false;
    try {
      const signed = await upload({ id, index: current.index }).unwrap();
      const contentType = clip.blob.type.split(";")[0];
      if (clip.blob.size > signed.max_bytes || clip.durationMs > signed.max_duration_ms || !signed.accepted_types.includes(contentType)) {
        throw new Error("Recording format, size or length is not accepted. Please record again.");
      }

      let response: Response;
      try {
        response = await fetch(signed.url, { method: "PUT", headers: { "Content-Type": contentType }, body: clip.blob });
      } catch {
        throw new Error("Your recording did not go through. Check your connection and send it again.");
      }
      if (!response.ok) throw new Error("Your recording was not accepted. Try sending it again.");
      await completeAnswer({ id, index: current.index, durationMs: clip.durationMs }).unwrap();
      answerSaved = true;
      setClip(null);

      const nextIndex = current.index + 1;
      if (nextIndex < (session.data?.questions_total ?? 0) &&
          !session.data?.questions.some((question) => question.index === nextIndex)) {
        await nextQuestion(id).unwrap();
      }
    } catch (cause) {
      if (getApiErrorCode(cause) === "answer_too_small") {
        setClip(null);
        setError(NO_ANSWER_MESSAGE);
      } else {
        setError(answerSaved ? "Your answer is saved. Request the next question to continue."
          : cause instanceof Error ? cause.message : getApiErrorMessage(cause, "Could not save the answer. Please retry."));
      }
    } finally {
      if (answerSaved) await session.refetch();
      setBusy(false);
    }
  }
  async function finish() { setError(""); try { await complete(id).unwrap(); await session.refetch(); } catch { setError("Could not finish the interview. Please retry."); } }
  const total = session.data?.questions_total ?? 0;
  const storedCount = session.data?.questions.filter((q) => session.data?.answers.find((a) => a.question_index === q.index)?.upload_state === "STORED").length ?? 0;
  // FAILED is about the feedback: the answers were all given and saved.
  const done = ["COMPLETED", "EVALUATED", "FAILED"].includes(session.data?.state ?? "");
  const allStored = session.data?.answers.every((a) => a.upload_state === "STORED");
  return <StudentPage>
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
    {session.isLoading ? (
      <div role="status" aria-label="Loading your interview" className="flex flex-col gap-4">
        <StudentCard className="!p-5"><Skeleton width="35%" height={14} radius={6} /><Skeleton className="mt-4" width="100%" height={6} radius={999} /></StudentCard>
        <StudentCard className="!p-5"><Skeleton width="75%" height={24} radius={8} /><Skeleton className="mt-3" width="52%" height={13} radius={6} /><Skeleton className="mt-7" width="100%" height={88} radius={15} /></StudentCard>
      </div>
    ) : givesWay(session) ? (
      <StudentErrorState title="Interview unavailable" error={session.error} fallback="We could not load this interview." onRetry={() => void session.refetch()} />
    ) : session.data ? <>
      <StudentCard className="!p-5">
        <div className="flex items-center justify-between gap-3">
          <SectionEyebrow>{current ? `Question ${current.index + 1} of ${total}` : "Mock interview"}</SectionEyebrow>
          <span className="shrink-0 text-[12px] font-semibold text-[#5F6B80]">{storedCount} of {total} answers saved</span>
        </div>
        <div className="mt-3"><MeterBar value={total ? (storedCount / total) * 100 : 0} height={6} /></div>
      </StudentCard>

      {busy ? <NextQuestionWait /> : current ? <StudentCard className="!p-5 sm:!p-6">
        <h2 className="text-[20px] font-semibold leading-[28px] text-[#0A1931] sm:text-[22px] sm:leading-[30px]">{current.prompt}</h2>
        {!recording && !openingMic && (
          <QuestionAudio key={`${id}-${current.index}`} sessionId={id} index={current.index}
            prompt={current.prompt}
            audioOffered={current.audio_offered ?? (session.data.question_set_code === "ADAPTIVE" && current.key == null)}
            autoPlay={!clip} />
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <StatusChip tone="neutral" icon={<Clock size={12} />}>{current.preparation_seconds}s to prepare</StatusChip>
          <StatusChip tone="waiting" icon={<Mic size={12} />}>Up to {current.answer_seconds}s to answer</StatusChip>
        </div>

        <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl bg-[#F7F4EC] px-4 py-6 text-center">
          {recording ? <>
            <span className="relative grid h-16 w-16 place-items-center"><span className="absolute inset-0 rounded-full bg-red-500/25" /><span className="relative grid h-12 w-12 place-items-center rounded-full bg-red-600 text-white"><Mic size={22} /></span></span>
            <p className="text-[14px] font-semibold text-[#0A1931]">Recording in progress. Speak clearly.</p>
            <p className="font-mono text-[15px] font-bold tabular-nums text-red-600">{clock(elapsed)} / {clock(current.answer_seconds * 1000)}</p>
            <PillButton variant="secondary" onClick={stop} icon={<Square size={14} fill="currentColor" />} className="!px-6 !py-3 !text-[14px]">Stop recording</PillButton>
          </> : <>
            <span className="grid h-14 w-14 place-items-center rounded-full bg-white text-[#5F4DB2] shadow-sm"><Mic size={22} /></span>
            <p className="text-[13px] text-[#5F6B80]">{clip ? "Happy with it? Save, or record again." : "Press record when you are ready."}</p>
            <PillButton onClick={record} disabled={busy || openingMic} icon={<Mic size={16} />} className="!px-6 !py-3 !text-[14px]">{clip ? "Record again" : "Record answer"}</PillButton>
          </>}
        </div>

        {clip && !recording ? <div className="mt-4 space-y-4">
          <StudentAudioPlayer src={clip.url} knownDurationMs={clip.durationMs} label="your answer" />
          <PillButton onClick={send} disabled={busy} className="w-full !py-3.5 !text-[14px]">Keep and send answer</PillButton>
        </div> : null}
      </StudentCard> : done ? <StudentCard className="!p-6 text-center">
        <h2 className="text-[20px] font-semibold text-[#0A1931]">Interview completed</h2>
        <p className="mt-1 text-[13px] text-[#5F6B80]">Nice work. Your answers are saved.</p>
        <Link href={`/student/interview/${id}/feedback`} className="mt-4 inline-block text-[13px] font-semibold text-[#5F4DB2] hover:underline">View interview feedback</Link>
      </StudentCard> : allStored ? <StudentCard className="!p-6 text-center">
        <h2 className="text-[20px] font-semibold text-[#0A1931]">All answers saved</h2>
        <p className="mt-1 text-[13px] text-[#5F6B80]">Finish to complete the session.</p>
        <PillButton onClick={finish} disabled={completeState.isLoading} className="mt-4 !px-8 !py-3 !text-[14px]">{completeState.isLoading ? "Finishing…" : "Finish interview"}</PillButton>
      </StudentCard> : <StudentCard className="!p-6 text-center">
        <p className="text-[14px] font-semibold text-[#0A1931]">{nextState.isLoading ? "Interviewer is thinking…" : "Your next question is ready to request."}</p>
        <PillButton variant="secondary" disabled={nextState.isLoading} onClick={async () => { try { await nextQuestion(id).unwrap(); await session.refetch(); } catch { setError("Could not prepare the next question. Please retry."); } }} className="mt-4 !px-6 !py-3 !text-[14px]">Get next question</PillButton>
      </StudentCard>}
    </> : null}
    {!busy && error && <StudentErrorState variant="inline" message={error} />}
  </div></StudentPage>;
}

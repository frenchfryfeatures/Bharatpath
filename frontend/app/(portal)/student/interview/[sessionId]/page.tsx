"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { StudentPage } from "@/features/student/shell";
import { Skeleton } from "@/components/common/loading";
import { ConfirmModal } from "@/components/ui";
import { givesWay } from "@/lib/api/error-message";
import { Brain, Clock, Mic, Sparkles, Square, VideoOff } from "lucide-react";
import { MeterBar, PillButton, SectionEyebrow, StatusChip, StudentAudioPlayer, StudentCard, StudentErrorState } from "@/features/student/components";
import { QuestionAudio } from "@/features/student/interview/question-audio";
import { withdrawCamera } from "@/features/student/interview/send-photos";
import { clock, useInterviewRecording } from "@/features/student/interview/use-interview-recording";
import { usePhotoServer } from "@/features/student/interview/use-photo-server";
import { InterviewEntry } from "@/features/student/interview/interview-entry";
import { LeaveInterviewDialog } from "@/features/student/interview/leave-interview-dialog";
import { VideoInterview } from "@/features/student/interview/video-interview";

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
  return <InterviewEntry key={id} target={id}><InterviewSession id={id} /></InterviewEntry>;
}

function InterviewSession({ id }: { id: string }) {
  const interview = useInterviewRecording(id);
  const { session, current, clip, elapsed, recording, openingMic, busy, error, total, storedCount, allStored, done, record, stop } = interview;
  const photos = usePhotoServer(id);
  const [photosKept, setPhotosKept] = useState(false);

  // Said here, because the camera screen is gone by the time it is known.
  async function deletePhotos() {
    setPhotosKept(false);
    if (!(await withdrawCamera(photos, id))) setPhotosKept(true);
  }

  if (interview.camera) {
    return <VideoInterview interview={interview} camera={interview.camera} photos={photos} onCameraOff={() => {
      interview.dropCamera();
      void deletePhotos();
    }} />;
  }

  const endedEarly = session.data?.state === "ABANDONED";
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
        {!done && <Link href="/student/interview" className="mt-2 inline-block text-sm font-semibold text-[#4A3E8F] underline">Leave interview</Link>}
        <div className="mt-3"><MeterBar value={total ? (storedCount / total) * 100 : 0} height={6} /></div>
      </StudentCard>

      {busy ? <NextQuestionWait /> : current ? <StudentCard className="!p-5 sm:!p-6">
        <h2 className="text-[20px] font-semibold leading-[28px] text-[#0A1931] sm:text-[22px] sm:leading-[30px]" lang={interview.language}>{current.prompt}</h2>
        {interview.showQuestionAudio && (
          <QuestionAudio key={`${id}-${current.index}`} sessionId={id} index={current.index}
            audioOffered={interview.audioOffered}
            autoPlay />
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
          <PillButton onClick={() => void interview.send()} disabled={busy} className="w-full !py-3.5 !text-[14px]">Keep and send answer</PillButton>
        </div> : null}
      </StudentCard> : done ? <StudentCard className="!p-6 text-center">
        <h2 className="text-[20px] font-semibold text-[#0A1931]">{endedEarly ? "Interview finished early" : "Interview completed"}</h2>
        <p className="mt-1 text-[13px] text-[#5F6B80]">{endedEarly ? "This attempt has ended." : "Nice work. Your answers are saved."}</p>
        <Link href={endedEarly ? "/student/interview" : `/student/interview/${id}/feedback`} className="mt-4 inline-block text-[13px] font-semibold text-[#5F4DB2] hover:underline">
          {endedEarly ? "View interview history" : "View interview feedback"}
        </Link>
      </StudentCard> : allStored ? <StudentCard className="!p-6 text-center">
        <h2 className="text-[20px] font-semibold text-[#0A1931]">All answers saved</h2>
        <p className="mt-1 text-[13px] text-[#5F6B80]">Finish to complete the session.</p>
        <PillButton onClick={interview.finish} disabled={interview.finishing} className="mt-4 !px-8 !py-3 !text-[14px]">{interview.finishing ? "Finishing…" : "Finish interview"}</PillButton>
      </StudentCard> : <StudentCard className="!p-6 text-center">
        <p className="text-[14px] font-semibold text-[#0A1931]">{interview.askingForNext ? "Interviewer is thinking…" : "Your next question is ready to request."}</p>
        <PillButton variant="secondary" disabled={interview.askingForNext} onClick={interview.askForNext} className="mt-4 !px-6 !py-3 !text-[14px]">Get next question</PillButton>
      </StudentCard>}
    </> : null}
    {!busy && error && <StudentErrorState variant="inline" message={error} />}
    <LeaveInterviewDialog interview={interview} />
    <ConfirmModal
      open={photosKept}
      variant="student"
      icon={<VideoOff size={19} />}
      title="Your camera recording is not deleted yet"
      description="The camera is off, but Bharatpath could not be reached to delete what it recorded. It is deleted within 24 hours in any case."
      confirmLabel="Try again"
      cancelLabel="Close"
      onConfirm={() => void deletePhotos()}
      onClose={() => setPhotosKept(false)}
    />
  </div></StudentPage>;
}

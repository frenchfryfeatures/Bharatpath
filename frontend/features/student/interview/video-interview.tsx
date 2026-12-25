"use client";

/**
 * A video interview in progress (2026-12-23). The student sees their own face
 * and the question lies over it on black glass, as in the app
 * (mobile-app/screens/interview/VideoInterviewScreen.tsx).
 *
 * The answer itself is still audio: this screen adds a picture every few
 * seconds, the live checks and a tip every minute or two. Nothing about the camera can stop an
 * answer being recorded, saved or finished.
 *
 * The camera cannot be turned off here, and the student is told they are
 * recorded, not that pictures are taken (the client, 2026-12-24). Only a camera
 * that fails offers audio, so nobody is left with half an interview paid for.
 *
 * It runs in full screen. Leaving that covers the question with a warning; an
 * answer being recorded carries on behind it.
 */
import { CircleAlert, LoaderCircle, RotateCcw, X } from "lucide-react";
import { StudentAudioPlayer } from "@/features/student/components";
import type { InterviewCamera } from "@/store/student/learning.api";

import { TIP_TEXT, type LiveView } from "./camera-checks";
import { CameraFrame, CameraStage } from "./camera-stage";
import { FullScreenNotice } from "./full-screen-notice";
import { GlassBrand, GlassButton, GlassChip, GlassPanel, TipsSwitch } from "./glass";
import { LeaveInterviewDialog } from "./leave-interview-dialog";
import { LiveChecksPanel, LiveChecksRow, TipCard } from "./live-checks";
import { QuestionAudio } from "./question-audio";
import { sendAnswerPhotos, type PhotoServer } from "./send-photos";
import { useCamera } from "./use-camera";
import { useFullScreen } from "./use-full-screen";
import { clock, type InterviewInProgress } from "./use-interview-recording";
import { useLiveCamera, useLiveTipsSwitch } from "./use-live-camera";

const CAMERA_STATUS: Record<LiveView["camera"], string> = {
  on: "Camera on",
  covered: "Camera covered",
  off: "No picture",
};
/** Characters. A longer question is set smaller, to cover less of the face. */
const LONG_QUESTION = 110;

export function VideoInterview({ interview, camera: settings, photos, onCameraOff }: {
  interview: InterviewInProgress;
  camera: InterviewCamera;
  photos: PhotoServer;
  /** The camera failed and they carry on with audio: what it saw is deleted. */
  onCameraOff: () => void;
}) {
  const { current, recording, clip, busy, error, total, storedCount, allStored } = interview;
  const camera = useCamera();
  const screen = useFullScreen();
  const [tipsOn, setTipsOn] = useLiveTipsSwitch();
  const live = useLiveCamera(camera.video, {
    // The checks are always about now, so they run between answers too.
    running: recording ? "answer" : camera.state === "on" ? "look" : null,
    everyMs: settings.photo_interval_seconds * 1000,
    maxPhotos: settings.max_photos,
    maxBytes: settings.max_photo_bytes,
    sessionId: interview.id,
    tipsOn,
    reviewTips: photos.tips,
  });
  const maxMs = (current?.answer_seconds ?? 120) * 1000;

  const save = () => void interview.send((index) => {
    void live.handOver().then(({ photos: taken, cameraOffSeconds }) =>
      sendAnswerPhotos(photos, interview.id, index, taken, cameraOffSeconds));
  });

  const recordAgain = () => {
    live.discard();
    interview.retake();
  };

  const useAudio = () => {
    live.discard();
    onCameraOff();
  };

  const unsaved = recording || clip !== null || busy;
  const leave = interview.leaving.ask;

  const tip = tipsOn && current && !busy && !clip
    ? (recording ? live.tip?.text : TIP_TEXT[live.view.problems[0]])
    : null;
  const status = camera.state !== "on" ? "off" : live.view.camera;
  const fix = status !== "on" || live.view.problems.length > 0;
  const question = current?.prompt ??
    (allStored ? "That was the last question. Well done." : "Your next question is ready.");

  return (
    <CameraStage
      label="Video interview"
      camera={camera}
      // An answer in hand, or the end of the interview, does not need a picture.
      keepOpen={unsaved || !current}
      onUseAudio={useAudio}
    >
      {screen.needed && <FullScreenNotice left={screen.entered} recording={recording} onEnter={() => void screen.enter()} onLeave={leave} />}
      {/* Before full screen the question is neither shown nor read aloud. */}
      {(screen.entered || !screen.needed) && (
        <div inert={screen.needed} className="contents">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <GlassBrand />
            <div role="img" aria-label={`${storedCount} of ${total} answers saved`} className="mx-auto flex max-w-[560px] flex-1 gap-1.5">
              {Array.from({ length: total }, (_, index) => (
                <span key={index} className={`h-1 flex-1 rounded-full ${index < storedCount ? "bg-[#C9BEFF]" : index === current?.index ? "bg-white" : "bg-white/30"}`} />
              ))}
            </div>
            <GlassPanel className="flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-medium">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${status !== "on" ? "bg-[#FFC76B]" : recording ? "bg-[#FF6B5E]" : "bg-[#6FE3A5]"}`} />
              {recording && status === "on" ? "Recording" : CAMERA_STATUS[status]}
            </GlassPanel>
            <GlassChip aria-label="Leave the interview" onClick={leave} className="w-11"><X size={18} aria-hidden="true" /></GlassChip>
          </div>

          <GlassPanel key={current?.index ?? "none"} className="bp-glass-arrive mx-auto w-full max-w-[760px] rounded-[26px] px-5 pb-5 pt-3.5 sm:px-7 sm:pb-6 sm:pt-4 short-wide:max-w-[1040px] short-wide:pb-3.5 short-wide:pt-2">
            {current && (
              <div className="flex min-h-9 items-center justify-between gap-3">
                <p className="text-[13px] font-medium leading-[18px] text-white/80">Question {current.index + 1} of {total}</p>
                {interview.showQuestionAudio && (
                  <QuestionAudio key={`${interview.id}-${current.index}`} glass sessionId={interview.id} index={current.index}
                    audioOffered={interview.audioOffered} autoPlay />
                )}
              </div>
            )}
            <h1 className={`mt-1.5 max-h-[24dvh] short-wide:mt-0 overflow-y-auto font-semibold tracking-[-0.01em] ${
              question.length > LONG_QUESTION ? "text-[18px] leading-[26px] sm:text-[20px] sm:leading-[29px]" : "text-[21px] leading-[29px] sm:text-[25px] sm:leading-[34px]"}`} lang={current ? interview.language : undefined}>
              {question}
            </h1>
          </GlassPanel>

          <div className="relative flex min-h-0 flex-1 flex-col">
            <CameraFrame fix={fix}>
              {tip && <TipCard key={tip} text={tip} className="m-3.5 lg:hidden" />}
            </CameraFrame>
            <div className="absolute right-0 top-0 hidden w-[256px] space-y-3 lg:block">
              <LiveChecksPanel checks={live.view.checks} />
              {tip && <TipCard key={tip} text={tip} />}
            </div>
          </div>

          <GlassPanel className="mx-auto flex w-full max-w-[560px] flex-col gap-3.5 rounded-[26px] p-4 sm:px-6 sm:py-5">
            {error && !busy && (
              <p role="alert" className="flex items-start gap-2.5 text-[14px] font-medium leading-5">
                <CircleAlert size={18} className="mt-px shrink-0 text-[#FF8478]" aria-hidden="true" />
                {error}
              </p>
            )}
            {busy ? (
              <div role="status" className="flex min-h-[76px] flex-col items-center justify-center gap-3 text-center text-[15px] font-medium leading-[21px]">
                <LoaderCircle size={24} className="animate-spin" aria-hidden="true" />
                {interview.saved ? "The interviewer is thinking of the next question" : "Saving your answer"}
              </div>
            ) : clip ? (
              <>
                <StudentAudioPlayer glass src={clip.url} knownDurationMs={clip.durationMs} label="your answer" />
                <div className="flex gap-2.5">
                  <GlassButton quiet icon={<RotateCcw size={17} aria-hidden="true" />} onClick={recordAgain}>Record again</GlassButton>
                  <GlassButton onClick={save}>Save answer</GlassButton>
                </div>
              </>
            ) : current ? (
              <>
                {tipsOn && live.view.faceChecksUnavailable && !tip && <p className="text-center text-sm text-white">Live face checks unavailable. Centre your face and look towards the lens.</p>}
                <LiveChecksRow checks={live.view.checks} className="border-b border-white/15 pb-3.5 lg:hidden" />
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                  <div className="flex flex-col items-center gap-1.5">
                    <TipsSwitch on={tipsOn} onChange={setTipsOn} />
                    <span aria-hidden="true" className="text-[12px] leading-4 text-white/80">{tipsOn ? "Live tips on" : "Live tips off"}</span>
                  </div>
                  <RecordButton recording={recording} opening={interview.openingMic} used={interview.elapsed / maxMs}
                    onClick={() => {
                      if (recording) return interview.stop();
                      void interview.record();
                    }} />
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="font-mono text-[22px] font-semibold tabular-nums leading-[30px]">{clock(recording ? interview.elapsed : 0)}</span>
                    <span className="text-[12px] leading-4 text-white/80">of {clock(maxMs)}</span>
                  </div>
                </div>
              </>
            ) : allStored ? (
              <>
                <p className="text-center text-[15px] font-medium leading-[21px]">All {total} answers are saved. Finish to get your feedback.</p>
                <GlassButton busy={interview.finishing} onClick={() => void interview.finish()}>Finish interview</GlassButton>
              </>
            ) : (
              <GlassButton busy={interview.askingForNext} onClick={() => void interview.askForNext()}>Get next question</GlassButton>
            )}
          </GlassPanel>
        </div>
      )}

      <LeaveInterviewDialog interview={interview} />
    </CameraStage>
  );
}

const SIZE = 76;
const RIM = 4;
const RADIUS = (SIZE - RIM) / 2;
const AROUND = 2 * Math.PI * RADIUS;

/** Record, and stop: one round button, with the time used as its rim. */
function RecordButton({ recording, opening, used, onClick }: {
  recording: boolean;
  opening: boolean;
  /** 0 to 1 of the time allowed. */
  used: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={opening}
      aria-label={recording ? "Stop recording" : "Record answer"}
      className="relative grid h-[76px] w-[76px] cursor-pointer place-items-center rounded-full transition-transform active:scale-95 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:transition-none"
    >
      <svg width={SIZE} height={SIZE} fill="none" strokeWidth={RIM} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} stroke={recording ? "rgba(255,255,255,0.22)" : "#FFFFFF"} />
        {recording && (
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} stroke="#FF6B5E" strokeLinecap="round"
            strokeDasharray={AROUND} strokeDashoffset={AROUND * (1 - Math.min(1, used))} />
        )}
      </svg>
      <span className={`bg-[#FF6B5E] transition-all duration-200 motion-reduce:transition-none ${recording ? "h-7 w-7 rounded-lg" : "h-14 w-14 rounded-full"}`} />
    </button>
  );
}

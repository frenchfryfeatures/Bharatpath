"use client";

/** An employer's interview from the camera opening to the last answer, in one
 * window: the student sees themselves, starts, and answers. */
import { LogOut } from "lucide-react";
import { useState } from "react";

import { ConfirmModal } from "@/components/ui/confirm-modal";
import { CameraStage } from "@/features/student/interview/camera-stage";
import { FullScreenNotice } from "@/features/student/interview/full-screen-notice";
import { useCamera } from "@/features/student/interview/use-camera";
import { goFullScreen, leaveFullScreen, useFullScreen } from "@/features/student/interview/use-full-screen";
import type { MyAiInterview } from "@/store/student/ai-interviews.api";

import { GetReady } from "./get-ready";
import { company, when, type InterviewKind } from "./interview-words";
import { QuestionStage } from "./question-stage";
import { recordingType } from "./record-take";
import { useInterviewRun } from "./use-interview-run";

export function InterviewRoom({ interview, kind, error, onStart, onUseAudio, onBack, onOver }: {
  interview: MyAiInterview;
  kind: InterviewKind;
  /** Why it did not start. */
  error: string | null;
  /** The interview as started, or null when it was not. */
  onStart: () => Promise<MyAiInterview | null>;
  /** Only before a video interview has started. */
  onUseAudio?: () => void;
  onBack: () => void;
  onOver: () => void;
}) {
  const camera = useCamera({ picture: kind === "VIDEO", sound: true });
  const screen = useFullScreen();
  const [live, setLive] = useState<MyAiInterview | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const run = useInterviewRun({
    interview: live,
    kind,
    stream: camera.stream,
    ready: camera.state === "on" && (screen.entered || !screen.needed),
    onOver,
  });
  const { view } = run;
  const unsent = view.unsent.map((index) => index + 1).join(" and ");
  // The last answers are on their way: the camera has done its work.
  const done = live !== null && ["sending", "sent", "closed"].includes(view.phase);
  const state = camera.state === "on" && !recordingType(kind) ? "unsupported" : camera.state;

  const start = async () => {
    // Now, while this is still the student's own press.
    void goFullScreen();
    setBusy(true);
    const started = await onStart();
    setBusy(false);
    if (started) setLive(started);
    else leaveFullScreen();
  };

  return (
    <CameraStage
      label={`AI Interview with ${company(interview)}`}
      camera={{ ...camera, state }}
      device={kind === "VIDEO" ? "camera and microphone" : "microphone"}
      keepOpen={done}
      onBack={live ? () => setLeaving(true) : onBack}
      onUseAudio={live ? undefined : onUseAudio}
      hint={live?.finish_by ? `You can also go on from another device until ${when(live.finish_by)}.` : undefined}
    >
      {!live ? (
        <GetReady kind={kind} stream={camera.stream} resuming={interview.state === "STARTED"} busy={busy} error={error}
          onStart={() => void start()} onBack={onBack} />
      ) : (
        <>
          {screen.needed && !done && (
            <FullScreenNotice real left={screen.entered} recording={view.phase === "answering"}
              onEnter={() => void screen.enter()} onLeave={() => setLeaving(true)} />
          )}
          {/* Before full screen the question is neither shown nor read aloud. */}
          {(screen.entered || !screen.needed || done) && (
            <div inert={screen.needed && !done} className="contents">
              <QuestionStage run={run} interview={live} kind={kind} stream={camera.stream} onLeave={() => setLeaving(true)} />
            </div>
          )}
        </>
      )}
      <ConfirmModal
        open={leaving}
        variant="student"
        icon={<LogOut size={19} />}
        title="Leave this interview?"
        description={[
          view.phase === "answering" && `This answer is lost. You will be asked the question again, and ${company(interview)} can see that you started it twice.`,
          unsent && `Answer ${unsent} has not been sent yet. If you leave now, you will be asked again.`,
          live?.finish_by && `You can come back until ${when(live.finish_by)}.`,
        ].filter(Boolean).join(" ")}
        confirmLabel="Leave"
        cancelLabel="Stay"
        onConfirm={onBack}
        onClose={() => setLeaving(false)}
      />
    </CameraStage>
  );
}

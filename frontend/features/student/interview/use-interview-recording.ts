"use client";

/**
 * One mock interview in progress: its questions, the recorder, and saving an
 * answer. The audio and the video interview both run on this, so an answer is
 * recorded, stored and followed by the next question in one way only.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { getApiErrorCode, getApiErrorMessage } from "@/lib/api/error-message";
import {
  useCompleteInterviewAnswerMutation,
  useCompleteInterviewMutation,
  useGetInterviewSessionQuery,
  useGetInterviewUploadMutation,
  useNextInterviewQuestionMutation,
} from "@/store/student/learning.api";
import { useLeaveGuard } from "./use-leave-guard";

// Match the interview API's minimum answer size and duration.
const MIN_ANSWER_BYTES = 1024;
const MIN_ANSWER_MS = 1_000;
const NO_ANSWER_MESSAGE = "The recording did not capture enough audio to save. Check that your microphone is selected and unmuted, then speak and record again.";
const RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export type AnswerClip = { blob: Blob; url: string; durationMs: number };

export const clock = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

export function useInterviewRecording(id: string) {
  const session = useGetInterviewSessionQuery(id, { refetchOnMountOrArgChange: true });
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
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  // Turned off in this browser, whether or not the server has heard yet.
  const [cameraDropped, setCameraDropped] = useState(false);
  const [answered, setAnswered] = useState<number | null>(null);
  const [savedThrough, setSavedThrough] = useState(-1);
  const current = session.data?.questions.find((q) => q.index > savedThrough && session.data?.answers.find((a) => a.question_index === q.index)?.upload_state !== "STORED");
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

  // An answer can be two minutes with nobody touching the phone: a screen
  // that went dark in the middle would end the recording.
  useEffect(() => {
    if (!recording) return;
    let lock: WakeLockSentinel | undefined;
    let over = false;
    void navigator.wakeLock?.request("screen").then((held) => {
      if (over) void held.release();
      else lock = held;
    }).catch(() => undefined);
    return () => {
      over = true;
      void lock?.release().catch(() => undefined);
    };
  }, [recording]);

  async function record() {
    if (!current || openingMic || busy || recording) return;
    setAnswered(current.index);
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

  /** Throws the take away without starting another. */
  function retake() {
    setClip(null);
    setError("");
  }

  /** `onStored` runs once the answer is safe, before the next question is
   * asked for: a video interview sends its photos then. */
  async function send(onStored?: (index: number) => void) {
    if (!clip || !current || busy) return;
    setBusy(true);
    setSaved(false);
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
        throw new Error("Your recording could not reach interview storage. Try sending it again.");
      }
      if (!response.ok) throw new Error("Interview storage could not accept your recording. Try sending it again.");
      await completeAnswer({ id, index: current.index, durationMs: clip.durationMs }).unwrap();
      setSavedThrough(current.index);
      answerSaved = true;
      setSaved(true);
      onStored?.(current.index);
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

  async function askForNext() {
    try { await nextQuestion(id).unwrap(); await session.refetch(); } catch { setError("Could not prepare the next question. Please retry."); }
  }

  async function finish() { setError(""); try { await complete(id).unwrap(); await session.refetch(); } catch { setError("Could not finish the interview. Please retry."); } }

  const data = session.data;
  const done = !!data && !["CREATED", "IN_PROGRESS"].includes(data.state);
  const storedCount = data?.questions.filter((q) => q.index <= savedThrough ||
    data.answers.some((a) => a.question_index === q.index && a.upload_state === "STORED")).length ?? 0;
  const leaving = useLeaveGuard(!!data && !done);
  return {
    id,
    session,
    current: done ? undefined : current,
    /** What the questions are in. */
    language: session.data?.language,
    showQuestionAudio: !!current && answered !== current.index && !recording && !openingMic && !clip && !busy,
    clip,
    elapsed,
    recording,
    openingMic,
    busy,
    /** While `busy`: the answer is in, and the next question is being written. */
    saved,
    error,
    audioOffered: Boolean(current && (current.audio_offered ?? (data?.question_set_code === "ADAPTIVE" && current.key == null))),
    total: data?.questions_total ?? 0,
    storedCount,
    allStored: !!data && storedCount === data.questions_total,
    done,
    askingForNext: nextState.isLoading,
    finishing: completeState.isLoading,
    /** null for audio, once it is over, and from the moment it is turned off. */
    camera: done || cameraDropped ? null : data?.camera ?? null,
    record,
    stop,
    retake,
    send,
    askForNext,
    finish,
    dropCamera: () => setCameraDropped(true),
    /** Whether to ask before leaving, and what was answered. */
    leaving,
  };
}

export type InterviewInProgress = ReturnType<typeof useInterviewRecording>;

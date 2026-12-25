"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type CameraState = "asking" | "on" | "blocked" | "none" | "busy" | "lost" | "unsupported";

const WHY: Record<string, CameraState> = {
  NotAllowedError: "blocked",
  SecurityError: "blocked",
  NotFoundError: "none",
  OverconstrainedError: "none",
  NotReadableError: "busy",
  AbortError: "busy",
};

/** The student's own camera, open for as long as the screen using it is. No
 * sound unless asked: a practice recording has its own microphone. An
 * employer's interview records both together, or `sound` alone. */
export function useCamera({ picture = true, sound = false }: { picture?: boolean; sound?: boolean } = {}) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [state, setState] = useState<CameraState>("asking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let here = true;
    let opened: MediaStream | null = null;
    const close = () => opened?.getTracks().forEach((track) => track.stop());
    const open = async () => {
      // Missing altogether on a page that is not https.
      if (!navigator.mediaDevices?.getUserMedia) return setState("unsupported");
      try {
        // With sound it is recorded and sent: a size that a whole answer can travel in.
        const [width, height] = sound ? [960, 540] : [1280, 720];
        opened = await navigator.mediaDevices.getUserMedia({
          video: picture && { facingMode: "user", width: { ideal: width }, height: { ideal: height } },
          audio: sound,
        });
        if (!here) return close();
        // Unplugged, or permission taken back.
        opened.getTracks().forEach((track) => track.addEventListener("ended", () => {
          if (!here) return;
          setStream(null);
          setState("lost");
        }));
        setStream(opened);
        setState("on");
      } catch (cause) {
        if (here) setState(WHY[cause instanceof Error ? cause.name : ""] ?? "busy");
      }
    };
    void open();
    return () => {
      here = false;
      close();
    };
  }, [attempt, picture, sound]);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.srcObject = stream;
    if (stream) void element.play().catch(() => undefined);
  }, [stream]);

  const retry = useCallback(() => {
    setState("asking");
    setAttempt((count) => count + 1);
  }, []);

  return { video, stream, state, retry };
}

export type Camera = ReturnType<typeof useCamera>;

"use client";

/** Whether the microphone hears the student: rings that open with their voice. */
import { useEffect, useRef, type ReactNode } from "react";

/** Below this a room is quiet; a voice near the microphone is well above it. */
const SPEECH_DB = -45;
const QUIET_DB = -60;
const LOUD_DB = -18;
/** So much of it, so one knock on the table is not a voice. */
const ENOUGH_MS = 250;

export function Voice({ stream, onHeard, className = "", children }: {
  stream: MediaStream | null;
  /** The first time they are heard. */
  onHeard?: () => void;
  className?: string;
  children?: ReactNode;
}) {
  const rings = useRef<HTMLSpanElement>(null);
  const heard = useRef(onHeard);
  useEffect(() => {
    heard.current = onHeard;
  }, [onHeard]);

  useEffect(() => {
    if (!stream?.getAudioTracks().length) return;
    let context: AudioContext;
    let frame = 0;
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      void context.resume().catch(() => undefined);
      const samples = new Float32Array(analyser.fftSize);
      let level = 0;
      let speech = 0;
      let before = performance.now();
      const look = () => {
        analyser.getFloatTimeDomainData(samples);
        let power = 0;
        for (const sample of samples) power += sample * sample;
        const db = 10 * Math.log10(power / samples.length + 1e-12);
        const at = performance.now();
        if (db > SPEECH_DB) speech += Math.min(50, at - before);
        before = at;
        if (speech > ENOUGH_MS) {
          speech = -Infinity;
          heard.current?.();
        }
        const now = Math.min(1, Math.max(0, (db - QUIET_DB) / (LOUD_DB - QUIET_DB)));
        level = now > level ? now : level * 0.88 + now * 0.12;
        rings.current?.style.setProperty("--voice", level.toFixed(3));
        frame = requestAnimationFrame(look);
      };
      look();
    } catch {
      // This browser cannot measure sound. It can still record it.
      heard.current?.();
      return;
    }
    return () => {
      cancelAnimationFrame(frame);
      void context.close().catch(() => undefined);
    };
  }, [stream]);

  return (
    <span ref={rings} className={`relative grid place-items-center rounded-full ${className}`}>
      {[0.55, 0.28].map((reach) => (
        <span key={reach} aria-hidden="true"
          className="absolute inset-0 rounded-full bg-[#C9BEFF]/20 will-change-transform"
          style={{ transform: `scale(calc(1 + var(--voice, 0) * ${reach}))` }} />
      ))}
      <span className="relative grid h-full w-full place-items-center rounded-full bg-[#C9BEFF]/25 text-white">{children}</span>
    </span>
  );
}

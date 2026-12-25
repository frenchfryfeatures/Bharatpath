"use client";

import { useEffect, useRef, useState } from "react";

import type { RecordedQuestion } from "./types";

type Recording = NonNullable<RecordedQuestion["recording"]>;

/**
 * One recorded answer, with the browser's own controls. A recording made in a
 * browser carries no length, so the scrub bar would not work: jumping past the
 * end makes the browser find it, and then we go back to the start.
 */
export function AnswerPlayer({
  recording,
  label,
  onStale,
}: Readonly<{
  recording: Recording;
  label: string;
  /** The link has stopped working. Links last ten minutes. */
  onStale: () => void;
}>) {
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const measuring = useRef(false);
  // Where to carry on from when a new link replaces one that ran out.
  const place = useRef(0);
  // A new link is asked for once. A recording that still will not play is
  // broken, and every set of links is written down as an opening.
  const asked = useRef(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    measuring.current = false;
  }, [recording.url]);

  const failed = () => {
    if (asked.current) {
      setBroken(true);
      return;
    }
    asked.current = true;
    onStale();
  };
  const begin = () => {
    asked.current = false;
    const element = player.current;
    if (!element) return;
    if (Number.isFinite(element.duration)) {
      if (place.current > 0) element.currentTime = place.current;
      return;
    }
    measuring.current = true;
    element.currentTime = Number.MAX_SAFE_INTEGER;
  };
  const measured = () => {
    const element = player.current;
    if (!element || !measuring.current || !Number.isFinite(element.duration)) return;
    measuring.current = false;
    element.currentTime = place.current;
  };

  const shared = {
    ref: player,
    src: recording.url,
    controls: true,
    controlsList: "nodownload",
    preload: "metadata",
    "aria-label": label,
    onLoadedMetadata: begin,
    onDurationChange: measured,
    onTimeUpdate: () => {
      const element = player.current;
      if (element && !measuring.current) place.current = element.currentTime;
      measured();
    },
    onError: failed,
  };

  if (broken) {
    return (
      <p role="alert" className="rounded-[12px] bg-[#f3f4f7] p-6 text-center text-[13px] text-[#4f5969]">
        This recording could not be played. Close this window and open it again.
      </p>
    );
  }

  return recording.mime.startsWith("video/") ? (
    <video {...shared} playsInline className="aspect-video w-full rounded-[12px] bg-[#10141d] object-contain" />
  ) : (
    <audio {...shared} className="w-full" />
  );
}

"use client";

/** The interviewer asking the question, in the one voice the server speaks with
 * (client, 2026-12-24: only Ishita). When it cannot be fetched the question is
 * still there to read; the browser's own voice never stands in for it. */
import { LoaderCircle, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { PillButton, StudentAudioPlayer } from "@/features/student/components";
import { useGetInterviewQuestionAudioQuery } from "@/store/student/learning.api";

interface QuestionAudioProps {
  sessionId: string;
  index: number;
  audioOffered: boolean;
  autoPlay: boolean;
  /** On the black glass of a video interview: one small button. */
  glass?: boolean;
}

export function ListenButton({ playing = false, label = "Hear it again", onPress }: { playing?: boolean; label?: string; onPress: () => void }) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      {playing ? <Square size={12} fill="currentColor" aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
      {playing ? "Stop" : label}
    </button>
  );
}

export function GlassVoice({ src, autoPlay, onFailed }: { src: string; autoPlay: boolean; onFailed: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const element = audio.current;
    // A browser may refuse to start by itself; the button is then the way in.
    if (autoPlay) void element?.play().catch(() => undefined);
    return () => element?.pause();
  }, [autoPlay]);
  return (
    <>
      <audio ref={audio} src={src} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)} onError={onFailed} />
      <ListenButton playing={playing} onPress={() => {
        const element = audio.current;
        if (!element) return;
        if (playing) return element.pause();
        element.currentTime = 0;
        void element.play().catch(onFailed);
      }} />
    </>
  );
}

export function QuestionAudio({ sessionId, index, audioOffered, autoPlay, glass = false }: QuestionAudioProps) {
  const audio = useGetInterviewQuestionAudioQuery({ id: sessionId, index }, { skip: !audioOffered });
  const [playbackFailed, setPlaybackFailed] = useState(false);
  if (!audioOffered) return null;
  const src = playbackFailed ? undefined : audio.data?.url;
  const askAgain = async () => {
    // The old link is let go only once a new one is here.
    await audio.refetch();
    setPlaybackFailed(false);
  };
  if (!src && audio.isFetching) {
    return glass
      ? <LoaderCircle className="h-5 w-5 shrink-0 animate-spin text-white" aria-label="Loading the interviewer's voice" />
      : <p className="mt-3 flex items-center gap-2 text-[12px] text-[#5F6B80]"><LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Loading audio…</p>;
  }
  if (glass) {
    return src
      ? <GlassVoice src={src} autoPlay={autoPlay} onFailed={() => setPlaybackFailed(true)} />
      : <ListenButton label="Hear the question" onPress={() => void askAgain()} />;
  }
  if (src) return <StudentAudioPlayer src={src} autoPlay={autoPlay} label="the question" heading="Interviewer audio" className="mt-4" onPlaybackError={() => setPlaybackFailed(true)} />;
  return (
    <div className="mt-4 space-y-2">
      <PillButton variant="secondary" icon={<Volume2 size={16} />} onClick={() => void askAgain()}>Hear the question</PillButton>
      <p role="status" className="text-xs text-[#5F6B80]">The interviewer’s voice didn’t load. You can still read the question and answer it.</p>
    </div>
  );
}

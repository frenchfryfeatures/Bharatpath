"use client";

/** The interviewer reading a question aloud. When the sound cannot be had, the
 * question is still there to read. */
import { LoaderCircle } from "lucide-react";
import { useState } from "react";

import { GlassVoice, ListenButton } from "@/features/student/interview/question-audio";
import { useGetAiInterviewQuestionAudioQuery } from "@/store/student/ai-interviews.api";

export function QuestionVoice({ id, index }: { id: string; index: number }) {
  const audio = useGetAiInterviewQuestionAudioQuery({ id, index });
  const [failed, setFailed] = useState(false);
  if (!failed && audio.data?.url) {
    return <GlassVoice src={audio.data.url} autoPlay onFailed={() => setFailed(true)} />;
  }
  if (audio.isFetching) {
    return <LoaderCircle className="h-5 w-5 shrink-0 animate-spin text-white" aria-label="Loading the interviewer's voice" />;
  }
  return <ListenButton label="Hear the question" onPress={() => { void audio.refetch().then(() => setFailed(false)); }} />;
}

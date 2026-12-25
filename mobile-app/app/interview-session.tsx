/**
 * BharatPath - Active Mock Interview Session Route
 * Manages question preparation, live recording, keep/retake, and offline queue.
 */
import { useEffect, useState } from 'react';
import { clearInterviewEntry, hasInterviewEntry } from '@/utils/interviewPrivacy';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { InterviewSessionScreen } from '@/screens/interview/InterviewSessionScreen';

export default function InterviewSessionRoute() {
  const { sessionId } = useLocalSearchParams<{ sessionId?: string }>();

  const [allowed] = useState(() => sessionId && hasInterviewEntry(sessionId) ? sessionId : null);
  useEffect(() => { if (allowed) clearInterviewEntry(allowed); }, [allowed]);
  if (!sessionId || allowed !== sessionId) return <Redirect href="/mock-interview" />;
  return <InterviewSessionScreen sessionId={sessionId} />;
}

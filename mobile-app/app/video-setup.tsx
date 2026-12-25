/**
 * BharatPath - Video interview set-up route
 * The room, then consent, payment and framing, before a mock interview with the camera on.
 */
import { useEffect, useState } from 'react';
import { clearInterviewEntry, hasInterviewEntry } from '@/utils/interviewPrivacy';
import { Redirect, useRouter } from 'expo-router';
import { VideoSetupScreen } from '@/screens/interview/VideoSetupScreen';

export default function VideoSetupRoute() {
  const router = useRouter();
  const [allowed] = useState(() => hasInterviewEntry('video'));
  useEffect(() => { clearInterviewEntry('video'); }, []);
  if (!allowed) return <Redirect href="/mock-interview" />;

  return (
    <VideoSetupScreen
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/mock-interview');
      }}
    />
  );
}

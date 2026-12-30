import { useCallback } from 'react';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useAuthContext } from '@/context/AuthContext';
import { bandLabel } from '@/services/api/scoring';
import { CandidateCard } from '@/screens/score/CandidateCard';

export default function ShareResultRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ score?: string; bandName?: string }>();
  const { candidateScore, refreshScore } = useAuthContext();

  useFocusEffect(
    useCallback(() => {
      refreshScore();
    }, [refreshScore])
  );

  // Determine final score & band (combines live score and query params for instant render)
  const scoreNum =
    candidateScore?.status === 'READY' && candidateScore?.value != null
      ? candidateScore.value
      : params.score && !isNaN(Number(params.score))
      ? Number(params.score)
      : undefined;

  const band =
    bandLabel(candidateScore?.band) ||
    params.bandName ||
    (candidateScore?.status === 'READY' ? 'Emerging' : undefined);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/home');
    }
  };

  return <CandidateCard scoreNum={scoreNum} band={band} onBack={handleBack} />;
}

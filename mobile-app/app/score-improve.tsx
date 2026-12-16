/**
 * BharatPath - "Update your resume" (2026-12-15), the website's page of the
 * same name: no point-targeted suggestions, only keep the resume true.
 * Words in `screens/score/score-view.ts`.
 */
import { useRouter } from 'expo-router';
import { ScoreInfoScreen } from '@/screens/score/ScoreInfoScreen';
import { SCORE_IMPROVE } from '@/screens/score/score-view';

export default function ScoreImproveRoute() {
  const router = useRouter();
  return (
    <ScoreInfoScreen
      title={SCORE_IMPROVE.title}
      heading={SCORE_IMPROVE.heading}
      note={SCORE_IMPROVE.note}
      buttonLabel={SCORE_IMPROVE.button}
      primary
      onButtonPress={() => router.push('/you' as any)}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/score' as any))}
    />
  );
}

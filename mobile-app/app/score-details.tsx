/**
 * BharatPath - "Bharatpath Score details" (2026-12-15), the website's page of
 * the same name: what the score is not. Words in `screens/score/score-view.ts`.
 */
import { useRouter } from 'expo-router';
import { ScoreInfoScreen } from '@/screens/score/ScoreInfoScreen';
import { SCORE_DETAILS } from '@/screens/score/score-view';

export default function ScoreDetailsRoute() {
  const router = useRouter();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/score' as any));
  return (
    <ScoreInfoScreen
      title={SCORE_DETAILS.title}
      heading={SCORE_DETAILS.heading}
      note={SCORE_DETAILS.note}
      buttonLabel={SCORE_DETAILS.button}
      onButtonPress={back}
      onBack={back}
    />
  );
}

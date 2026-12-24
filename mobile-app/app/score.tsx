/**
 * BharatPath - Your Bharatpath Score route (2026-12-15)
 *
 * Opened from the profile's score card and the home screen's. The shareable
 * Bharatpath Card is one tap on from here (`/share-result`).
 */
import { useRouter } from 'expo-router';
import { ScoreScreen } from '@/screens/score/ScoreScreen';
import { bandLabel } from '@/services/api/scoring';

export default function ScoreRoute() {
  const router = useRouter();
  return (
    <ScoreScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/home' as any))}
      onShare={(score) =>
        router.push({
          pathname: '/share-result',
          params: {
            score: score.status === 'READY' && score.value != null ? String(score.value) : '',
            bandName: bandLabel(score.band) || '',
          },
        } as any)
      }
      onContinue={() => router.replace('/home' as any)}
      onOpen={(route) => router.push(route as any)}
      onOpenDetails={() => router.push('/score-details' as any)}
      onOpenImprove={() => router.push('/score-improve' as any)}
    />
  );
}

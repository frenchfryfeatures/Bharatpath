import { useRouter } from 'expo-router';
import { ScoreScreen } from '@/screens/score/ScoreScreen';

export default function ScoreRoute() {
  const router = useRouter();
  return (
    <ScoreScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/home' as any))}
      onOpen={(route) => router.push(route as any)}
    />
  );
}

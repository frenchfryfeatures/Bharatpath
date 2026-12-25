/** BharatPath - every AI Interview an employer has invited this student to. */
import { useRouter } from 'expo-router';
import { AiInterviewsScreen } from '@/screens/ai-interview/AiInterviewsScreen';

export default function AiInterviewsRoute() {
  const router = useRouter();
  return <AiInterviewsScreen onBack={() => (router.canGoBack() ? router.back() : router.replace('/board'))} />;
}

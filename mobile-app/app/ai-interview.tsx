/** BharatPath - one AI Interview for an employer: the invitation, then the
 * interview itself. A notification opens it with the interview's id. */
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { AiInterviewScreen } from '@/screens/ai-interview/AiInterviewScreen';

export default function AiInterviewRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!id) return <Redirect href="/ai-interviews" />;
  return (
    <AiInterviewScreen key={id} id={id} onBack={() => (router.canGoBack() ? router.back() : router.replace('/ai-interviews'))} />
  );
}

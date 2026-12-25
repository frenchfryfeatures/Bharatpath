import { useLocalSearchParams } from 'expo-router';
import { ReferralScreen } from '@/screens/profile/ReferralScreen';

export default function RewardsRoute() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  return <ReferralScreen rewards fromReferrals={from === 'referrals'} />;
}

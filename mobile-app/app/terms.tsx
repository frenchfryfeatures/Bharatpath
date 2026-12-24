import React from 'react';
import { useRouter } from 'expo-router';
import { TermsScreen } from '@/screens/profile/TermsScreen';

export default function TermsRoute() {
  const router = useRouter();
  return <TermsScreen onBack={() => router.canGoBack() ? router.back() : router.replace('/' as any)} />;
}

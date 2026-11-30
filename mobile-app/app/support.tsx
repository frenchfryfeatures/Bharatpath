/**
 * BharatPath - Support route (2026-11-26)
 *
 * `?new=PROFILE_REVIEW` opens a new message on that topic (the "Contact
 * support" button when applying is held for a review); `?thread=<id>` opens
 * one conversation (a support reply's notification).
 */
import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SupportScreen } from '@/screens/support/SupportScreen';
import { isSupportTopic } from '@/services/api/support';

export default function SupportRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ new?: string; thread?: string }>();
  return (
    <SupportScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/you' as never))}
      initialTopic={isSupportTopic(params.new) ? params.new : undefined}
      initialThreadId={typeof params.thread === 'string' && params.thread ? params.thread : undefined}
    />
  );
}

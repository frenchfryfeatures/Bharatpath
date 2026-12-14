/**
 * BharatPath - Saved Jobs Route (2026-12-01)
 * The candidate's bookmarked jobs, from the profile menu.
 */
import React from 'react';
import { useRouter } from 'expo-router';
import { SavedJobsScreen } from '@/screens/profile/SavedJobsScreen';

export default function SavedJobsRoute() {
  const router = useRouter();

  return (
    <SavedJobsScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/you' as any))}
      onOpenJob={(id) => router.push({ pathname: '/job-detail', params: { id } } as any)}
      onBrowseJobs={() => router.push('/jobs' as any)}
    />
  );
}

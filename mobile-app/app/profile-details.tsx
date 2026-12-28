import { ScreenSkeleton } from '@/components/feedback/ScreenSkeleton';
import React, { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { listResumeVersions } from '@/services/api/resume';
import { getCareerProfile, type CareerProfile } from '@/services/api/career';
import { profileResumeVersion } from '@/services/profile/onboarding';
import { CareerDetailsScreen } from '@/screens/profile/CareerDetailsScreen';
import { AppAlert } from '@/components/feedback/AppAlert';

export default function ProfileDetailsRoute() {
  const router = useRouter();
  const { field } = useLocalSearchParams<{ field?: string }>();
  const [versionId, setVersionId] = useState<string>();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      getCareerProfile(),
      listResumeVersions(),
    ])
      .then(([profile, versions]) => {
        const latest = versions.find((version) => !version.superseded);
        setVersionId(profileResumeVersion(profile, latest));
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const handleDone = async (saved: CareerProfile) => {
    if (saved.external_resume_unchanged) {
      AppAlert.alert('Profile updated', 'Your uploaded file stays as it was. Keep it or open your resume to upload a replacement or build a new PDF.', [
        { text: 'Keep file', style: 'cancel' },
        { text: 'Open resume', onPress: () => router.push('/resume-details') },
      ]);
      return;
    }
    AppAlert.alert(
      'Profile Saved',
      'Your profile details have been saved successfully.',
      [{ text: 'OK' }]
    );
  };

  if (loading) {
    return <ScreenSkeleton blocks={4} />;
  }

  return (
    <CareerDetailsScreen
      versionId={versionId}
      field={field}
      onBack={() =>
        router.canGoBack() ? router.back() : router.replace('/you')
      }
      onDone={handleDone}
    />
  );
}

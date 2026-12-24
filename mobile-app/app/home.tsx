/**
 * BharatPath - Home Screen Route
 * Main application landing dashboard.
 */
import { saveStoredCandidateScore } from '@/services/storage/authStorage';
import { navigateToTab } from '@/utils/tabNavigation';
import { useCallback, useState } from 'react';
import { useRouter, useFocusEffect } from 'expo-router';
import { HomeScreen } from '@/screens/home/HomeScreen';
import { TabName } from '@/components/navigation/BottomTabBar';
import { useAuthContext } from '@/context/AuthContext';
import { useScoreChange } from '@/hooks/useScoreChange';
import {
  getMyScore,
  CandidateScoreResponse,
  bandIndex,
  bandLabel,
  UI_SCORE_MAX,
} from '@/services/api/scoring';
import { getCareerProfile } from '@/services/api/career';
import { listResumeVersions } from '@/services/api/resume';
import { finishedSignUp, isTemporaryFailure } from '@/services/profile/signUpProgress';
import { missingScore, scoreRoute } from '@/screens/score/score-view';

export default function HomeRoute() {
  const router = useRouter();
  const {
    session,
    candidateFullName,
    candidateScore,
    candidatePhotoUrl,
    refreshPhoto,
    setCandidateScore,
  } = useAuthContext();
  const scoreGain = useScoreChange(session?.userId, candidateScore);

  // Why the score could not be read, or null when it was.
  const [scoreError, setScoreError] = useState<unknown>(null);

  // Read the score afresh. With none, ask whether this person has signed up at
  // all: that, and not the missing score, is what sends anyone back (2026-12-22).
  const load = useCallback(async (isCurrent: () => boolean = () => true) => {
    let score: CandidateScoreResponse | null = null;
    try {
      score = await getMyScore();
      if (!isCurrent()) return;
      setCandidateScore(score);
      saveStoredCandidateScore(score);
      setScoreError(null);
    } catch (error) {
      if (!isCurrent()) return;
      setScoreError(error);
    }
    refreshPhoto().catch(() => undefined);
    if (score?.status === 'READY' && score.value != null) return;
    try {
      const [profile, versions] = await Promise.all([getCareerProfile(), listResumeVersions()]);
      if (isCurrent() && !finishedSignUp(profile, versions)) router.replace('/?step=review');
    } catch (error) {
      // A fault says nothing about the person, so nobody is moved: the page's
      // own sections say what failed. Anything else, a login that has ended
      // for one, is sorted out where the app starts.
      if (isCurrent() && !isTemporaryFailure(error)) router.replace('/?step=review');
    }
  }, [router, refreshPhoto, setCandidateScore]);

  useFocusEffect(
    useCallback(() => {
      let isMounted = true;
      void load(() => isMounted);
      return () => {
        isMounted = false;
      };
    }, [load])
  );

  // A score kept on the phone still shows while offline, but not once the
  // membership that opens it has ended.
  const membershipEnded = (scoreError as { status?: number } | null)?.status === 402;
  const value =
    !membershipEnded && candidateScore?.status === 'READY' ? candidateScore.value ?? undefined : undefined;
  const missing =
    value == null && (candidateScore || scoreError)
      ? missingScore(scoreError ? null : candidateScore?.status, scoreError)
      : null;

  const handleTabPress = (tab: TabName, href: string) => {
    navigateToTab(router, 'home', tab, href);
  };

  return (
    <HomeScreen
      onRefresh={() => load()}
      candidateName={candidateFullName || undefined}
      photoUrl={candidatePhotoUrl}
      score={value}
      missingScore={missing}
      maxScore={UI_SCORE_MAX}
      scoreGain={value == null ? null : scoreGain}
      bandName={value == null ? undefined : bandLabel(candidateScore?.band) || undefined}
      bandNumber={value == null ? 0 : bandIndex(candidateScore?.band)}
      bandTotal={4}
      activeTab="home"
      onTabPress={handleTabPress}
      onExploreJobs={() => router.push('/jobs')}
      onAllJobsPress={() => router.push('/jobs')}
      onJobPress={(jobId, exposure) =>
        router.push({ pathname: '/job-detail', params: { id: jobId, exposure } } as any)
      }
      onScorePress={() => router.push(scoreRoute(missing) as any)}
      onMockInterviewPress={() => router.push('/mock-interview' as any)}
      onNotificationsPress={() => router.push('/notifications' as any)}
      onProfilePress={() => router.push('/you' as any)}
      onStreakPress={() => router.push('/streak' as any)}
      onCoursesPress={() => router.push('/courses' as any)}
    />
  );
}

/**
 * BharatPath - You / Profile Route
 *
 * Wires the profile screen to real backend data:
 *   - `GET /candidate/profile`        → full_name, city, state_code
 *   - `GET /candidate/score/me`      → score value + band (PENDING is normal)
 *   - `GET /candidate/applications?status=ACTIVE` → "Active applications" (the
 *     web portal's rule: still in the pipeline, one page, "100+" past it)
 *
 * The profile response carries no phone number (only name + location), so the
 * subtitle is "City, ST" - never a masked phone. The score card shows a dash
 * while PENDING and a real number when READY; it never invents a value.
 */
import { isScreenCacheFresh, readScreenCache, writeScreenCache } from '@/services/cache/screenCache';
import { navigateToTab } from '@/utils/tabNavigation';
import { useScreenRefresh } from '@/hooks/useScreenRefresh';
import { AppAlert } from "@/components/feedback/AppAlert";
import { useEffect, useState, useCallback } from 'react';
import { Redirect, useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { Alert } from 'react-native';
import { ProfileScreen } from '@/screens/profile/ProfileScreen';
import { ChangePasswordModal } from '@/screens/profile/ChangePasswordModal';
import { ProfilePhotoModal } from '@/components/profile/ProfilePhotoModal';
import { TabName } from '@/components/navigation/BottomTabBar';
import { useAuthContext } from '@/context/AuthContext';
import { useLogout } from '@/hooks/useLogout';
import {
  getCandidateProfile,
  CandidateProfileResponse,
} from '@/services/api/auth';
import {
  getMyScore,
  CandidateScoreResponse,
  bandLabel,
} from '@/services/api/scoring';
import { planStatus } from '@/services/profile/planStatus';
import { missingScore, scoreRoute } from '@/screens/score/score-view';
import { resolveCandidateFullName } from '@/services/profile/name';
import { initialsFromName, nameFromEmail } from '@/services/profile/display';
import {
  countActiveApplications,
  formatActiveApplicationCount,
  type ActiveApplicationCount,
} from '@/services/api/applications';
import {
  getCandidateSubscription,
  SubscriptionResponse,
} from '@/services/api/subscription';

const YOU_CACHE_KEY = 'you:summary';
interface YouSummary {
  locationLabel: string;
  activeApplications: ActiveApplicationCount | null;
  subscription: SubscriptionResponse | null;
}

export default function YouRoute() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  // Preserve links to the former referral tab.
  if (view === 'refer-earn') return <Redirect href="/refer-earn" />;
  return <ProfileRoute />;
}

function ProfileRoute() {
  const router = useRouter();
  const logout = useLogout();
  const {
    session,
    candidateFullName,
    setCandidateFullName,
    candidateScore,
    refreshScore,
    candidatePhotoUrl,
    setCandidatePhotoUrl,
    refreshPhoto,
  } = useAuthContext();
  const [activeTab, setActiveTab] = useState<TabName>('you');
  const [changePasswordVisible, setChangePasswordVisible] = useState(false);
  const [photoModalVisible, setPhotoModalVisible] = useState(false);

  // Automatically refresh photo and score when navigating to You tab
  useFocusEffect(
    useCallback(() => {
      refreshPhoto().catch(() => undefined);
      refreshScore().catch(() => undefined);
    }, [refreshPhoto, refreshScore])
  );

  // Seed the name with the email's local part so the header is never blank
  // while the real profile name is still being fetched or filled in.
  const emailName = nameFromEmail(session?.email);
  const [profileName, setProfileName] = useState<string | null>(
    candidateFullName || emailName || null,
  );
  // Last visit's header and counts, drawn at once and refreshed behind
  // (2026-11-23). A visit within a minute of the last skips the recount.
  const cachedYou = readScreenCache<YouSummary>(YOU_CACHE_KEY);
  const youFresh = isScreenCacheFresh(YOU_CACHE_KEY, 60_000);
  const [locationLabel, setLocationLabel] = useState<string>(cachedYou?.locationLabel ?? '');
  const score = candidateScore;
  // The last read of the score failed, so there is nothing to wait for.
  const [scoreUnread, setScoreUnread] = useState(false);
  const [activeApplications, setActiveApplications] = useState<ActiveApplicationCount | null>(
    cachedYou?.activeApplications ?? null,
  );
  const [subscription, setSubscription] = useState<SubscriptionResponse | null>(cachedYou?.subscription ?? null);
  useEffect(() => {
    if (activeApplications == null && !subscription && !locationLabel) return;
    writeScreenCache(YOU_CACHE_KEY, { locationLabel, activeApplications, subscription });
  }, [locationLabel, activeApplications, subscription]);

  // Profile name + location. The name is resolved (and saved for an account
  // that has none) via `resolveCandidateFullName`; the location comes straight
  // from `GET /candidate/profile`. When neither is available, the email's
  // local part is used so the header is never blank.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const profile = await getCandidateProfile();
        if (cancelled) return;
        if (profile.full_name?.trim()) {
          setProfileName(profile.full_name.trim());
        } else {
          setProfileName(emailName || null);
        }
        setLocationLabel(formatLocation(profile));
      } catch {
        // A 402 (lapsed subscription) or network error leaves the seed name.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resolve + persist the name for an account whose profile row is empty.
  // Falls back to the email's local part if no name can be resolved at all.
  useEffect(() => {
    let cancelled = false;
    resolveCandidateFullName(candidateFullName || null)
      .then((name) => {
        if (cancelled) return;
        const resolved = name || emailName || null;
        if (resolved) {
          setProfileName(resolved);
          if (name) setCandidateFullName(name);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subscription. Fetches current membership status.
  const refreshSubscription = useCallback(() => {
    getCandidateSubscription()
      .then((sub) => setSubscription(sub))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshSubscription();
  }, [refreshSubscription]);

  // Counts and header details, re-read on every return and on pull
  // (2026-11-23): they used to load once, so a new application did not show
  // until the app restarted.
  const loadExtras = useCallback(async () => {
    const [profile, active] = await Promise.all([
      getCandidateProfile().catch(() => null),
      countActiveApplications().catch(() => null),
    ]);
    if (profile) {
      if (profile.full_name?.trim()) setProfileName(profile.full_name.trim());
      setLocationLabel(formatLocation(profile));
    }
    if (active != null) setActiveApplications(active);
  }, []);
  const { refreshing: pulling, onRefresh: pullToRefresh } = useScreenRefresh(() =>
    Promise.all([
      refreshScore().catch(() => undefined),
      refreshPhoto().catch(() => undefined),
      Promise.resolve(refreshSubscription()),
      loadExtras(),
    ]),
  );

  // Re-fetches on focus so edits, recalculated score and subscriptions immediately reflect.
  useFocusEffect(
    useCallback(() => {
      refreshScore().then((read) => setScoreUnread(read === null));
      refreshSubscription();
    }, [refreshScore, refreshSubscription])
  );

  // Active applications: one page of ACTIVE, as the web portal counts them.
  // 0 on any error (incl. 402), as the web's card reads.
  useEffect(() => {
    if (youFresh && cachedYou?.activeApplications != null) return;
    let cancelled = false;
    countActiveApplications()
      .then((n) => {
        if (!cancelled) setActiveApplications(n);
      })
      .catch(() => {
        if (!cancelled) setActiveApplications({ count: 0, hasMore: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTabPress = (tab: TabName, href: string) => {
    navigateToTab(router, 'you', tab, href);
  };

  // An old score is not shown once the membership that opens it has ended.
  const membershipEnded = subscription != null && !subscription.has_access;
  const scoreValue =
    !membershipEnded && score?.status === 'READY' && score.value != null ? score.value : undefined;
  const noScore =
    scoreValue != null ? null
      : membershipEnded ? missingScore(null, { status: 402 })
        : score ? missingScore(score.status)
          : scoreUnread ? missingScore(null) : null;
  const bandName = scoreValue != null ? bandLabel(score?.band) || undefined : undefined;

  return (
    <>
      <ProfileScreen
        refreshing={pulling}
        onRefresh={pullToRefresh}
        onJobPreferencesPress={() => router.push('/job-preferences' as any)}
      name={profileName || undefined}
      initials={initialsFromName(profileName) || undefined}
      photoUrl={candidatePhotoUrl}
      onEditPhotoPress={() => setPhotoModalVisible(true)}
      locationLabel={locationLabel || undefined}
      bandName={bandName}
      score={scoreValue}
      missingScore={noScore}
      activeApplications={activeApplications ? formatActiveApplicationCount(activeApplications) : undefined}
      subscriptionState={subscription ? planStatus(subscription).label : undefined}
      hasSubscriptionAccess={!!subscription?.has_access}
      activeTab="you"
      onTabPress={handleTabPress}
      onScorePress={() => router.push(scoreRoute(noScore) as any)}
      onActiveApplicationsPress={() => router.push({ pathname: '/board', params: { view: 'applications' } } as any)}
      onAddonsPress={() => router.push('/addons' as any)}
      onResumeDetailsPress={() => router.push('/profile-details' as any)}
      onResumeReviewPress={() => router.push('/resume-details' as any)}
      onSavedJobsPress={() => router.push('/saved-jobs' as any)}
      onSubscriptionPress={() => router.push('/subscription' as any)}
      onInterviewReportPress={() => router.push('/interview-sessions' as any)}
      onCollegePress={() => router.push('/college' as any)}
      onLanguagePress={() => {
        AppAlert.alert(
          'Language Settings',
          'Currently active: English. Hindi and regional languages available soon.',
          [{ text: 'OK' }],
        );
      }}
      onChangePasswordPress={() => setChangePasswordVisible(true)}
      onWhoHasSeenMePress={() => router.push('/who-has-seen-me' as any)}
      onSupportPress={() => router.push('/support' as any)}
      onPrivacyPolicyPress={() => router.push('/privacy-policy' as any)}
      onLogoutPress={() => {
        AppAlert.alert(
          'Logout',
          'Are you sure you want to log out of your BharatPath account?',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Log out',
              style: 'destructive',
              onPress: () => { void logout(); },
            },
          ],
        );
      }}
    />
    <ProfilePhotoModal
      visible={photoModalVisible}
      onClose={() => setPhotoModalVisible(false)}
      currentPhotoUrl={candidatePhotoUrl}
      candidateName={profileName || 'Candidate'}
      initials={initialsFromName(profileName) || 'C'}
      onPhotoUpdated={(newUrl) => {
        setCandidatePhotoUrl(newUrl);
      }}
    />
    <ChangePasswordModal
      visible={changePasswordVisible}
      onClose={() => setChangePasswordVisible(false)}
    />
    </>
  );
}

/**
 * Build the location subtitle from the profile response.
 *
 * The profile carries no phone number - only `city` and `state_code` - so the
 * subtitle is "City, ST" (or just one half if the other is missing). Returns
 * an empty string when neither is set, and the caller hides the line.
 */
function formatLocation(profile: CandidateProfileResponse): string {
  const city = profile.city?.trim();
  const state = profile.state_code?.trim();
  if (city && state) return `${city}, ${state}`;
  if (city) return city;
  if (state) return state;
  return '';
}

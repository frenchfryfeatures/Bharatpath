import { forgetCheckIn } from '@/hooks/useStreak';
import { forgetSavedJobs } from '@/services/api/savedJobs';
import { forgetUnreadCount } from '@/services/api/notifications';
import { clearScreenCache } from '@/services/cache/screenCache';
import AsyncStorage from "@react-native-async-storage/async-storage";
import { forgetSaathiBatch } from "@/services/storage/saathiBatch";
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { syncSavedLocale } from '@/services/storage/locale';
import {
  AuthSession,
  CandidateProfileResponse,
  getCandidateProfile,
  getCurrentSession,
  signOut as apiSignOut,
  onSessionChange,
} from '@/services/api/auth';
import { getProfilePhoto } from '@/services/api/profilePhoto';
import { bandIndex, CandidateScoreResponse, getMyScore, SCORE_BANDS } from '@/services/api/scoring';
import { UserProfile } from '@/types/user';
import {
  saveStoredSession,
  saveStoredCandidateName,
  getStoredCandidateName,
  saveStoredCandidateScore,
  getStoredCandidateScore,
  clearAllAuthData,
} from '@/services/storage/authStorage';
import { unregisterCurrentPushDevice } from '@/services/notifications/device';
import { logger } from '@/utils/logger';

interface AuthContextType {
  session: AuthSession | null;
  profile: UserProfile | null;
  /** `candidate_profiles.full_name`, asked at sign-up. Never a CV guess. */
  candidateFullName: string | null;
  /** Current verified candidate score from GET /candidate/score/me */
  candidateScore: CandidateScoreResponse | null;
  /** Candidate profile photo URL from GET /profile/photo */
  candidatePhotoUrl: string | null;
  isLoading: boolean;
  setSession: React.Dispatch<React.SetStateAction<AuthSession | null>>;
  setProfile: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  setCandidateFullName: React.Dispatch<React.SetStateAction<string | null>>;
  setCandidateScore: React.Dispatch<React.SetStateAction<CandidateScoreResponse | null>>;
  setCandidatePhotoUrl: React.Dispatch<React.SetStateAction<string | null>>;
  rememberCandidate: (session: AuthSession, profile?: CandidateProfileResponse | null, fullName?: string | null) => void;
  updateCandidateScore: (score: number, band?: string | number | null, computedAt?: string | null) => void;
  refreshScore: () => Promise<CandidateScoreResponse | null>;
  refreshPhoto: () => Promise<string | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [candidateFullName, setCandidateFullName] = useState<string | null>(null);
  const [candidateScore, setCandidateScore] = useState<CandidateScoreResponse | null>(null);
  const [candidatePhotoUrl, setCandidatePhotoUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const scoreRefreshSequence = useRef(0);

  const refreshPhoto = useCallback(async (): Promise<string | null> => {
    try {
      const res = await getProfilePhoto();
      const url = res?.url || null;
      setCandidatePhotoUrl(url);
      setProfile((curr) => (curr ? { ...curr, photoUrl: url } : curr));
      return url;
    } catch {
      return null;
    }
  }, []);

  const refreshScore = useCallback(async (): Promise<CandidateScoreResponse | null> => {
    const requestSequence = ++scoreRefreshSequence.current;
    try {
      const res = await getMyScore();
      if (!res) return null;

      // Several focused routes can refresh concurrently. Only the most recent
      // request may update state; a slower earlier response must not restore a
      // stale score after a newer response has already been applied.
      if (requestSequence !== scoreRefreshSequence.current) return res;

      setCandidateScore(res);
      // Persist PENDING as well as READY. Otherwise the old READY row remains
      // on the device and can reappear after an app restart while the newly
      // confirmed resume is still being scored.
      saveStoredCandidateScore(res);

      if (res.status === 'READY' && res.value != null) {
        const numericBand = res.band ? bandIndex(res.band) : 1;
        setProfile((current) => {
          if (!current) return current;
          if (current.readinessScore === res.value && current.readinessBand === numericBand) {
            return current;
          }
          return {
            ...current,
            readinessScore: res.value!,
            readinessBand: numericBand,
          };
        });
      }
      return res;
    } catch {
      return null;
    }
  }, []);

  // BP-22: a language picked before sign-up reaches the account once there
  // is a session; it stays pending on the device until that succeeds.
  const sessionUserId = session?.userId;
  useEffect(() => {
    if (!sessionUserId) return;
    syncSavedLocale().catch(() => undefined);
  }, [sessionUserId]);

  useEffect(() => {
    let isMounted = true;
    async function initAuth() {
      logger.step('AuthContext', 'initAuth starting (hydrating stored session, name, score)');
      try {
        const [sess, storedName, storedScore] = await Promise.all([
          getCurrentSession(),
          getStoredCandidateName(),
          getStoredCandidateScore(),
        ]);
        if (!isMounted) return;

        logger.info('AuthContext', 'initAuth hydrated storage', {
          hasSession: Boolean(sess),
          email: sess?.email,
          userId: sess?.userId,
          storedName,
          storedScoreStatus: storedScore?.status,
          storedScoreValue: storedScore?.value,
        });

        if (storedName) {
          setCandidateFullName(storedName);
        }
        if (storedScore) {
          setCandidateScore(storedScore);
        }
        if (sess) {
          setSession(sess);
          setProfile((current) => ({
            id: sess.userId,
            fullName: storedName || 'Candidate',
            email: sess.email,
            city: current?.city,
            state: current?.state,
            preferredLanguage: current?.preferredLanguage || 'en',
            education: current?.education || [],
            skills: current?.skills || [],
            experience: current?.experience || [],
            readinessScore: storedScore?.value ?? current?.readinessScore ?? 0,
            readinessBand: storedScore?.band ? bandIndex(storedScore.band) : current?.readinessBand ?? 1,
          }));

          // Background sync candidate profile name if not yet cached
          getCandidateProfile()
            .then((cand) => {
              if (!isMounted || !cand) return;
              if (cand.full_name?.trim()) {
                const freshName = cand.full_name.trim();
                setCandidateFullName(freshName);
                saveStoredCandidateName(freshName);
                setProfile((curr) => (curr ? { ...curr, fullName: freshName } : curr));
              }
            })
            .catch(() => undefined);

          if (storedScore?.status === 'READY') {
            refreshScore();
          }
          refreshPhoto();
        }
      } catch (err) {
        logger.error('AuthContext', 'initAuth failed', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    initAuth();
    return () => {
      isMounted = false;
    };
  }, [refreshScore, refreshPhoto]);

  useEffect(() => {
    const unsubscribe = onSessionChange((newSession) => {
      if (!newSession) {
        setSession(null);
        setProfile(null);
        setCandidateFullName(null);
        setCandidateScore(null);
        setCandidatePhotoUrl(null);
      } else {
        setSession(newSession);
      }
    });
    return unsubscribe;
  }, []);

  const rememberCandidate = useCallback((
    nextSession: AuthSession,
    candidateProfile?: CandidateProfileResponse | null,
    fullName?: string | null
  ) => {
    const resolved =
      (fullName && fullName.trim()) ||
      (candidateProfile?.full_name && candidateProfile.full_name.trim()) ||
      null;
    const mergedSession: AuthSession = {
      ...session,
      ...nextSession,
      refreshToken: nextSession.refreshToken || session?.refreshToken,
      idToken: nextSession.idToken || session?.idToken,
      expiresAt: nextSession.expiresAt || session?.expiresAt,
    };
    setSession(mergedSession);
    saveStoredSession(mergedSession);
    if (candidateProfile?.photo_url) {
      setCandidatePhotoUrl(candidateProfile.photo_url);
    }
    if (resolved) {
      setCandidateFullName(resolved);
      saveStoredCandidateName(resolved);
      setProfile((current) => ({
        id: mergedSession.userId,
        fullName: resolved,
        email: mergedSession.email,
        city: candidateProfile?.city || current?.city,
        state: candidateProfile?.state_code || current?.state,
        preferredLanguage: current?.preferredLanguage || 'en',
        education: current?.education || [],
        skills: current?.skills || [],
        experience: current?.experience || [],
        readinessScore: current?.readinessScore ?? 0,
        readinessBand: current?.readinessBand ?? 1,
      }));
    }
  }, [session]);

  const updateCandidateScore = useCallback((score: number, band?: string | number | null, computedAt?: string | null) => {
    let numericBand = 1;
    let bandStr = 'ENTRY';
    if (typeof band === 'number') {
      numericBand = band;
      bandStr = SCORE_BANDS[band - 1]?.code || 'ENTRY';
    } else if (band) {
      numericBand = bandIndex(band);
      bandStr = String(band);
    }
    const finalComputedAt = computedAt || new Date().toISOString();
    const scoreObj: CandidateScoreResponse = {
      status: 'READY',
      value: score,
      band: bandStr,
      computed_at: finalComputedAt,
    };
    saveStoredCandidateScore(scoreObj);
    setCandidateScore((prev) => {
      if (
        prev &&
        prev.status === 'READY' &&
        prev.value === score &&
        prev.band === bandStr &&
        prev.computed_at === finalComputedAt
      ) {
        return prev;
      }
      return scoreObj;
    });
    setProfile((current) => {
      if (!current) {
        return {
          id: session?.userId || '',
          fullName: candidateFullName || 'Candidate',
          email: session?.email || '',
          preferredLanguage: 'en',
          education: [],
          skills: [],
          experience: [],
          readinessScore: score,
          readinessBand: numericBand,
        };
      }
      if (current.readinessScore === score && current.readinessBand === numericBand) {
        return current;
      }
      return {
        ...current,
        readinessScore: score,
        readinessBand: numericBand,
      };
    });
  }, [candidateFullName, session]);

  const handleSignOut = useCallback(async () => {
    // Stop pushes to this phone for this account, but never let a slow or
    // offline request hold the user inside the app (2026-11-23: it could
    // hang logout indefinitely with no network).
    await Promise.race([
      unregisterCurrentPushDevice().catch((error) =>
        console.warn('[Notifications] could not unregister on sign out', error)),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
    try {
      await apiSignOut();
    } finally {
      // Local state is cleared whatever the network did: a sign-out that
      // fails half-way must not leave this account's data for the next one.
      await AsyncStorage.getAllKeys().then(keys=>AsyncStorage.multiRemove(keys.filter(key=>key.startsWith('profile-insights:')))).catch(()=>{});
      // An interrupted Saathi batch belongs to this account alone (BP-02).
      await forgetSaathiBatch();
      setSession(null);
      setProfile(null);
      setCandidateFullName(null);
      setCandidateScore(null);
      setCandidatePhotoUrl(null);
      clearScreenCache();
      forgetUnreadCount();
      forgetCheckIn();
      forgetSavedJobs();
      await clearAllAuthData();
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        candidateFullName,
        candidateScore,
        candidatePhotoUrl,
        isLoading,
        setSession,
        setProfile,
        setCandidateFullName,
        setCandidateScore,
        setCandidatePhotoUrl,
        rememberCandidate,
        updateCandidateScore,
        refreshScore,
        refreshPhoto,
        signOut: handleSignOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuthContext must be used within an AuthProvider');
  }
  return context;
}

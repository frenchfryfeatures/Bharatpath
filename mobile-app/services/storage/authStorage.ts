import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthSession } from '@/services/api/auth';
import { CandidateScoreResponse } from '@/services/api/scoring';
import { clearSessionTokens, readSessionTokens, saveSessionTokens } from '@/services/storage/secureTokens';

const SESSION_KEY = '@bharatpath:auth_session';
const CANDIDATE_NAME_KEY = '@bharatpath:candidate_name';
const CANDIDATE_SCORE_KEY = '@bharatpath:candidate_score';

/**
 * The session is stored in two places (BP-24): its tokens in the OS
 * credential store (`secureTokens.ts`), everything else -- ids, role, email,
 * expiry -- here. A session saved by an older build kept its tokens in this
 * blob; the first read moves them and rewrites the blob without them.
 */
type StoredSessionMeta = Omit<AuthSession, 'accessToken' | 'refreshToken' | 'idToken'>;

export async function saveStoredSession(session: AuthSession): Promise<void> {
  try {
    const { accessToken, refreshToken, idToken, ...meta } = session;
    await saveSessionTokens({ accessToken, refreshToken, idToken });
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(meta));
  } catch (error) {
    console.warn('[Storage] Failed to save auth session:', error);
  }
}

export async function getStoredSession(): Promise<AuthSession | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredSessionMeta & Partial<Pick<AuthSession, 'accessToken' | 'refreshToken' | 'idToken'>>;
    const { accessToken: legacyAccess, refreshToken: legacyRefresh, idToken: legacyId, ...meta } = stored;
    if (legacyAccess) {
      // Written by a build that kept tokens in plain storage: move them.
      await saveSessionTokens({ accessToken: legacyAccess, refreshToken: legacyRefresh, idToken: legacyId });
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(meta));
    }
    const tokens = legacyAccess
      ? { accessToken: legacyAccess, refreshToken: legacyRefresh, idToken: legacyId }
      : await readSessionTokens();
    if (!tokens) return null;
    return { ...meta, ...tokens };
  } catch (error) {
    console.warn('[Storage] Failed to retrieve auth session:', error);
    return null;
  }
}

export async function clearStoredSession(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SESSION_KEY);
    await clearSessionTokens();
  } catch (error) {
    console.warn('[Storage] Failed to remove auth session:', error);
  }
}

export async function saveStoredCandidateName(name: string): Promise<void> {
  try {
    await AsyncStorage.setItem(CANDIDATE_NAME_KEY, name);
  } catch (error) {
    console.warn('[Storage] Failed to save candidate name:', error);
  }
}

export async function getStoredCandidateName(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(CANDIDATE_NAME_KEY);
  } catch (error) {
    console.warn('[Storage] Failed to retrieve candidate name:', error);
    return null;
  }
}

export async function saveStoredCandidateScore(score: CandidateScoreResponse): Promise<void> {
  try {
    await AsyncStorage.setItem(CANDIDATE_SCORE_KEY, JSON.stringify(score));
  } catch (error) {
    console.warn('[Storage] Failed to save candidate score:', error);
  }
}

export async function getStoredCandidateScore(): Promise<CandidateScoreResponse | null> {
  try {
    const raw = await AsyncStorage.getItem(CANDIDATE_SCORE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CandidateScoreResponse;
  } catch (error) {
    console.warn('[Storage] Failed to retrieve candidate score:', error);
    return null;
  }
}

export async function clearAllAuthData(): Promise<void> {
  try {
    await AsyncStorage.multiRemove([
      SESSION_KEY,
      CANDIDATE_NAME_KEY,
      CANDIDATE_SCORE_KEY,
    ]);
  } catch (error) {
    console.warn('[Storage] Failed to clear auth storage:', error);
  }
  try {
    await clearSessionTokens();
  } catch (error) {
    console.warn('[Storage] Failed to clear session tokens:', error);
  }
}

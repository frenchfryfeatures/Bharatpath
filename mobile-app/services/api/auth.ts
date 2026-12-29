import {
  apiRequest,
  setAccessToken,
  getAccessToken,
  registerTokenRefreshHandler,
  ApiError,
  getBaseUrl,
} from './client';
import { logger } from '@/utils/logger';
import { UserProfile } from '@/types/user';
import { rememberUnsavedName } from '@/services/profile/pendingName';
import {
  saveStoredSession,
  getStoredSession,
  clearAllAuthData,
} from '@/services/storage/authStorage';
import { clearChatProgress } from '@/services/storage/chatProgress';
import { clearPendingResume, clearSignUp } from '@/services/storage/pendingResume';
import { resolveIdentity } from './referrals';
import { rememberAgreement, sendAgreement } from './signUpAgreement';

export interface AuthSession {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  expiresAt?: number;
  userId: string;
  email: string;
  role: string;
  pool: string;
  tenantId: string | null;
  subject?: string;
}

export interface MeResponse {
  user_id: string;
  role: string;
  pool: string;
  tenant_id: string | null;
  full_name?: string | null;
  photo_url?: string | null;
}

export interface DevTokenResponse {
  access_token: string;
  token_type: string;
  subject: string;
  expires_in: number;
}

export interface CandidateProfileResponse {
  full_name: string | null;
  city: string | null;
  state_code: string | null;
  updated_at: string | null;
  photo_url?: string | null;
}

export interface SignUpParams {
  fullName: string;
  email: string;
  password: string;
  /** The box on the sign-up screen was ticked; recorded once signed in. */
  agreed?: boolean;
}

export interface SignInParams {
  email: string;
  password: string;
}

/**
 * Deterministically derives a consistent UUID for a given email address during local dev.
 */
export function emailToDevSubject(email: string): string {
  const normalized = email.trim().toLowerCase();

  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  let h3 = 0x811c9dc5;
  let h4 = 0x811c9dc5;

  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ (code + i), 0x01000193);
    h3 = Math.imul(h3 ^ (code * 31), 0x01000193);
    h4 = Math.imul(h4 ^ (code * 17), 0x01000193);
  }

  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const hex3 = (h3 >>> 0).toString(16).padStart(8, '0');
  const hex4 = (h4 >>> 0).toString(16).padStart(8, '0');

  const fullHex = hex1 + hex2 + hex3 + hex4;
  return `${fullHex.slice(0, 8)}-${fullHex.slice(8, 12)}-4${fullHex.slice(13, 16)}-a${fullHex.slice(17, 20)}-${fullHex.slice(20, 32)}`;
}

const COGNITO_REGION = process.env.EXPO_PUBLIC_COGNITO_REGION || 'ap-south-1';
const COGNITO_CLIENT_ID = process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID || '7sm4qd9k4bitdseu05d1t9pt4u';

function shouldUseDevToken(): boolean {
  const baseUrl = getBaseUrl();
  const isLocalhost =
    baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1') || baseUrl.includes('192.168.');
  return process.env.EXPO_PUBLIC_AUTH_USE_DEV_TOKEN === 'true' && isLocalhost;
}

async function cognitoRequest<T>(
  action: string,
  payload: Record<string, any>,
  controller = new AbortController()
): Promise<T> {
  const url = `https://cognito-idp.${COGNITO_REGION}.amazonaws.com/`;
  const startedAt = Date.now();
  // The payload is never logged: it holds the password, the refresh token or
  // a one-time code, whatever the key is called (BP-28).
  logger.step('Cognito', `--> ${action}`, { region: COGNITO_REGION });
  const timeout = setTimeout(() => controller.abort(), 30_000); // As for our own API.
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'X-Amz-Target': `AWSCognitoIdentityProviderService.${action}`,
        'Content-Type': 'application/x-amz-json-1.1',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err: any) {
    logger.warn('Cognito', `<-- NETWORK FAILURE on ${action} (${Date.now() - startedAt}ms)`, err);
    throw new ApiError({
      type: 'https://bharatpath.example/problems/network_error',
      title: 'Cannot connect to authentication service. Please check your internet connection.',
      status: 0,
      code: 'network_error',
    });
  } finally {
    clearTimeout(timeout);
  }

  // GlobalSignOut and RevokeToken answer with no body at all.
  const data = await response.json().catch(() => ({}));
  const durationMs = Date.now() - startedAt;
  if (!response.ok) {
    const errorType = (data.__type || data.code || '').split('#').pop() || 'CognitoError';
    const message = data.message || 'Authentication request failed';
    const isExpectedAuthOutcome =
      errorType === 'NotAuthorizedException' ||
      errorType === 'UserNotFoundException' ||
      errorType === 'UserNotConfirmedException' ||
      errorType === 'UsernameExistsException' ||
      errorType === 'InvalidPasswordException' ||
      errorType === 'CodeMismatchException' ||
      errorType === 'ExpiredCodeException' ||
      errorType === 'LimitExceededException' ||
      (errorType === 'InvalidParameterException' && message.includes('no registered/verified email'));
    if (isExpectedAuthOutcome) {
      logger.warn('Cognito', `<-- ${action} refused (${response.status} ${errorType}, ${durationMs}ms)`);
    } else {
      logger.error('Cognito', `<-- ${action} FAILED (${response.status} ${errorType}, ${durationMs}ms)`);
    }

    if (errorType === 'NotAuthorizedException' || errorType === 'UserNotFoundException') {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/unauthenticated',
        title: 'Incorrect email or password.',
        status: 401,
        code: 'unauthenticated',
      });
    }
    if (errorType === 'UserNotConfirmedException') {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/user_not_confirmed',
        title: 'Account not verified. Please verify your email with the confirmation code.',
        status: 403,
        code: 'user_not_confirmed',
      });
    }
    if (errorType === 'UsernameExistsException') {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/conflict',
        title: 'An account with this email already exists. Please sign in instead.',
        status: 409,
        code: 'account_contact_in_use',
      });
    }
    if (errorType === 'InvalidPasswordException') {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/invalid_password',
        title: message,
        status: 400,
        code: 'invalid_password',
      });
    }
    if (errorType === 'CodeMismatchException') {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/invalid_code',
        title: 'Invalid verification code. Please check your email and try again.',
        status: 400,
        code: 'invalid_code',
      });
    }
    if (errorType === 'ExpiredCodeException') {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/expired_code',
        title: 'Verification code has expired. Please request a new code.',
        status: 400,
        code: 'expired_code',
      });
    }
    if (errorType === 'LimitExceededException') {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/limit_exceeded',
        title: 'Too many attempts. Please wait a few minutes before trying again.',
        status: 429,
        code: 'limit_exceeded',
      });
    }
    if (errorType === 'InvalidParameterException' && message.includes('no registered/verified email')) {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/email_not_verified',
        title: 'This account email has not been verified yet. Please verify your email before resetting your password.',
        status: 400,
        code: 'email_not_verified',
      });
    }

    throw new ApiError({
      type: 'https://bharatpath.example/problems/cognito_error',
      title: message,
      status: response.status,
      code: errorType,
    });
  }

  logger.info('Cognito', `<-- ${action} OK (${durationMs}ms)`);
  return data as T;
}

function passwordSignIn(email: string, password: string, controller?: AbortController): Promise<any> {
  return cognitoRequest<any>('InitiateAuth', {
    AuthFlow: 'USER_PASSWORD_AUTH',
    ClientId: COGNITO_CLIENT_ID,
    AuthParameters: {
      USERNAME: email,
      PASSWORD: password,
    },
  }, controller);
}

/** How long somebody waits for their devices once the password is new. */
const DEVICES_WAIT_MS = 4_000;

/** What `work` came to, or what `late` says when the wait is over first. */
async function inTime<T>(work: Promise<T>, late: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late()), DEVICES_WAIT_MS);
  });
  try {
    return await Promise.race([work, over]);
  } finally {
    clearTimeout(timer);
  }
}

/** Cognito refuses a reset in the words of a wrong password, and nobody has typed one here. */
async function resetRequest(action: string, payload: Record<string, any>): Promise<void> {
  try {
    await cognitoRequest<any>(action, payload);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== 'unauthenticated') throw err;
    throw new ApiError({
      type: 'https://bharatpath.example/problems/password_reset_refused',
      title: 'The password for this account cannot be reset right now. Please contact Support.',
      status: 403,
      code: 'password_reset_refused',
    });
  }
}

let currentSession: AuthSession | null = null;

export type SessionChangeListener = (session: AuthSession | null) => void;
const sessionChangeListeners = new Set<SessionChangeListener>();

export function onSessionChange(listener: SessionChangeListener): () => void {
  sessionChangeListeners.add(listener);
  return () => {
    sessionChangeListeners.delete(listener);
  };
}

function notifySessionListeners(session: AuthSession | null): void {
  sessionChangeListeners.forEach((fn) => {
    try {
      fn(session);
    } catch (e) {
      console.warn('[Auth] Error notifying session listener:', e);
    }
  });
}

/** Refresh this long (in ms) before the access token expires (60 seconds leeway) */
export const REFRESH_LEEWAY_MS = 60_000;

function decodeBase64Url(base64Url: string): string {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  if (typeof atob === 'function') {
    return atob(padded);
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let str = padded.replace(/=+$/, '');
  let output = '';
  for (
    let bc = 0, bs = 0, buffer: number, idx = 0;
    (buffer = str.charCodeAt(idx++));
    ~buffer && ((bs = bc % 4 ? bs * 64 + buffer : buffer), bc++ % 4)
      ? (output += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6))))
      : 0
  ) {
    buffer = chars.indexOf(String.fromCharCode(buffer));
  }
  return output;
}

/**
 * Extracts expiration timestamp (in milliseconds) from a JWT access token payload.
 */
export function parseJwtExpiration(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const raw = decodeBase64Url(parts[1]);
    const jsonStr = decodeURIComponent(
      raw
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const claims = JSON.parse(jsonStr);
    return typeof claims.exp === 'number' && Number.isFinite(claims.exp)
      ? claims.exp * 1000
      : null;
  } catch {
    return null;
  }
}

/**
 * Checks if the current access token has at least 60 seconds of validity left.
 */
export function isSessionTokenFresh(session: AuthSession | null): boolean {
  if (!session || !session.accessToken) return false;
  let expiresAt = session.expiresAt;
  if (!expiresAt) {
    const parsed = parseJwtExpiration(session.accessToken);
    if (parsed) {
      expiresAt = parsed;
      session.expiresAt = parsed;
    }
  }
  if (!expiresAt) return true;
  return expiresAt - Date.now() > REFRESH_LEEWAY_MS;
}

let inFlightRefreshPromise: Promise<string | null> | null = null;

/**
 * Silent token renewal:
 * Trades the 30-day Cognito RefreshToken for a new 1-hour AccessToken.
 * Concurrent callers share a single in-flight promise to prevent the thundering herd problem.
 */
export async function refreshAccessToken(force = false): Promise<string | null> {
  if (!currentSession) {
    const stored = await getStoredSession();
    if (stored) {
      currentSession = stored;
      setAccessToken(stored.accessToken);
    }
  }

  if (!currentSession) {
    return null;
  }

  if (!force && isSessionTokenFresh(currentSession)) {
    return currentSession.accessToken;
  }

  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  inFlightRefreshPromise = (async () => {
    try {
      return await executeTokenRefresh();
    } finally {
      inFlightRefreshPromise = null;
    }
  })();

  return inFlightRefreshPromise;
}

/** Puts Cognito's new tokens on this session: here, on the phone, and for every screen. */
async function renewSession(session: AuthSession, tokens: any): Promise<string> {
  const expiresIn = typeof tokens.ExpiresIn === 'number' ? tokens.ExpiresIn : 3600;
  const renewed: AuthSession = {
    ...session,
    accessToken: tokens.AccessToken,
    refreshToken: tokens.RefreshToken || session.refreshToken,
    idToken: tokens.IdToken || session.idToken,
    expiresAt: Date.now() + expiresIn * 1000,
  };
  currentSession = renewed;
  setAccessToken(renewed.accessToken);
  await saveStoredSession(renewed);
  notifySessionListeners(currentSession);
  return renewed.accessToken;
}

async function executeTokenRefresh(): Promise<string | null> {
  if (!currentSession) return null;
  const session = currentSession;

  if (shouldUseDevToken()) {
    try {
      const devSubject = currentSession.subject || emailToDevSubject(currentSession.email);
      const tokenResponse = await apiRequest<DevTokenResponse>('/auth/dev/token', {
        method: 'POST',
        skipAuthRefresh: true,
        body: {
          pool: 'CANDIDATE',
          email: currentSession.email,
          subject: devSubject,
        },
      });

      const newAccessToken = tokenResponse.access_token;
      const expiresIn = tokenResponse.expires_in || 3600;
      const newExpiresAt = Date.now() + expiresIn * 1000;

      currentSession = {
        ...currentSession,
        accessToken: newAccessToken,
        expiresAt: newExpiresAt,
      };

      setAccessToken(newAccessToken);
      await saveStoredSession(currentSession);
      notifySessionListeners(currentSession);
      return newAccessToken;
    } catch (devErr) {
      console.warn('[Auth] Dev token refresh failed:', devErr);
      return currentSession.accessToken;
    }
  }

  const refreshToken = currentSession.refreshToken;
  if (!refreshToken) {
    console.warn('[Auth] No refresh token available in session. Cannot renew 30-day session.');
    return isSessionTokenFresh(currentSession) ? currentSession.accessToken : null;
  }

  try {
    console.log('[Auth] Initiating Cognito REFRESH_TOKEN_AUTH for 30-day session retention...');
    const authResult = await cognitoRequest<any>('InitiateAuth', {
      AuthFlow: 'REFRESH_TOKEN_AUTH',
      ClientId: COGNITO_CLIENT_ID,
      AuthParameters: {
        REFRESH_TOKEN: refreshToken,
      },
    });

    // Signed out while Cognito was answering: the answer belongs to nobody now.
    if (currentSession !== session) return null;

    const authRes = authResult?.AuthenticationResult;
    if (!authRes?.AccessToken) {
      console.warn('[Auth] InitiateAuth did not return an AccessToken');
      return null;
    }

    const newAccessToken = await renewSession(session, authRes);
    console.log('[Auth] Token renewed successfully via Cognito RefreshToken.');
    return newAccessToken;
  } catch (err: any) {
    console.warn('[Auth] Failed to refresh token via Cognito:', err);
    if (currentSession !== session) return null;

    // If Cognito permanently rejected the refresh token (e.g. 30 days expired or revoked)
    if (
      err?.code === 'unauthenticated' ||
      err?.code === 'NotAuthorizedException' ||
      err?.code === 'UserNotFoundException'
    ) {
      console.warn('[Auth] 30-day refresh token expired or revoked. Signing out.');
      await signOut();
      return null;
    }

    // Network or transient Cognito error: Preserve session so app can retry when network recovers
    return currentSession?.accessToken || null;
  }
}

// Automatically bind token refresh handler to apiRequest client
registerTokenRefreshHandler(refreshAccessToken);

export type SignUpResult = AuthSession | { unconfirmed: true; email: string };

/**
 * Sign up a new candidate:
 * - In local dev mode: calls /auth/dev/token
 * - In production / hosted backend: calls AWS Cognito Candidate User Pool SignUp
 */
export async function signUpWithEmail(params: SignUpParams): Promise<SignUpResult> {
  const normalizedEmail = params.email.trim().toLowerCase();
  logger.step('Auth', 'signUpWithEmail starting', { devTokenMode: shouldUseDevToken() });

  if (shouldUseDevToken()) {
    const devSubject = emailToDevSubject(normalizedEmail);

    const tokenResponse = await apiRequest<DevTokenResponse>('/auth/dev/token', {
      method: 'POST',
      body: {
        pool: 'CANDIDATE',
        email: normalizedEmail,
        subject: devSubject,
      },
    });

    const accessToken = tokenResponse.access_token;
    setAccessToken(accessToken);

    const me = await resolveIdentity<MeResponse>(accessToken, normalizedEmail);
    if (params.agreed) {
      await rememberAgreement(normalizedEmail);
      void sendAgreement(accessToken, normalizedEmail);
    }

    const fullName = params.fullName.trim();
    if (fullName) {
      const saveName = () =>
        apiRequest<CandidateProfileResponse>('/candidate/profile/name', {
          method: 'PUT',
          token: accessToken,
          body: { full_name: fullName },
        });
      try {
        await saveName();
      } catch (first) {
        console.warn('Retrying candidate name save after failure:', first);
        try {
          await saveName();
        } catch (second) {
          console.error('Could not save candidate name during signup:', second);
          rememberUnsavedName(fullName);
        }
      }
    }

    const expiresIn = tokenResponse.expires_in || 3600;
    const expiresAt = Date.now() + expiresIn * 1000;

    const session: AuthSession = {
      accessToken,
      expiresAt,
      userId: me.user_id,
      email: normalizedEmail,
      role: me.role,
      pool: me.pool,
      tenantId: me.tenant_id,
      subject: tokenResponse.subject,
    };

    currentSession = session;
    await saveStoredSession(session);
    notifySessionListeners(session);
    return session;
  }

  // AWS Cognito SignUp Flow
  const signUpRes = await cognitoRequest<any>('SignUp', {
    ClientId: COGNITO_CLIENT_ID,
    Username: normalizedEmail,
    Password: params.password,
    UserAttributes: [
      { Name: 'email', Value: normalizedEmail },
      { Name: 'name', Value: params.fullName.trim() },
    ],
  });
  if (params.agreed) await rememberAgreement(normalizedEmail);

  if (!signUpRes?.UserConfirmed) {
    return { unconfirmed: true, email: normalizedEmail };
  }

  // Attempt sign in (if account was confirmed immediately)
  try {
    const { session } = await signInWithEmail({
      email: normalizedEmail,
      password: params.password,
    });

    const fullName = params.fullName.trim();
    if (fullName) {
      try {
        await updateCandidateName(fullName);
      } catch {
        rememberUnsavedName(fullName);
      }
    }

    return session;
  } catch (err: any) {
    if (err?.code === 'user_not_confirmed') {
      return { unconfirmed: true, email: normalizedEmail };
    }
    throw err;
  }
}

/**
 * Sign in existing candidate:
 * - In local dev mode: calls /auth/dev/token
 * - In hosted mode: authenticates against AWS Cognito Candidate Pool via USER_PASSWORD_AUTH
 * - Captures AccessToken, RefreshToken (valid for 30 days), and ExpiresIn
 * - Then verifies identity on backend via GET /auth/me and fetches candidate profile.
 */
export async function signInWithEmail(params: SignInParams): Promise<{
  session: AuthSession;
  profile: CandidateProfileResponse | null;
}> {
  const normalizedEmail = params.email.trim().toLowerCase();
  logger.step('Auth', 'signInWithEmail starting', {
    devTokenMode: shouldUseDevToken(),
  });
  let accessToken: string;
  let refreshToken: string | undefined;
  let idToken: string | undefined;
  let expiresAt: number;
  let subject: string | undefined;

  if (shouldUseDevToken()) {
    const devSubject = emailToDevSubject(normalizedEmail);
    const tokenResponse = await apiRequest<DevTokenResponse>('/auth/dev/token', {
      method: 'POST',
      skipAuthRefresh: true,
      body: {
        pool: 'CANDIDATE',
        email: normalizedEmail,
        subject: devSubject,
      },
    });
    accessToken = tokenResponse.access_token;
    subject = tokenResponse.subject;
    const expiresIn = tokenResponse.expires_in || 3600;
    expiresAt = Date.now() + expiresIn * 1000;
  } else {
    // AWS Cognito USER_PASSWORD_AUTH
    const authResult = await passwordSignIn(normalizedEmail, params.password);

    const authRes = authResult?.AuthenticationResult;
    if (!authRes?.AccessToken) {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/unauthenticated',
        title: 'Authentication did not return a valid session token.',
        status: 401,
        code: 'unauthenticated',
      });
    }

    accessToken = authRes.AccessToken;
    refreshToken = authRes.RefreshToken;
    idToken = authRes.IdToken;
    const expiresIn = typeof authRes.ExpiresIn === 'number' ? authRes.ExpiresIn : 3600;
    expiresAt = Date.now() + expiresIn * 1000;
  }

  setAccessToken(accessToken);

  // Verify identity on backend
  const me = await resolveIdentity<MeResponse>(accessToken, normalizedEmail);
  void sendAgreement(accessToken, normalizedEmail);

  // Fetch candidate profile from backend
  let profile: CandidateProfileResponse | null = null;
  try {
    profile = await apiRequest<CandidateProfileResponse>('/candidate/profile', {
      token: accessToken,
    });
  } catch (err) {
    console.warn('Could not fetch candidate profile:', err);
  }

  const session: AuthSession = {
    accessToken,
    refreshToken,
    idToken,
    expiresAt,
    userId: me.user_id,
    email: normalizedEmail,
    role: me.role,
    pool: me.pool,
    tenantId: me.tenant_id,
    subject: subject || me.user_id,
  };

  currentSession = session;
  await saveStoredSession(session);
  notifySessionListeners(session);
  logger.step('Auth', 'signInWithEmail succeeded', {
    userId: session.userId,
    role: session.role,
    pool: session.pool,
    hasProfile: Boolean(profile),
  });
  return { session, profile };
}

/**
 * Confirm Sign-up with 6-digit code (Cognito flow).
 */
export async function confirmSignUpWithCode(email: string, code: string): Promise<boolean> {
  if (shouldUseDevToken()) {
    return true;
  }
  const normalizedEmail = email.trim().toLowerCase();
  await cognitoRequest<any>('ConfirmSignUp', {
    ClientId: COGNITO_CLIENT_ID,
    Username: normalizedEmail,
    ConfirmationCode: code.trim(),
  });
  return true;
}

/**
 * Resend confirmation code for unconfirmed user.
 */
export async function resendConfirmationCode(email: string): Promise<boolean> {
  if (shouldUseDevToken()) {
    return true;
  }
  const normalizedEmail = email.trim().toLowerCase();
  await cognitoRequest<any>('ResendConfirmationCode', {
    ClientId: COGNITO_CLIENT_ID,
    Username: normalizedEmail,
  });
  return true;
}

/**
 * Request password reset code via AWS Cognito.
 */
export async function forgotPassword(email: string): Promise<boolean> {
  if (shouldUseDevToken()) {
    return true;
  }
  const normalizedEmail = email.trim().toLowerCase();
  await resetRequest('ForgotPassword', {
    ClientId: COGNITO_CLIENT_ID,
    Username: normalizedEmail,
  });
  return true;
}

/**
 * Confirm password reset with 6-digit code and set new password.
 * True when every device that was signed in has been signed out as well.
 */
export async function confirmForgotPassword(
  email: string,
  code: string,
  newPassword: string
): Promise<boolean> {
  if (shouldUseDevToken()) {
    return true;
  }
  const normalizedEmail = email.trim().toLowerCase();
  await resetRequest('ConfirmForgotPassword', {
    ClientId: COGNITO_CLIENT_ID,
    Username: normalizedEmail,
    ConfirmationCode: code.trim(),
    Password: newPassword,
  });
  // Every device signs in again with the new password (2026-12-24). Cognito
  // needs a session to end them all from, so one is opened here and ends too.
  const hidden = new AbortController();
  const signOutAll = async (): Promise<boolean> => {
    try {
      const authResult = await passwordSignIn(normalizedEmail, newPassword, hidden);
      await cognitoRequest<any>('GlobalSignOut', {
        AccessToken: authResult?.AuthenticationResult?.AccessToken,
      }, hidden);
      return true;
    } catch (err) {
      console.warn('[Auth] Other devices were not signed out after the reset:', err);
      return false;
    }
  };
  return inTime(signOutAll(), () => {
    // From here on the person may sign in again, and that session is theirs.
    hidden.abort();
    return false;
  });
}

/**
 * Where the devices stand once the password has changed:
 * - `done`: every other device is signed out, and this phone is not.
 * - `others-stay`: the other devices could not be signed out.
 * - `sign-in-again`: this phone was signed out with them.
 */
export type PasswordChange = 'done' | 'others-stay' | 'sign-in-again';

/**
 * After a password change only this phone stays signed in (2026-12-24).
 * Cognito ends every session or none, so this one is opened again with the
 * new password.
 */
async function signOutOtherDevices(
  accessToken: string,
  password: string,
  onOthersOut: () => void
): Promise<PasswordChange> {
  const session = currentSession;
  const othersOut = await cognitoRequest<any>('GlobalSignOut', { AccessToken: accessToken })
    .then(() => true, () => false);
  if (othersOut) onOthersOut();
  try {
    if (!session) throw new Error('signed out meanwhile');
    const authResult = await passwordSignIn(session.email, password);
    // Signed out while Cognito was answering: the answer belongs to nobody now.
    if (currentSession !== session) throw new Error('signed out meanwhile');
    await renewSession(session, authResult.AuthenticationResult);
    return othersOut ? 'done' : 'others-stay';
  } catch (err) {
    console.warn('[Auth] Could not sign in again after the password change:', err);
    return othersOut ? 'sign-in-again' : 'others-stay';
  }
}

/** The last password change, which may still be signing this phone in again. */
let lastChange: Promise<unknown> | null = null;

/**
 * Change password for the signed-in candidate using AWS Cognito.
 */
export async function changePassword(
  oldPassword: string,
  newPassword: string
): Promise<PasswordChange> {
  if (shouldUseDevToken()) {
    return 'done';
  }
  // Its token is no longer accepted by then, which would read as a wrong password.
  await lastChange;
  const token = (await refreshAccessToken(false)) || getAccessToken();
  if (!token || !currentSession) {
    throw new ApiError({
      type: 'https://bharatpath.example/problems/unauthorized',
      title: 'You must be signed in to change your password.',
      status: 401,
      code: 'unauthorized',
    });
  }
  try {
    await cognitoRequest<any>('ChangePassword', {
      AccessToken: token,
      PreviousPassword: oldPassword,
      ProposedPassword: newPassword,
    });
  } catch (err: any) {
    if (err instanceof ApiError && err.status === 401) {
      throw new ApiError({
        type: 'https://bharatpath.example/problems/invalid_password',
        title: 'Your current password is incorrect.',
        status: 400,
        code: 'invalid_current_password',
      });
    }
    throw err;
  }

  let othersOut = false;
  const signOutOthers = async (): Promise<PasswordChange> => {
    // The old refresh token is refused from here on, and a refusal signs this
    // phone out: one in use finishes first, and a new one waits for the sign-in.
    await inFlightRefreshPromise;
    const outcome = signOutOtherDevices(token, newPassword, () => { othersOut = true; });
    inFlightRefreshPromise = outcome
      .then(() => getAccessToken())
      .finally(() => { inFlightRefreshPromise = null; });
    return outcome;
  };
  // When the wait is over the rest goes on by itself: this phone gets its new session.
  const signingOut = signOutOthers();
  lastChange = signingOut;
  return inTime(signingOut, () => (othersOut ? 'done' : 'others-stay'));
}

/**
 * Get current caller's identity directly from backend (/auth/me)
 */
export async function getMe(): Promise<MeResponse | null> {
  const token = getAccessToken();
  if (!token) return null;
  try {
    return await apiRequest<MeResponse>('/auth/me');
  } catch {
    return null;
  }
}

/**
 * Update candidate full name (PUT /candidate/profile/name)
 */
export async function updateCandidateName(fullName: string): Promise<CandidateProfileResponse> {
  return await apiRequest<CandidateProfileResponse>('/candidate/profile/name', {
    method: 'PUT',
    body: {
      full_name: fullName.trim(),
    },
  });
}

/**
 * Update candidate location (PUT /candidate/profile/location)
 */
export async function updateCandidateLocation(
  city: string | null,
  stateCode: string | null
): Promise<CandidateProfileResponse> {
  return await apiRequest<CandidateProfileResponse>('/candidate/profile/location', {
    method: 'PUT',
    body: {
      city: city ? city.trim() : null,
      state_code: stateCode ? stateCode.trim().toUpperCase() : null,
    },
  });
}

/**
 * Get candidate's own profile (GET /candidate/profile)
 */
export async function getCandidateProfile(): Promise<CandidateProfileResponse> {
  return await apiRequest<CandidateProfileResponse>('/candidate/profile');
}

export { getProfileViews } from './profile';

export async function signOut(): Promise<void> {
  // The 30-day token ends with the session (2026-12-24). Never waited for:
  // signing out works with no connection.
  const refreshToken = currentSession?.refreshToken;
  if (refreshToken) {
    cognitoRequest<any>('RevokeToken', { ClientId: COGNITO_CLIENT_ID, Token: refreshToken })
      .catch(() => undefined);
  }
  setAccessToken(null);
  currentSession = null;
  await Promise.all([
    clearAllAuthData(),
    clearPendingResume().catch(() => undefined),
    clearSignUp().catch(() => undefined),
    clearChatProgress(),
  ]);
  notifySessionListeners(null);
}

export async function getCurrentSession(): Promise<AuthSession | null> {
  if (currentSession) {
    if (!isSessionTokenFresh(currentSession) && currentSession.refreshToken) {
      await refreshAccessToken(true).catch(() => null);
    }
    return currentSession;
  }
  const stored = await getStoredSession();
  if (stored) {
    currentSession = stored;
    setAccessToken(stored.accessToken);
    if (!isSessionTokenFresh(stored) && stored.refreshToken) {
      await refreshAccessToken(true).catch(() => null);
    }
    if (currentSession) void sendAgreement(currentSession.accessToken, currentSession.email);
    return currentSession;
  }
  return null;
}

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  try {
    const cand = await getCandidateProfile();
    return {
      id: userId,
      fullName: cand.full_name || 'Candidate',
      email: currentSession?.email || '',
      city: cand.city || undefined,
      state: cand.state_code || undefined,
      preferredLanguage: 'en',
      education: [],
      skills: [],
      experience: [],
      readinessScore: 706,
      readinessBand: 1,
    };
  } catch {
    return null;
  }
}

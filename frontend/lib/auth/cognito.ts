import { Amplify } from "aws-amplify";
import {
  confirmSignIn,
  confirmResetPassword,
  confirmSignUp,
  fetchAuthSession,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
  updatePassword,
} from "aws-amplify/auth";
import { cognitoUserPoolsTokenProvider } from "aws-amplify/auth/cognito";
import { sharedInMemoryStorage } from "aws-amplify/utils";
import { confirmAnyCase, normaliseEmail, sendToEverySpelling, signInAnyCase } from "./email";

export type CognitoPoolType = "CANDIDATE" | "BUSINESS";

export interface CognitoConfig {
  region: string;
  candidatePoolId: string;
  candidateClientId: string;
  businessPoolId: string;
  businessClientId: string;
}

export const COGNITO_CONFIG: CognitoConfig = {
  region: process.env.NEXT_PUBLIC_COGNITO_REGION ?? "ap-south-1",
  candidatePoolId:
    process.env.NEXT_PUBLIC_COGNITO_CANDIDATE_USER_POOL_ID ??
    "ap-south-1_afBHHXfyH",
  candidateClientId:
    process.env.NEXT_PUBLIC_COGNITO_CANDIDATE_CLIENT_ID ??
    "2bpl99ukq9mjalvku2r9rha80u",
  businessPoolId:
    process.env.NEXT_PUBLIC_COGNITO_BUSINESS_USER_POOL_ID ??
    "ap-south-1_YlPonHUV6",
  businessClientId:
    process.env.NEXT_PUBLIC_COGNITO_BUSINESS_CLIENT_ID ??
    "2prgfuo6fmfr4un46gsonth75b",
};

let activeConfiguredPool: CognitoPoolType | null = null;
/** There while a session is open only to end all the others (`signOutEverywhereAs`). It settles when that one is over. */
let shortSession: Promise<void> | null = null;

export function configureAmplify(pool: CognitoPoolType = "CANDIDATE"): void {
  if (typeof window === "undefined") {
    return;
  }

  const isCandidate = pool === "CANDIDATE";
  const userPoolId = isCandidate
    ? COGNITO_CONFIG.candidatePoolId
    : COGNITO_CONFIG.businessPoolId;
  const userPoolClientId = isCandidate
    ? COGNITO_CONFIG.candidateClientId
    : COGNITO_CONFIG.businessClientId;

  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId,
        userPoolClientId,
        loginWith: {
          email: true,
        },
      },
    },
  });
  // Amplify has just gone back to the browser's own storage.
  if (shortSession) cognitoUserPoolsTokenProvider.setKeyValueStorage(sharedInMemoryStorage);

  activeConfiguredPool = pool;
}

export interface CognitoSignInParams {
  email: string;
  password: string;
  pool: CognitoPoolType;
}

export type CognitoSignInResult =
  | {
      status: "COMPLETE";
      accessToken: string;
      idToken?: string;
    }
  | {
      status: "NEW_PASSWORD_REQUIRED";
    }
  | {
      status: "TOTP_REQUIRED";
    }
  | {
      status: "TOTP_SETUP_REQUIRED";
      sharedSecret: string;
      setupUri: string;
    }
  | {
      status: "CONFIRM_SIGN_UP_REQUIRED";
    };

export function formatCognitoError(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "Authentication failed. Please check your credentials.";
  }

  const err = error as { name?: string };
  const name = err.name ?? "";

  switch (name) {
    case "UserNotFoundException":
      return "No account was found for this email and account type. Please check your selection or sign up.";
    case "NotAuthorizedException":
      return "Incorrect email or password. If you are sure they are right, check that you picked the matching account type (Student, Employer or College).";
    case "UsernameExistsException":
      return "An account with this email already exists. Sign in instead.";
    case "InvalidPasswordException":
      return "Password does not meet the requirements.";
    case "UserNotConfirmedException":
      return "Your account email is not yet confirmed. Please verify your code.";
    case "PasswordResetRequiredException":
      return "Your password has expired or must be reset before signing in.";
    case "LimitExceededException":
    case "TooManyRequestsException":
      return "Too many attempts. Please wait a moment and try again.";
    case "InvalidParameterException":
      return "Invalid email or password format.";
    case "CodeMismatchException":
      return "Invalid verification code. Please check and try again.";
    case "ExpiredCodeException":
      return "Verification code has expired. Please request a new code.";
    case "EnableSoftwareTokenMFAException":
      return "Could not enable authenticator app MFA. Please try again.";
    default:
      return "Sign-in failed. Please try again.";
  }
}

export async function fetchCognitoAccessToken(): Promise<string> {
  const session = await fetchAuthSession();
  const token = session.tokens?.accessToken?.toString();
  if (!token) {
    throw new Error("Unable to retrieve access token from Cognito session.");
  }
  return token;
}

export async function signInWithCognito({
  email,
  password,
  pool,
}: CognitoSignInParams): Promise<CognitoSignInResult> {
  // Amplify has room for one session, so this one waits its turn.
  await shortSession;
  configureAmplify(pool);

  // Amplify keeps its tokens in browser storage and refuses `signIn` with
  // "There is already a signed in user" while any are there, even expired
  // ones or another pool's. Our own session is the backend token, so a fresh
  // sign-in always starts clean.
  await signOutCognito();

  const { username, response } = await signInAnyCase(email, async (username) => ({
    username,
    response: await signIn({ username, password }),
  }));

  const { nextStep } = response;

  if (nextStep.signInStep === "DONE") {
    const accessToken = await fetchCognitoAccessToken();
    const session = await fetchAuthSession();
    return {
      status: "COMPLETE",
      accessToken,
      idToken: session.tokens?.idToken?.toString(),
    };
  }

  if (nextStep.signInStep === "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED") {
    return { status: "NEW_PASSWORD_REQUIRED" };
  }

  if (nextStep.signInStep === "CONFIRM_SIGN_IN_WITH_TOTP_CODE") {
    return { status: "TOTP_REQUIRED" };
  }

  if (nextStep.signInStep === "CONTINUE_SIGN_IN_WITH_TOTP_SETUP") {
    // The challenge response already carries the TOTP secret - `setUpTOTP()`
    // would call `fetchAuthSession()` for an access token, and there is no
    // session yet: the user hasn't finished signing in.
    const totpDetails = nextStep.totpSetupDetails;
    const setupUri = totpDetails.getSetupUri("BharatPath", username);
    return {
      status: "TOTP_SETUP_REQUIRED",
      sharedSecret: totpDetails.sharedSecret,
      setupUri: setupUri.toString(),
    };
  }

  if (nextStep.signInStep === "CONFIRM_SIGN_UP") {
    return { status: "CONFIRM_SIGN_UP_REQUIRED" };
  }

  throw new Error(`Unsupported authentication step: ${nextStep.signInStep}`);
}

export async function confirmNewPasswordCognito(
  newPassword: string,
  email?: string,
): Promise<CognitoSignInResult> {
  const response = await confirmSignIn({
    challengeResponse: newPassword,
  });

  const { nextStep } = response;
  if (nextStep.signInStep === "DONE") {
    const accessToken = await fetchCognitoAccessToken();
    return { status: "COMPLETE", accessToken };
  }

  if (nextStep.signInStep === "CONFIRM_SIGN_IN_WITH_TOTP_CODE") {
    return { status: "TOTP_REQUIRED" };
  }

  if (nextStep.signInStep === "CONTINUE_SIGN_IN_WITH_TOTP_SETUP") {
    const totpDetails = nextStep.totpSetupDetails;
    const setupUri = totpDetails.getSetupUri("BharatPath", email ?? "User");
    return {
      status: "TOTP_SETUP_REQUIRED",
      sharedSecret: totpDetails.sharedSecret,
      setupUri: setupUri.toString(),
    };
  }

  throw new Error(`Unsupported step after password reset: ${nextStep.signInStep}`);
}

export async function confirmTotpCodeCognito(
  totpCode: string,
): Promise<CognitoSignInResult> {
  const response = await confirmSignIn({
    challengeResponse: totpCode.trim(),
  });

  if (response.nextStep.signInStep === "DONE") {
    const accessToken = await fetchCognitoAccessToken();
    return { status: "COMPLETE", accessToken };
  }

  throw new Error(`Unsupported step after TOTP code: ${response.nextStep.signInStep}`);
}

export async function verifyTotpSetupCognito(
  code: string,
): Promise<CognitoSignInResult> {
  // `verifyTOTPSetup()` is for an already-signed-in user adding MFA from
  // their account settings - it needs an access token that doesn't exist
  // mid-challenge. Completing *this* step, like the TOTP_REQUIRED step, is
  // just answering the sign-in challenge.
  const response = await confirmSignIn({
    challengeResponse: code.trim(),
  });

  if (response.nextStep.signInStep === "DONE") {
    const accessToken = await fetchCognitoAccessToken();
    return { status: "COMPLETE", accessToken };
  }

  throw new Error(
    `Unsupported step after TOTP setup: ${response.nextStep.signInStep}`,
  );
}

export async function signUpWithCognito({
  email,
  password,
  pool,
}: CognitoSignInParams): Promise<void> {
  configureAmplify(pool);

  const address = normaliseEmail(email);
  await signUp({
    username: address,
    password,
    options: { userAttributes: { email: address } },
  });
}

export async function confirmSignUpCognito(
  email: string,
  confirmationCode: string,
): Promise<void> {
  await confirmAnyCase(email, (username) =>
    confirmSignUp({ username, confirmationCode: confirmationCode.trim() }),
  );
}

export async function resendSignUpCodeCognito(email: string): Promise<void> {
  await sendToEverySpelling(email, (username) => resendSignUpCode({ username }));
}

export async function signOutCognito(): Promise<void> {
  try {
    await signOut();
  } catch {
    // Ignore sign-out failures
  }
}

/**
 * Ends this person's sessions on every device, and says whether Cognito did.
 * Cognito is asked directly: Amplify's own global sign-out says nothing when it
 * was refused or never got through (2026-12-24). The caller clears what this
 * browser still keeps.
 */
export async function signOutEverywhereCognito(): Promise<boolean> {
  let done = false;
  try {
    const answer = await fetch(`https://cognito-idp.${COGNITO_CONFIG.region}.amazonaws.com/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.GlobalSignOut",
      },
      body: JSON.stringify({ AccessToken: await fetchCognitoAccessToken() }),
    });
    done = answer.ok;
  } catch {
    // No connection, or no session to end the others from.
  }
  // The others stay. This browser's own session can still end.
  if (!done) await signOutCognito();
  return done;
}

/**
 * The same for somebody who is not signed in and has just chosen a password.
 * Cognito ends sessions only from a session, so one is opened here and ends
 * with the rest. Its tokens stay in memory: on a slow connection they came
 * after the page had stopped waiting, and this browser kept them (2026-12-24).
 */
export async function signOutEverywhereAs(
  { email, password, pool }: CognitoSignInParams,
  tooLate: () => boolean,
): Promise<boolean> {
  await shortSession;
  let over = () => {};
  shortSession = new Promise((resolve) => { over = resolve; });
  configureAmplify(pool);
  try {
    const { nextStep } = await signInAnyCase(email, (username) => signIn({ username, password }));
    // By then the person may have signed in on another device, and that session is theirs.
    return nextStep.signInStep === "DONE" && !tooLate() && (await signOutEverywhereCognito());
  } finally {
    await sharedInMemoryStorage.clear();
    shortSession = null;
    // Back to the browser's own storage, for whoever signs in next.
    configureAmplify(activeConfiguredPool ?? pool);
    over();
  }
}

/**
 * Forgot password, step 1: Cognito emails a reset code. Unauthenticated, so it
 * only needs the pool the account lives in.
 */
export async function requestPasswordResetCognito(
  email: string,
  pool: CognitoPoolType,
): Promise<void> {
  configureAmplify(pool);
  await sendToEverySpelling(email, (username) => resetPassword({ username }));
}

/** Forgot password, step 2: the emailed code plus the new password. */
export async function confirmPasswordResetCognito(
  email: string,
  confirmationCode: string,
  newPassword: string,
  pool: CognitoPoolType,
): Promise<void> {
  configureAmplify(pool);
  await confirmAnyCase(email, (username) =>
    confirmResetPassword({ username, confirmationCode: confirmationCode.trim(), newPassword }),
  );
}

/**
 * Change password for the signed-in user. The caller names the pool (it is
 * read from the stored access token), because the Amplify session behind it
 * is only found when Amplify is configured for that pool.
 */
export async function changePasswordCognito(
  oldPassword: string,
  newPassword: string,
  pool: CognitoPoolType,
): Promise<void> {
  configureAmplify(pool);
  await updatePassword({ oldPassword, newPassword });
}

/** Messages for the forgot- and change-password flows, which differ from sign-in's. */
export function formatPasswordError(
  error: unknown,
  flow: "change" | "reset" = "change",
): string {
  const name =
    error && typeof error === "object" ? ((error as { name?: string }).name ?? "") : "";

  switch (name) {
    case "NotAuthorizedException":
      return flow === "change"
        ? "Your current password is incorrect."
        : "The password for this account cannot be reset right now. Please contact Support.";
    case "UserNotFoundException":
      return "No account was found for this email and account type. Please check your selection.";
    case "InvalidPasswordException":
      return "The new password does not meet the requirements.";
    case "CodeMismatchException":
      return "Invalid verification code. Please check and try again.";
    case "ExpiredCodeException":
      return "Verification code has expired. Please request a new code.";
    case "LimitExceededException":
    case "TooManyRequestsException":
    case "TooManyFailedAttemptsException":
      return "Too many attempts. Please wait a moment and try again.";
    case "InvalidParameterException":
      return "A password reset is not available for this account yet. Please contact Support.";
    case "UserNotConfirmedException":
      return "Your account email is not yet confirmed. Please confirm it first.";
    case "NetworkError":
      return "Could not reach the server. Check your connection and try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}

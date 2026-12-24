import {
  COGNITO_CONFIG,
  changePasswordCognito,
  signOutEverywhereAs,
  signOutEverywhereCognito,
  type CognitoPoolType,
} from "@/lib/auth/cognito";
import { clearBrowserAuthStorage, getStoredToken } from "@/lib/auth/token";

/** How long the other devices are waited for before this one leaves anyway. */
const SIGN_OUT_WAIT_MS = 4_000;
/** Portals with a sign-in link of their own. Staff use the plain page. */
const SIGN_IN_AUDIENCES = ["student", "employer", "college"];

/** Which Cognito pool minted the stored access token, from its `iss` claim. */
function storedTokenPool(): CognitoPoolType | null {
  const token = getStoredToken();
  if (!token) return null;
  try {
    const payload = token.split(".")[1];
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")));
    const issuer: unknown = claims?.iss;
    if (typeof issuer !== "string") return null;
    if (issuer.endsWith(`/${COGNITO_CONFIG.candidatePoolId}`)) return "CANDIDATE";
    if (issuer.endsWith(`/${COGNITO_CONFIG.businessPoolId}`)) return "BUSINESS";
  } catch {
    /* fall through */
  }
  return null;
}

/** Pool of the signed-in user; defaults to business for any non-candidate portal. */
export function currentPasswordPool(portalPool: CognitoPoolType): CognitoPoolType {
  return storedTokenPool() ?? portalPool;
}

export async function changeMyPassword(
  oldPassword: string,
  newPassword: string,
  portalPool: CognitoPoolType,
): Promise<void> {
  await changePasswordCognito(oldPassword, newPassword, currentPasswordPool(portalPool));
}

/** Whether every session was ended before the wait was over. It never fails. */
async function endedEverywhere(end: (tooLate: () => boolean) => Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let late = false;
  const ended = await Promise.race([
    end(() => late).catch(() => false),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => { late = true; resolve(false); }, SIGN_OUT_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  return ended;
}

/**
 * Ends every session once a forgotten password is reset (2026-12-24). False
 * when an authenticator is asked for, or Cognito refused or did not answer.
 */
export function signOutAfterPasswordReset(
  account: { email: string; password: string; pool: CognitoPoolType },
): Promise<boolean> {
  return endedEverywhere((tooLate) => signOutEverywhereAs(account, tooLate));
}

/**
 * Ends every session once the password is changed, this one too (2026-12-24):
 * a session already open somewhere else outlives the change. It never fails,
 * because by now the password is the new one, and the address tells the
 * sign-in page whether the other devices are signed out too.
 */
export async function signOutAfterPasswordChange(): Promise<void> {
  const everywhere = await endedEverywhere(signOutEverywhereCognito);
  clearBrowserAuthStorage();

  const portal = window.location.pathname.split("/")[1];
  const audience = SIGN_IN_AUDIENCES.includes(portal) ? `as=${portal}&` : "";
  window.location.replace(`/login?${audience}password=${everywhere ? "changed" : "changed-here"}`);
}

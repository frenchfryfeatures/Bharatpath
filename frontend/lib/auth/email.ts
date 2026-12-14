/**
 * An email address is the same address in any case. The sign-in pools are
 * case-sensitive, and that cannot be changed without replacing them, so every
 * address is sent to them in lower case.
 *
 * An account registered with capitals, before this rule, is only found as it
 * was typed then, so that spelling is tried too.
 */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Lower case first, then as typed where that differs. */
function spellings(typed: string): string[] {
  return [...new Set([normaliseEmail(typed), typed.trim()])];
}

type Attempt<T> = (username: string) => Promise<T>;

async function eachUntilAccepted<T>(typed: string, attempt: Attempt<T>, refusals: string[]): Promise<T> {
  const [lower, asTyped] = spellings(typed);
  const refused = (error: unknown) => refusals.includes((error as { name?: string })?.name ?? "");
  try {
    return await attempt(lower);
  } catch (first) {
    if (!asTyped || !refused(first)) throw first;
    try {
      return await attempt(asTyped);
    } catch (second) {
      throw refused(second) ? first : second;
    }
  }
}

export function signInAnyCase<T>(typed: string, attempt: Attempt<T>): Promise<T> {
  return eachUntilAccepted(typed, attempt, ["NotAuthorizedException", "UserNotFoundException"]);
}

/** For an emailed code. The pool answers a wrong account as it does a wrong code. */
export function confirmAnyCase<T>(typed: string, attempt: Attempt<T>): Promise<T> {
  return eachUntilAccepted(typed, attempt, [
    "CodeMismatchException",
    "ExpiredCodeException",
    "NotAuthorizedException",
    "UserNotFoundException",
  ]);
}

/**
 * Asking for a code. The pool does not say whether an account exists, so every
 * spelling is asked for; it fails only if none was accepted.
 */
export async function sendToEverySpelling(typed: string, send: Attempt<unknown>): Promise<void> {
  const results = await Promise.allSettled(spellings(typed).map((username) => send(username)));
  if (results.every((result) => result.status === "rejected")) {
    throw (results[0] as PromiseRejectedResult).reason;
  }
}

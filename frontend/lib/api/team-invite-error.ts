import { getApiErrorCode, getApiErrorMessage, getApiErrorStatus } from "./error-message";

const NOT_ADDED =
  "We could not add this address to your team. Check the spelling, or use a different email address.";

/**
 * What to say when somebody cannot be added to a team (2026-12-24). Every
 * conflict about the address gets one sentence, so nobody can use this form to
 * learn who already has an account. Everything else speaks for itself.
 */
export function teamInviteError(error: unknown): string {
  if (getApiErrorCode(error) === "identity_already_a_member") {
    return "This person is already in your team.";
  }
  if (getApiErrorStatus(error) === 409) return NOT_ADDED;
  return getApiErrorMessage(error, NOT_ADDED);
}

import { getApiErrorMessage, getApiErrorStatus } from "@/lib/api/error-message";

/** A server that answered says what is wrong; `notReached` is for one that did not. */
export const serverSaid = (error: unknown, notReached: string): string =>
  getApiErrorStatus(error) ? getApiErrorMessage(error, notReached) : notReached;

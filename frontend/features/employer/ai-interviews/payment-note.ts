/*
 * The bank's page replaces ours, so which payment to ask about on the way back
 * is kept in the browser, per job. Losing it costs a message, never a seat: the
 * server gives the seats whether or not anybody comes back.
 */
const key = (jobId: string) => `bharatpath.ai-interview.payment.${jobId}`;

export function rememberPayment(jobId: string, paymentId: string): void {
  try {
    window.localStorage.setItem(key(jobId), paymentId);
  } catch {
    // Storage is full or switched off.
  }
}

export function recallPayment(jobId: string): string | null {
  try {
    return window.localStorage.getItem(key(jobId));
  } catch {
    return null;
  }
}

export function forgetPayment(jobId: string): void {
  try {
    window.localStorage.removeItem(key(jobId));
  } catch {
    // Nothing to forget.
  }
}

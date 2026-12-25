/** Typed, but Apply was never pressed. Paying now would charge the full price
 * to somebody who believes their code is on. */
export function codeNotApplied(typed: string, applied: string | null): boolean {
  return !applied && typed.trim().length > 0;
}

export const APPLY_CODE_FIRST =
  'Tap Apply to use your discount code, or clear the box to pay without it.';

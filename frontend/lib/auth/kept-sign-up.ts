/**
 * What was typed on Create account, until the account has it: a closed tab or
 * a sign-in in a new one used to lose the name and the phone number. Never the
 * password. Signing out clears it (`clearBrowserAuthStorage`, by "bharatpath").
 */
export interface SignUpTyped {
  email: string;
  fullName: string;
  phone: string;
}

const KEY = "bharatpath_sign_up";
/** Only for a browser that keeps nothing: lasts as long as the page. */
let held: SignUpTyped | null = null;

const plain = (email: string | null | undefined) => (email ?? "").trim().toLowerCase();

export function keepSignUp({ email, fullName, phone }: SignUpTyped): void {
  const typed = { email: plain(email), fullName, phone };
  clearSignUp();
  try {
    window.localStorage.setItem(KEY, JSON.stringify(typed));
  } catch {
    held = typed;
  }
}

/** What this person typed. Anyone else's is deleted: this may be a shared computer. */
export function claimSignUp(email: string | null | undefined): SignUpTyped | null {
  const typed = kept();
  if (!typed) return null;
  if (typed.email === plain(email)) return typed;
  clearSignUp();
  return null;
}

export function clearSignUp(): void {
  held = null;
  try {
    window.localStorage.removeItem(KEY);
  } catch { /* Nothing was kept there. */ }
}

function kept(): SignUpTyped | null {
  if (held) return held;
  try {
    const typed = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Partial<SignUpTyped> | null;
    return typed?.email ? { email: typed.email, fullName: typed.fullName ?? "", phone: typed.phone ?? "" } : null;
  } catch {
    return null;
  }
}

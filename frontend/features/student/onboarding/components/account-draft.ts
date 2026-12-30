/**
 * What is typed on Create your account before it is sent, so that a reload or
 * a look at another page does not empty the form. This tab only, and never the
 * password. Once the account is made, `lib/auth/kept-sign-up` holds them.
 */
export interface AccountDraft {
  fullName: string;
  email: string;
  phone: string;
}

const KEY = "bharatpath:signup:account-draft:v2";
const EMPTY: AccountDraft = { fullName: "", email: "", phone: "" };
let memory: AccountDraft | undefined;

const text = (value: unknown) => (typeof value === "string" ? value : "");

export function readAccountDraft(): AccountDraft {
  if (memory) return memory;
  if (typeof window === "undefined") return EMPTY;
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<AccountDraft> | null;
    return { fullName: text(value?.fullName), email: text(value?.email), phone: text(value?.phone) };
  } catch { return EMPTY; }
}

export function writeAccountDraft({ fullName, email, phone }: AccountDraft) {
  memory = { fullName, email, phone };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(memory));
  } catch { /* The copy in memory still works if storage is disabled. */ }
}

export function clearAccountDraft() {
  memory = undefined;
  try { sessionStorage.removeItem(KEY); } catch { /* Storage can be disabled. */ }
}

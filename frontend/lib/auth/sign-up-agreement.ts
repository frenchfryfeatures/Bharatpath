// The box ticked at sign-up, kept until there is an account to record it against.
// The first signed-in request sends it, and the server keeps who, when and which words.
import { backendBaseUrl } from "./backend-auth";

/** Names the words beside the box. The server holds them under this name. */
export const SIGN_UP_AGREEMENT = "2026-12-29";

const key = (email: string) => `bharatpath:signup:agreement:${email.trim().toLowerCase()}`;

export function rememberAgreement(email: string): void {
  const ticked = { version: SIGN_UP_AGREEMENT, ticked_at: new Date().toISOString() };
  try {
    localStorage.setItem(key(email), JSON.stringify(ticked));
  } catch {
    // No browser storage: there is nothing to send later.
  }
}

/** Never fails a sign-in: what cannot be sent now is kept for the next one. */
export async function sendAgreement(token: string, email: string): Promise<void> {
  try {
    const ticked = JSON.parse(localStorage.getItem(key(email)) ?? "null");
    if (!ticked) return;
    const response = await fetch(`${backendBaseUrl()}/auth/sign-up-agreement`, {
      method: "POST",
      keepalive: true,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...ticked, surface: "WEB" }),
    });
    if (response.ok) localStorage.removeItem(key(email));
  } catch {
    // Kept.
  }
}

/**
 * The email somebody typed on one page, for the sign-in page it sends them to.
 * Held in memory and given out once: never in the address, where the browser's
 * history and our logs would keep it.
 */
let handed = "";

export function handSignInEmail(email: string): void {
  handed = email.trim();
}

export function takeSignInEmail(): string {
  const email = handed;
  handed = "";
  return email;
}

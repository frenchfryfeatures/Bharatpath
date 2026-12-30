const NAMES = new Intl.DisplayNames(["en-IN"], { type: "language", fallback: "code" });

/** `en` → English. Null when there is none; a code nobody knows is shown as it is. */
export function languageName(code: string | null | undefined): string | null {
  if (!code) return null;
  try {
    return NAMES.of(code) ?? code;
  } catch {
    return code;
  }
}

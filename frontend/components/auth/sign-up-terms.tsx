import Link from "next/link";

const LINK = "font-semibold text-[#0A1931] underline underline-offset-2";

/**
 * Beside every "create account" button: what joining agrees to, and where to
 * read it. New tabs, so a half-filled form is still there afterwards.
 */
export function SignUpTerms({ className = "" }: Readonly<{ className?: string }>) {
  return (
    <p className={`m-0 text-[12px] leading-[18px] text-[#5F6B80] ${className}`}>
      By creating an account you agree to our{" "}
      <Link href="/terms" target="_blank" className={LINK}>Terms of use</Link>. Our{" "}
      <Link href="/privacy" target="_blank" className={LINK}>Privacy page</Link>{" "}
      says what we collect and who sees it.
    </p>
  );
}

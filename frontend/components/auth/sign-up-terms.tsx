import Link from "next/link";

const LINK = "font-semibold text-[#0A1931] underline underline-offset-2";

/**
 * Beside every "create account" button: what joining agrees to, and where to
 * read it. New tabs, so a half-filled form is still there afterwards.
 */
export function SignUpTerms({ className = "" }: Readonly<{ className?: string }>) {
  return (
    <p className={`m-0 text-[12px] leading-[18px] text-[#5F6B80] ${className}`}>
      By creating an account, you agree to BharatPath&apos;s{" "}
      <Link href="/terms" target="_blank" className={LINK}>Terms of use</Link> and{" "}
      <Link href="/privacy" target="_blank" className={LINK}>Privacy Policy</Link>.
    </p>
  );
}

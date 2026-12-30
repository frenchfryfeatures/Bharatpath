import Link from "next/link";

const LINK = "font-semibold text-[#0A1931] underline underline-offset-2";

interface SignUpTermsProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Shown under the box when somebody presses the button without ticking it. */
  error?: string;
  /** Employers and colleges have no resume or interview of their own to send. */
  business?: boolean;
  className?: string;
}

/**
 * The box above every "create account" button: what joining agrees to, AI
 * companies included, and where to read it. Nobody makes an account without
 * ticking it. New tabs, so a half-filled form is still there afterwards.
 */
export function SignUpTerms({ checked, onChange, error, business = false, className = "" }: Readonly<SignUpTermsProps>) {
  return (
    <div className={className}>
      <div className="flex items-start gap-3">
        <input
          id="signup-terms"
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "signup-terms-error" : undefined}
          className="mt-0.5 size-5 shrink-0 cursor-pointer accent-[#5F4DB2]"
        />
        <label htmlFor="signup-terms" className="cursor-pointer text-left text-[12px] leading-[18px] text-[#5F6B80]">
          I have read and agree to the{" "}
          <Link href="/terms" target="_blank" className={LINK}>Terms of use</Link> and{" "}
          <Link href="/privacy" target="_blank" className={LINK}>Privacy Policy</Link>
          {business
            ? ", including BharatPath’s use of AI companies (OpenAI, outside India, and Sarvam AI) to run its features."
            : ", and I allow BharatPath to share my resume, profile, messages and interview recordings with AI companies (OpenAI, outside India, and Sarvam AI) to run its features."}
        </label>
      </div>
      {error && (
        <p id="signup-terms-error" role="alert" className="m-0 mt-1.5 pl-8 text-left text-[12px] leading-[18px] font-medium text-[#A33A2B]">
          {error}
        </p>
      )}
    </div>
  );
}

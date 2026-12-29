import Link from "next/link";

const LEGAL_LINK = "underline underline-offset-2 hover:text-[#0A1931]";

/** Under the slides on a phone, where the form is the next page. */
export function WelcomePanel({ onCreate }: Readonly<{ onCreate: () => void }>) {
  return (
    <div className="flex flex-col items-center rounded-t-[28px] bg-white px-6 pt-6 pb-[max(20px,env(safe-area-inset-bottom))]">
      <div className="flex w-full max-w-[480px] flex-col">
        <button
          type="button"
          onClick={onCreate}
          className="min-h-14 cursor-pointer rounded-full bg-[#5F4DB2] px-5 text-[16px] font-semibold text-white transition hover:bg-[#4A3E8F] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]"
        >
          Create Account
        </button>
        <Link href="/login?as=student" className="mt-1 grid min-h-12 place-items-center rounded-full text-[14px] font-medium text-[#3A4761]">
          <span>Have an account? <span className="font-semibold text-[#0A1931] underline underline-offset-2">Sign In</span></span>
        </Link>
        <p className="m-0 text-center text-[12px] leading-[18px] text-[#5F6B80]">
          By continuing, you agree to our{" "}
          <Link href="/terms" className={LEGAL_LINK}>Terms</Link> and{" "}
          <Link href="/privacy" className={`${LEGAL_LINK} whitespace-nowrap`}>Privacy Policy</Link>.
        </p>
      </div>
    </div>
  );
}

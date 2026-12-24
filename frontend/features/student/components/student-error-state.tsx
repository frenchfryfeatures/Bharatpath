"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { AlertCircle, LockKeyhole } from "lucide-react";

import { getApiErrorMessage, getApiErrorStatus } from "@/lib/api/error-message";

export interface StudentErrorStateProps {
  /** The raw error from RTK Query / a thrown request. Ignored if `message` is set. */
  error?: unknown;
  message?: string;
  /** Copy used when `error` has nothing more specific to say. */
  fallback?: string;
  /** Heading for the `block` variant, e.g. "Jobs unavailable". */
  title?: string;
  /**
   * `block`  - a page or section that failed to load (default).
   * `inline` - a failed action, shown under the button that caused it.
   */
  variant?: "block" | "inline";
  icon?: ReactNode;
  onRetry?: () => void;
  action?: ReactNode;
  className?: string;
}

/**
 * Not a failure: the plan has ended, or was never bought, and trying again
 * cannot help. The way on is the plans page. The app says the same words.
 */
function MembershipNeeded({
  variant,
  className,
}: Readonly<Required<Pick<StudentErrorStateProps, "variant" | "className">>>) {
  const plans = (look: string) => (
    <Link href="/student/subscription" className={look}>
      See membership plans
    </Link>
  );

  if (variant === "inline") {
    return (
      <div
        role="status"
        className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[16px] border border-[#DDD6F1] bg-[#F1EAF7] px-4 py-3 text-[14px] leading-5 text-[#3A4761] ${className}`}
      >
        <span>Your membership is not active.</span>
        {plans("font-semibold text-[#5F4DB2] underline underline-offset-2 hover:text-[#4A3E8F]")}
      </div>
    );
  }

  return (
    <div
      role="status"
      className={`flex flex-col items-center gap-3 rounded-[20px] border border-[#DDD6F1] bg-[#F1EAF7] px-6 py-10 text-center ${className}`}
    >
      <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-[#5F4DB2]">
        <LockKeyhole size={22} aria-hidden="true" />
      </span>
      <span className="text-[16px] font-bold tracking-[-0.02em] text-[#0A1931]">
        Your membership is not active
      </span>
      <span className="max-w-[320px] text-[13px] leading-[19px] text-[#3A4761]">
        You need an active membership to use this.
      </span>
      {plans(
        "mt-1 rounded-full bg-[#5F4DB2] px-5 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#4A3E8F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/30",
      )}
    </div>
  );
}

/**
 * The one error surface for the candidate portal. It uses the candidate
 * palette (cream, navy, violet, the brick red `#993A22`), pill buttons and
 * soft 16–20px radii rather than the employer/admin banner, so a failure
 * reads as part of the same app. Every API failure shown to a candidate
 * should render through it.
 */
export function StudentErrorState({
  error,
  message,
  fallback,
  title,
  variant = "block",
  icon,
  onRetry,
  action,
  className = "",
}: Readonly<StudentErrorStateProps>) {
  if (getApiErrorStatus(error) === 402) {
    return <MembershipNeeded variant={variant} className={className} />;
  }

  const text = message ?? getApiErrorMessage(error, fallback);

  if (variant === "inline") {
    return (
      <div
        role="alert"
        className={`flex items-start gap-2.5 rounded-[16px] border border-[#EBC7BA] bg-[#F8E6E0] px-4 py-3 text-[14px] leading-5 text-[#993A22] ${className}`}
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span>{text}</span>
          {action}
        </div>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 cursor-pointer font-semibold underline underline-offset-2 hover:text-[#7A2E1A]"
          >
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={`flex flex-col items-center gap-3 rounded-[20px] border border-[#EBC7BA] bg-[#F8E6E0] px-6 py-10 text-center ${className}`}
    >
      <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-[#993A22]">
        {icon ?? <AlertCircle size={22} aria-hidden="true" />}
      </span>
      {title ? (
        <span className="text-[16px] font-bold tracking-[-0.02em] text-[#993A22]">{title}</span>
      ) : null}
      <span className="max-w-[320px] text-[13px] leading-[19px] text-[#3A4761]">{text}</span>
      {onRetry || action ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="cursor-pointer rounded-full border border-[#DDD6C7] bg-white px-5 py-2.5 text-[13px] font-semibold text-[#0A1931] transition-colors hover:bg-[#F7F4EC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/30"
            >
              Try again
            </button>
          ) : null}
          {action}
        </div>
      ) : null}
    </div>
  );
}

"use client";
import { BrandWordmark } from "@/components/common/brand-wordmark";


import Link from "next/link";
import { BrandIcon } from "@/components/common/brand-icon";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import {
  AlertCircle,
  BriefcaseBusiness,
  CheckCircle2,
  FileUp,
  GraduationCap,
  Loader2,
  Lock,
  LogOut,
  Sparkles,
} from "lucide-react";

import { COUNTED_STEPS, type CountedStep } from "../constants";

/*
 * The candidate sign-up visual language, lifted from the mobile design
 * (cream page, navy ink, violet pill buttons, 20px cards) and laid out for a
 * laptop: a static context panel on the left and a scrolling step on the right.
 */

/* -------------------------------------------------------------------------
 * Page frame
 * ---------------------------------------------------------------------- */
export type SignupPhase =
  | "start"
  | "subscription"
  | "resume"
  | "review"
  | "score"
  | "employment"
  | "education"
  | "preferences"
  /** Every step is done; the aside shows them all as complete. */
  | "finish";

interface SignupFrameProps {
  children: ReactNode;
  /** Which of the three journey phases the aside highlights. */
  phase?: SignupPhase;
  /** Replace the default aside (the welcome screen shows its hero there). */
  aside?: ReactNode;
  signedIn?: boolean;
  onSignOut?: () => void;
  conversationMode?: boolean;
}

export function SignupFrame({
  children,
  phase = "start",
  aside,
  signedIn = false,
  onSignOut,
  conversationMode = false,
}: Readonly<SignupFrameProps>) {
  return (
    <div className={`${conversationMode ? "h-dvh overflow-hidden" : "min-h-screen"} bg-[#FFFCF7] text-[#0A1931]`}>
      <header className="sticky top-0 z-30 shrink-0 border-b border-[#F0EBDF] bg-[#FFFCF7]/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-4"><div className={signedIn ? "hidden sm:block" : ""}><Wordmark /></div>{signedIn && <span className="text-[16px] font-semibold text-[#0A1931]">Complete your Profile</span>}</div>
          {signedIn ? (
            onSignOut ? (
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="cursor-pointer rounded-full border border-[#DDD6C7] bg-white px-4 py-2 text-[13px] font-semibold text-[#0A1931] transition hover:bg-[#F7F4EC]"
              >
                <LogOut size={20} aria-hidden="true" />
              </button>
            ) : null
          ) : (
            <p className="text-[13px] text-[#5F6B80]">
              Have an account?{" "}
              <Link
                href="/login"
                className="font-semibold text-[#5F4DB2] hover:text-[#4A3E8F]"
              >
                Sign in
              </Link>
            </p>
          )}
        </div>
      </header>

      <main className={`mx-auto grid w-full max-w-6xl gap-10 px-5 sm:px-8 lg:grid-cols-[380px_minmax(0,1fr)] lg:gap-14 ${conversationMode ? "h-[calc(100dvh-4rem)] min-h-0 overflow-hidden" : ""}`}>
        <aside className={`hidden lg:block ${conversationMode ? "min-h-0 overflow-y-auto py-6" : "sticky top-16 self-start py-8"}`}>
          {aside ?? <JourneyAside phase={phase} />}
        </aside>
        <section aria-label="Student signup form" className={`min-w-0 ${conversationMode ? "flex min-h-0 flex-col overflow-hidden py-6" : "py-8"}`}>
          <div className={`mx-auto w-full ${phase === "start" ? "max-w-[660px]" : "max-w-[600px]"} lg:mx-0 ${conversationMode ? "flex h-full min-h-0 flex-col" : ""}`}>{children}</div>
        </section>
      </main>
    </div>
  );
}

export function Wordmark() {
  return (
    <Link
      href="/signup/student"
      className="flex items-center gap-2"
      aria-label="BharatPath"
    >
      <BrandIcon className="h-8 w-8" />
      <span className="text-[20px] font-extrabold tracking-[-0.03em] text-[#05255C]">
        <BrandWordmark />
      </span>
    </Link>
  );
}

const JOURNEY: ReadonlyArray<{
  phase: SignupPhase;
  title: string;
  body: string;
  icon: ReactNode;
}> = [
  {
    phase: "start",
    title: "Basic details",
    body: "Start with your resume. Review your contact details and verify your account.",
    icon: <FileUp className="h-4 w-4" aria-hidden="true" />,
  },
  {
    phase: "employment",
    title: "Employment details",
    body: "Review your experience and current role. Freshers can skip employment history.",
    icon: <BriefcaseBusiness className="h-4 w-4" aria-hidden="true" />,
  },
  {
    phase: "education",
    title: "Education details",
    body: "Confirm your qualification, course, institution and study years.",
    icon: <GraduationCap className="h-4 w-4" aria-hidden="true" />,
  },
  {
    phase: "preferences",
    title: "Headline and preferences",
    body: "Add your career headline, preferred locations, salary and gender.",
    icon: <Sparkles className="h-4 w-4" aria-hidden="true" />,
  },
];

const PHASE_ORDER: SignupPhase[] = [
  "start",
  "employment",
  "education",
  "preferences",
  "subscription",
  "score",
];

function JourneyAside({ phase }: { phase: SignupPhase }) {
  const current =
    phase === "finish"
      ? PHASE_ORDER.length
      : PHASE_ORDER.indexOf(phase === "resume" || phase === "review" ? "start" : phase);

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-[24px] bg-[#5E4DB2] p-6 text-white">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#E0DBF4]">
          Your path
        </p>
        <p className="mt-2 text-[22px] font-bold leading-[28px] tracking-[-0.02em]">
          From your resume to your career profile.
        </p>
        <ol className="mt-5 flex flex-col gap-3">
          {JOURNEY.map((item) => {
            const index = PHASE_ORDER.indexOf(item.phase);
            const done = index < current;
            const active = index === current;

            return (
              <li
                key={item.phase}
                className={`flex gap-3 rounded-[16px] p-3 transition ${
                  active ? "bg-white/15" : ""
                }`}
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                    done
                      ? "bg-[#E6F1EA] text-[#1F6B45]"
                      : active
                        ? "bg-[#FFFCF7] text-[#5F4DB2]"
                        : "bg-white/15 text-[#E0DBF4]"
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    item.icon
                  )}
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-[15px] font-semibold leading-5">
                    {item.title}
                  </span>
                  <span className="text-[13px] leading-[18px] text-[#E0DBF4]">
                    {item.body}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------
 * Trust panel - what happens to what the candidate gives us.
 * ---------------------------------------------------------------------- */
const PROMISES = [
  "Nothing is scored until you confirm what we read.",
  "Verified employers can see your CV and contact details when they open your profile. You can see who did under Profile views.",
  "We never ask your age or date of birth.",
] as const;

export function TrustAside() {
  return (
    <div className="flex flex-col gap-4 rounded-[24px] border border-[#E7E0D4] bg-white p-6">
      <p className="m-0 text-[11px] font-bold uppercase tracking-[0.14em] text-[#5F6B80]">
        Our promise
      </p>
      <p className="m-0 text-[20px] font-bold leading-[26px] tracking-[-0.02em] text-[#0A1931]">
        Your resume stays yours.
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {PROMISES.map((promise) => (
          <li
            key={promise}
            className="flex items-start gap-2.5 text-[14px] leading-5 text-[#3A4761]"
          >
            <span className="mt-0.5">
              <DoneDot />
            </span>
            {promise}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* -------------------------------------------------------------------------
 * Step header - "STEP n OF N", segmented bar, title
 * ---------------------------------------------------------------------- */
interface StepHeaderProps {
  step?: CountedStep | "location" | "subscription" | "intake";
  title: ReactNode;
  subtitle?: ReactNode;
  badge?: ReactNode;
}

export function StepHeader({
  step,
  title,
  subtitle,
  badge,
}: Readonly<StepHeaderProps>) {
  const countedStep =
    step === "intake" || step === "location"
      ? "account"
      : step === "subscription"
        ? undefined
        : step;
  const index = countedStep ? COUNTED_STEPS.indexOf(countedStep) : -1;

  return (
    <div className="flex flex-col gap-2">
      {index >= 0 && (
        <>
          <span className="text-[11px] font-bold uppercase leading-3 tracking-[0.12em] text-[#5F6B80]">
            Step {index + 1} of {COUNTED_STEPS.length}
          </span>
          <div className="flex gap-1.5" aria-hidden="true">
            {COUNTED_STEPS.map((item, position) => (
              <div
                key={item}
                className={`h-1 flex-1 rounded-full ${
                  position <= index ? "bg-[#5F4DB2]" : "bg-[#E7E0D4]"
                }`}
              />
            ))}
          </div>
        </>
      )}
      <div className={`flex flex-col ${index >= 0 ? "mt-1" : ""}`}>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="m-0 text-[28px] font-semibold leading-8 tracking-[-0.025em] text-[#0A1931] sm:text-[30px] sm:leading-[34px]">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && (
          <p className="m-0 mt-1 text-[15px] leading-[22px] text-[#3A4761]">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------
 * Buttons
 * ---------------------------------------------------------------------- */
type PillVariant = "primary" | "secondary" | "outline" | "ghost";

interface PillButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PillVariant;
  /** `compact` is 48px tall: the one under a form. */
  size?: "regular" | "compact";
  isLoading?: boolean;
}

/** The resume screens' secondary button: a purple outline, no shadow, that
 *  fills when hovered or pressed. Add the shape and size where it is used. */
export const OUTLINE_BUTTON =
  "cursor-pointer border border-[#CFC3EE] bg-white text-[#5F4DB2] transition-colors enabled:hover:border-[#5F4DB2] enabled:hover:bg-[#5F4DB2] enabled:hover:text-white enabled:active:border-[#4A3E8F] enabled:active:bg-[#4A3E8F] enabled:active:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2] focus-visible:ring-offset-2 disabled:opacity-50";

const PILL_VARIANTS: Record<PillVariant, string> = {
  primary: "border-0 bg-[#5F4DB2] text-white hover:bg-[#4A3E8F]",
  secondary:
    "border border-[#DDD6C7] bg-white text-[#0A1931] hover:bg-[#F7F4EC]",
  outline: OUTLINE_BUTTON,
  ghost: "border-0 bg-transparent text-[#3A4761] hover:text-[#0A1931]",
};

export const PillButton = forwardRef<HTMLButtonElement, PillButtonProps>(
  (
    {
      variant = "primary",
      size = "regular",
      isLoading = false,
      disabled,
      className = "",
      children,
      type = "button",
      ...props
    },
    ref,
  ) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-full px-5 ${size === "compact" ? "min-h-12 py-3" : "py-4"} text-[16px] font-semibold leading-5 transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${
        variant === "ghost" ? "py-2.5 text-[14px] font-medium" : ""
      } ${PILL_VARIANTS[variant]} ${className}`}
      {...props}
    >
      {isLoading && (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      )}
      {children}
    </button>
  ),
);

PillButton.displayName = "PillButton";

/* -------------------------------------------------------------------------
 * Form fields
 * ---------------------------------------------------------------------- */
/**
 * The one box every student form is filled in with: 44px tall. Its words stay 16px on
 * a phone, because an iPhone zooms the page into any box with smaller ones.
 * A box for a long answer adds `min-h-24`.
 */
export const fieldClass =
  "w-full min-h-11 rounded-[10px] border-[1.5px] bg-white px-3.5 py-2 text-[16px] sm:text-[15px] font-medium leading-6 text-[#0A1931] outline-none transition placeholder:font-normal placeholder:text-[#9AA1AE] focus:border-[#0A1931] disabled:bg-[#F7F4EC]";

/** The same box for an `AppSelect`, given as its `className`. */
export const selectFieldClass =
  "[&>button]:h-11 [&>button]:rounded-[10px] [&>button]:border-[1.5px] [&>button]:px-3.5 [&>button>span]:text-[16px] sm:[&>button>span]:text-[15px] [&>button>span]:font-medium";

export function fieldBorder(invalid: boolean): string {
  return invalid ? "border-[#993A22]" : "border-[#E7E0D4]";
}

interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  loading?: boolean;
  labelMode?: "visible" | "hidden" | "group";
  /** The app's own label: 14px. */
  size?: "regular" | "compact";
  children: ReactNode;
}

export function Field({
  id,
  label,
  hint,
  error,
  loading = false,
  labelMode = "visible",
  size = "regular",
  children,
}: Readonly<FieldProps>) {
  const labelClass = size === "compact" ? "text-[14px] font-medium leading-5 text-[#0A1931]" : "text-[13px] font-semibold text-[#0A1931]";
  return (
    <div className="flex flex-col gap-1.5" data-field-invalid={Boolean(error) || undefined}>
      {labelMode === "group" ? (
        <span id={`${id}-label`} className={labelClass}>{label}</span>
      ) : (
        <label htmlFor={id} className={labelMode === "hidden" ? "sr-only" : labelClass}>
          {label}
        </label>
      )}
      <div className="relative" aria-busy={loading || undefined}>
        <div className={loading ? "invisible" : undefined} inert={loading || undefined}>{children}</div>
        {loading && <div role="status" aria-label={`Reading ${label} from resume`} className="absolute inset-0 min-h-11 animate-pulse rounded-[10px] bg-[#EDE8E1]" />}
      </div>
      {error ? (
        <p
          id={`${id}-error`}
          className="m-0 text-[12px] font-medium text-[#993A22]"
        >
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="m-0 text-[12px] text-[#5F6B80]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------
 * Notes
 * ---------------------------------------------------------------------- */
export function LockNote({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-center justify-center gap-1.5 text-center text-[12px] leading-4 text-[#5F6B80]">
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

export function ErrorNote({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-[16px] border border-[#EBC7BA] bg-[#F8E6E0] px-4 py-3 text-[14px] leading-5 text-[#993A22]"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span>{children}</span>
        {action}
      </div>
    </div>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[20px] border border-[#E7E0D4] bg-white ${className}`}
    >
      {children}
    </div>
  );
}

export function Eyebrow({
  children,
  icon,
}: {
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <span className="flex items-center gap-2 text-[11px] font-bold uppercase leading-3 tracking-[0.1em] text-[#5F6B80]">
      {icon}
      {children}
    </span>
  );
}

/** A green tick in a 14px circle, as the design marks a finished item. */
export function DoneDot() {
  return (
    <span className="inline-grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full bg-[#1F6B45]">
      <svg viewBox="0 0 12 12" className="h-2 w-2" aria-hidden="true">
        <path
          d="M2.5 6.2 5 8.5l4.5-5"
          fill="none"
          stroke="#E6F1EA"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

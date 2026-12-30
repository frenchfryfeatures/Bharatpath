"use client";
import { BrandWordmark } from "@/components/common/brand-wordmark";


import Link from "next/link";
import { BrandIcon } from "@/components/common/brand-icon";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileUp,
  Loader2,
  LogOut,
  UserRound,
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
interface SignupFrameProps {
  children: ReactNode;
  /** The step "Your path" shows. Without one there is no path: those pages come after the steps. */
  step?: CountedStep;
  /** "Step 2 of 4" over the page. Not where a page counts screens of its own. */
  counted?: boolean;
  /** Nobody is signed in yet: the way to sign in, in place of Log out. */
  signIn?: boolean;
  /** All the room there is, for a page that is laid out in columns of its own. */
  wide?: boolean;
  /** Under the path. */
  aside?: ReactNode;
  /** Not for a member who came from Home to add a resume: they have Back instead. */
  onSignOut?: () => void;
}

/** Around every page of sign-up: "Your path" on the left of a wide screen, the page on the right. */
export function SignupFrame({ children, step, counted = true, signIn = false, wide = false, aside, onSignOut }: Readonly<SignupFrameProps>) {
  return (
    <div className="min-h-dvh bg-[#FFFCF7] text-[#0A1931]">
      <header className={`sticky top-0 z-30 border-b border-[#F0EBDF] bg-[#FFFCF7]/90 backdrop-blur ${signIn ? "max-lg:hidden" : ""}`}>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-4">
            <Wordmark />
            {!signIn && <span className="truncate text-[15px] font-semibold text-[#3A4761] max-sm:hidden">Create your profile</span>}
          </div>
          {signIn && (
            <p className="shrink-0 text-[14px] text-[#5F6B80]">
              Have an account?{" "}
              <Link href="/login?as=student" className="font-semibold text-[#5F4DB2] hover:text-[#4A3E8F]">Sign in</Link>
            </p>
          )}
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Log out"
              title="Log out"
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full border border-[#DDD6C7] bg-white text-[#0A1931] transition hover:bg-[#F7F4EC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]"
            >
              <LogOut size={18} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <main className={`mx-auto w-full max-w-6xl px-4 sm:px-8 ${step ? "lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:gap-14" : ""}`}>
        {step && (
          <aside className="sticky top-16 hidden max-h-[calc(100dvh-4rem)] flex-col gap-4 self-start overflow-y-auto no-scrollbar py-8 lg:flex">
            <JourneyAside step={step} />
            {aside}
          </aside>
        )}
        {/* On a phone the form has a bar of its own on top, with the way back in it. */}
        <div className={`min-w-0 ${signIn ? "max-lg:pb-10 lg:py-8" : "py-6 sm:py-8"} ${wide ? "" : `mx-auto w-full ${signIn ? "max-w-[520px]" : "max-w-[640px]"}`} ${step ? "lg:mx-0 lg:max-w-none" : ""}`}>
          {step && counted && <StepBar step={step} className="mb-3 max-lg:hidden" />}
          {children}
        </div>
      </main>
    </div>
  );
}

export function Wordmark() {
  return (
    <Link
      href="/signup/student"
      className="flex shrink-0 items-center gap-2"
      aria-label="BharatPath"
    >
      <BrandIcon className="h-8 w-8" />
      <span className="text-[20px] font-extrabold tracking-[-0.03em] text-[#05255C]">
        <BrandWordmark />
      </span>
    </Link>
  );
}

const JOURNEY: Readonly<Record<CountedStep, { title: string; body: string; icon: ReactNode }>> = {
  account: {
    title: "Account",
    body: "Your name, email and mobile number.",
    icon: <UserRound className="h-4 w-4" aria-hidden="true" />,
  },
  resume: {
    title: "Resume",
    body: "Upload the one you have, or build one here.",
    icon: <FileUp className="h-4 w-4" aria-hidden="true" />,
  },
  check: {
    title: "Check",
    body: "See what we read, and correct it.",
    icon: <ClipboardCheck className="h-4 w-4" aria-hidden="true" />,
  },
  payment: {
    title: "Payment",
    body: "Choose a plan, or use your college’s code.",
    icon: <CreditCard className="h-4 w-4" aria-hidden="true" />,
  },
};

function JourneyAside({ step }: Readonly<{ step: CountedStep }>) {
  const current = COUNTED_STEPS.indexOf(step);
  return (
    <div className="rounded-[24px] bg-[#5E4DB2] p-6 text-white">
      <p className="text-[11px] font-bold uppercase leading-4 tracking-[0.14em] text-[#E0DBF4]">Your path</p>
      <p className="mt-2 text-[22px] font-bold leading-[28px] tracking-[-0.02em]">From your resume to your career profile.</p>
      <ol className="mt-5 flex list-none flex-col gap-3 p-0">
        {COUNTED_STEPS.map((key, index) => {
          const { title, body, icon } = JOURNEY[key];
          const done = index < current;
          const active = index === current;
          return (
            <li key={key} aria-current={active ? "step" : undefined} className={`flex gap-3 rounded-[16px] p-3 ${active ? "bg-white/15" : ""}`}>
              <span
                className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                  done ? "bg-[#E6F1EA] text-[#1F6B45]" : active ? "bg-[#FFFCF7] text-[#5F4DB2]" : "bg-white/15 text-[#E0DBF4]"
                }`}
              >
                {done ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : icon}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold leading-5">{title}{done && <span className="sr-only">, done</span>}</span>
                <span className="text-[13px] leading-[18px] text-[#E0DBF4]">{body}</span>
              </span>
            </li>
          );
        })}
      </ol>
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
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#5F6B80]">
        Our promise
      </p>
      <p className="text-[20px] font-bold leading-[26px] tracking-[-0.02em] text-[#0A1931]">
        Your resume stays yours.
      </p>
      <ul className="flex list-none flex-col gap-3 p-0">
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

/** Where they are in the four steps. */
function StepBar({ step, className = "" }: Readonly<{ step: CountedStep; className?: string }>) {
  const index = COUNTED_STEPS.indexOf(step);
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <span className="text-[11px] font-bold uppercase leading-3 tracking-[0.12em] text-[#5F6B80]">
        Step {index + 1} of {COUNTED_STEPS.length}
      </span>
      <div className="flex gap-1.5" aria-hidden="true">
        {COUNTED_STEPS.map((item, position) => (
          <div key={item} className={`h-1 flex-1 rounded-full ${position <= index ? "bg-[#5F4DB2]" : "bg-[#E7E0D4]"}`} />
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------
 * Step header - title, and on a phone the step bar, which the frame draws on a
 * wide screen
 * ---------------------------------------------------------------------- */
interface StepHeaderProps {
  step?: CountedStep;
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
  return (
    <div className="flex flex-col gap-2">
      {step && <StepBar step={step} className="mb-1 lg:hidden" />}
      <div className="flex flex-col">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[28px] font-semibold leading-8 tracking-[-0.025em] text-[#0A1931] sm:text-[30px] sm:leading-[34px]">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && (
          <p className="mt-1 text-[15px] leading-[22px] text-[#3A4761]">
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
          className="text-[12px] font-medium text-[#993A22]"
        >
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[12px] text-[#5F6B80]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------
 * Notes
 * ---------------------------------------------------------------------- */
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

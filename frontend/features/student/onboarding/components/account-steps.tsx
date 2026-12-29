"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, Gift, Lock, Mail, User, X } from "lucide-react";

import { CodeBoxes, CODE_LENGTH } from "@/components/auth/code-boxes";
import { SignUpTerms } from "@/components/auth/sign-up-terms";
import { PhoneNumberInput } from "@/components/ui/phone-number-input";
import { useResendWait } from "@/features/auth/hooks/use-resend-wait";
import { useSignupFlow } from "@/features/auth/hooks/use-signup-flow";
import type { SignupResponse } from "@/features/auth/types";
import { keepSignUp } from "@/lib/auth/kept-sign-up";
import { clearInvite, initialInvite, openInviteInApp } from "@/lib/auth/referral";
import { handSignInEmail } from "@/lib/auth/sign-in-email";
import { cleanName } from "@/lib/career/full-name";
import { focusFormError } from "@/lib/ui/focus-form-error";

import { PASSWORD_RULES, signUpProblem, type SignUpField } from "../sign-up-rules";
import { clearAccountDraft, readAccountDraft, writeAccountDraft } from "./account-draft";
import { ErrorNote, Field, fieldBorder, fieldClass, PillButton, StepHeader } from "./ui";

const FIELD_IDS: Record<SignUpField, string> = {
  fullName: "signup-full-name",
  email: "signup-email",
  phone: "signup-mobile",
  password: "signup-password",
  confirmPassword: "signup-confirm-password",
  terms: "signup-terms",
};
const ICON = "pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-[#5F6B80]";
const LINK = "font-semibold text-[#0A1931] underline underline-offset-2";

/** The page's name and the way back, as the app's bar has them. */
function Bar({ title, onBack, className = "" }: Readonly<{ title: string; onBack: () => void; className?: string }>) {
  return (
    <div className="flex h-16 items-center gap-3">
      <button
        type="button"
        onClick={onBack}
        aria-label="Go back"
        className={`grid size-10 shrink-0 cursor-pointer place-items-center rounded-full border border-[#DDD6C7] bg-white text-[#0A1931] transition hover:bg-[#F7F4EC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] ${className}`}
      >
        <ArrowLeft size={18} aria-hidden="true" />
      </button>
      <p className="text-[16px] font-semibold text-[#0A1931]">{title}</p>
    </div>
  );
}

function Rule({ met, children }: Readonly<{ met: boolean; children: ReactNode }>) {
  const Icon = met ? Check : X;
  return (
    <span className={`flex items-center gap-2 text-[13px] font-medium leading-5 ${met ? "text-[#1F6B45]" : "text-[#A33A2B]"}`}>
      <Icon size={16} strokeWidth={2.5} className="shrink-0" aria-hidden="true" />
      {children}
    </span>
  );
}

function PasswordBox({ field, value, invalid, describedBy, placeholder, onChange }: Readonly<{
  field: "password" | "confirmPassword";
  value: string;
  invalid: boolean;
  describedBy?: string;
  placeholder: string;
  onChange: (value: string) => void;
}>) {
  const [shown, setShown] = useState(false);
  const id = FIELD_IDS[field];
  const name = field === "password" ? "password" : "confirmation password";
  return (
    <div className="relative">
      <Lock className={ICON} aria-hidden="true" />
      <input
        id={id}
        type={shown ? "text" : "password"}
        autoComplete="new-password"
        placeholder={placeholder}
        value={value}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
        className={`${fieldClass} ${fieldBorder(invalid)} pl-11 pr-12`}
      />
      <button
        type="button"
        aria-label={`${shown ? "Hide" : "Show"} ${name}`}
        aria-controls={id}
        aria-pressed={shown}
        onClick={() => setShown((now) => !now)}
        className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-[#5F6B80] transition hover:bg-[#F7F4EC] hover:text-[#0A1931] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#5F4DB2]"
      >
        {shown ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
      </button>
    </div>
  );
}

interface AccountStepProps {
  /** Back to the slides, which a phone shows before the form. */
  onBack: () => void;
  onSignedUp: (session: SignupResponse, email: string) => Promise<void>;
}

/** Create your account, then the code from the email. */
export function AccountStep({ onBack, onSignedUp }: Readonly<AccountStepProps>) {
  const [draft] = useState(readAccountDraft);
  const [fullName, setFullName] = useState(draft.fullName);
  const [email, setEmail] = useState(draft.email);
  const [phone, setPhone] = useState(draft.phone);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<{ field: SignUpField; message: string } | null>(null);
  const [invite, setInvite] = useState(initialInvite);
  const [code, setCode] = useState("");
  const wait = useResendWait();

  useEffect(() => writeAccountDraft({ fullName, email, phone }), [fullName, email, phone]);

  const flow = useSignupFlow("CANDIDATE", async (session, signedUpEmail) => {
    clearAccountDraft();
    await onSignedUp(session, signedUpEmail);
  });

  const errorOf = (field: SignUpField) => (problem?.field === field ? problem.message : undefined);
  const typed = (set: (value: string) => void) => (value: string) => {
    set(value);
    setProblem(null);
  };

  const submitDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (flow.busy) return;
    const wrong = signUpProblem({ fullName, email, phone, password, confirmPassword, agreed });
    setProblem(wrong);
    if (wrong) { focusFormError(event.currentTarget, [FIELD_IDS[wrong.field]]); return; }
    setCode("");
    const account = email.trim().toLowerCase();
    // The account exists now, so their name and phone wait for them under this
    // email, wherever they sign in for the first time.
    if (!await flow.register(account, password, invite)) return;
    keepSignUp({ email: account, fullName: cleanName(fullName), phone });
    wait.start();
  };

  const resend = async () => {
    setCode("");
    if (await flow.resend()) wait.start();
  };

  if (flow.phase === "CONFIRM") {
    return (
      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (code.length === CODE_LENGTH && !flow.busy) void flow.confirm(code);
        }}
      >
        <div>
          <Bar title="Verify Email" onBack={flow.back} />
          <StepHeader
            step="account"
            title="Check your inbox"
            subtitle={<>We sent a 6-digit verification code to <strong className="break-words font-semibold text-[#0A1931]">{flow.email}</strong></>}
          />
        </div>
        {flow.notice && (
          <p role="status" className="flex items-center gap-2 rounded-[14px] bg-[#E6F1EA] px-4 py-3 text-[14px] font-medium leading-5 text-[#1F6B45]">
            <Mail size={16} className="shrink-0" aria-hidden="true" />
            New verification code sent to your email!
          </p>
        )}
        <CodeBoxes
          id="signup-code"
          label="6-digit verification code"
          autoFocus
          value={code}
          onChange={setCode}
          onComplete={(whole) => void flow.confirm(whole)}
          disabled={flow.busy}
          error={flow.error}
        />
        <PillButton type="submit" size="compact" isLoading={flow.busy} disabled={code.length < CODE_LENGTH}>
          Verify &amp; Continue
        </PillButton>
        <div className="flex flex-col items-center gap-2 text-center text-[14px] leading-5 text-[#5F6B80]">
          <p>
            Didn&apos;t receive the email?{" "}
            {wait.left > 0 ? (
              <span className="font-medium">Resend in {wait.left}s</span>
            ) : (
              <button type="button" onClick={() => void resend()} disabled={flow.busy} className={`${LINK} cursor-pointer disabled:opacity-50`}>
                Resend Code
              </button>
            )}
          </p>
          <p className="text-[13px]">The code expires in 15 minutes. Check spam or junk folders if not received.</p>
        </div>
      </form>
    );
  }

  if (flow.phase !== "DETAILS") {
    return (
      <div className="flex flex-col gap-5 pt-8">
        <StepHeader step="account" title="Email confirmed" subtitle="Sign in to finish setting up your account." />
        <Link
          href="/login?as=student"
          onClick={() => handSignInEmail(flow.email)}
          className="grid min-h-12 place-items-center rounded-full bg-[#5F4DB2] px-5 text-[16px] font-semibold text-white transition hover:bg-[#4A3E8F]"
        >
          Continue to sign in
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void submitDetails(event)}
      noValidate
      className="flex flex-col gap-4 [&_input]:scroll-mt-24 [&_input:focus-visible]:border-[#5F4DB2] [&_input:focus-visible]:ring-2 [&_input:focus-visible]:ring-[#5F4DB2]/15"
    >
      <div>
        <Bar title="Create your account" onBack={onBack} className="lg:hidden" />
        <StepHeader title="Let’s get you started" subtitle="Take your first step towards the career you want." />
      </div>

      {flow.error && (
        <ErrorNote
          action={flow.existingAccount && (
            <Link href="/login?as=student" onClick={() => handSignInEmail(email)} className={`w-fit ${LINK}`}>
              Sign in to existing account →
            </Link>
          )}
        >
          {flow.existingAccount ? "An account with this email already exists. Please sign in instead." : flow.error}
        </ErrorNote>
      )}

      <Field id={FIELD_IDS.fullName} label="Full name *" size="compact" error={errorOf("fullName")}>
        <div className="relative">
          <User className={ICON} aria-hidden="true" />
          <input
            id={FIELD_IDS.fullName}
            autoComplete="name"
            placeholder="e.g. Priya Sharma"
            value={fullName}
            aria-invalid={Boolean(errorOf("fullName"))}
            aria-describedby={errorOf("fullName") && `${FIELD_IDS.fullName}-error`}
            onChange={(event) => typed(setFullName)(event.target.value)}
            className={`${fieldClass} ${fieldBorder(Boolean(errorOf("fullName")))} pl-11`}
          />
        </div>
      </Field>

      <Field id={FIELD_IDS.email} label="Email address *" size="compact" error={errorOf("email")}>
        <div className="relative">
          <Mail className={ICON} aria-hidden="true" />
          <input
            id={FIELD_IDS.email}
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            aria-invalid={Boolean(errorOf("email"))}
            aria-describedby={errorOf("email") && `${FIELD_IDS.email}-error`}
            onChange={(event) => typed(setEmail)(event.target.value)}
            className={`${fieldClass} ${fieldBorder(Boolean(errorOf("email")))} pl-11`}
          />
        </div>
      </Field>

      <Field id={FIELD_IDS.phone} label="Mobile number *" size="compact" error={errorOf("phone")}>
        <PhoneNumberInput
          id={FIELD_IDS.phone}
          variant="student"
          value={phone}
          onChange={typed(setPhone)}
          inputClassName={fieldClass}
          ariaInvalid={Boolean(errorOf("phone"))}
          ariaDescribedBy={errorOf("phone") && `${FIELD_IDS.phone}-error`}
        />
      </Field>

      <Field id={FIELD_IDS.password} label="Password *" size="compact" error={errorOf("password")}>
        <PasswordBox
          field="password"
          value={password}
          invalid={Boolean(errorOf("password"))}
          describedBy={errorOf("password") ? "signup-password-error" : password ? "signup-password-rules" : undefined}
          placeholder="At least 8 characters"
          onChange={typed(setPassword)}
        />
        {password && (
          <ul id="signup-password-rules" className="mt-2 grid list-none gap-2 rounded-[14px] border border-[#E7E0D4] bg-[#F7F4EC] p-3.5 sm:grid-cols-2">
            {PASSWORD_RULES.map(({ label, met }) => (
              <li key={label}>
                <Rule met={met(password)}>{label}<span className="sr-only">{met(password) ? ": met" : ": not met"}</span></Rule>
              </li>
            ))}
          </ul>
        )}
      </Field>

      <Field id={FIELD_IDS.confirmPassword} label="Confirm password *" size="compact">
        <PasswordBox
          field="confirmPassword"
          value={confirmPassword}
          invalid={Boolean(errorOf("confirmPassword"))}
          describedBy={confirmPassword || errorOf("confirmPassword") ? "signup-confirm-password-match" : undefined}
          placeholder="Re-enter your password"
          onChange={typed(setConfirmPassword)}
        />
        {(confirmPassword || errorOf("confirmPassword")) && (
          <div id="signup-confirm-password-match" aria-live="polite" className="mt-1.5">
            <Rule met={confirmPassword === password}>{confirmPassword === password ? "Passwords match." : "Passwords do not match."}</Rule>
          </div>
        )}
      </Field>

      {invite && (
        <div className="flex flex-col items-start gap-1">
          <p className="flex w-full items-center gap-2 text-[14px] leading-5 text-[#3A4761]">
            <Gift size={18} className="shrink-0 text-[#5F4DB2]" aria-hidden="true" />
            <span className="min-w-0 break-words">Invited with {invite}</span>
            {!flow.busy && (
              <button
                type="button"
                aria-label="Remove friend’s referral code"
                onClick={() => { clearInvite(); setInvite(""); }}
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-[#5F6B80] hover:bg-[#F7F4EC] hover:text-[#0A1931]"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </p>
          <button type="button" onClick={() => void openInviteInApp(invite)} className="cursor-pointer text-[14px] font-semibold text-[#5F4DB2] md:hidden">
            Continue in the BharatPath app
          </button>
        </div>
      )}

      <SignUpTerms
        checked={agreed}
        error={errorOf("terms")}
        onChange={(ticked) => { setAgreed(ticked); if (problem?.field === "terms") setProblem(null); }}
      />
      <PillButton type="submit" size="compact" isLoading={flow.busy} className="mt-2">
        Create Account <ArrowRight size={19} aria-hidden="true" />
      </PillButton>
      <p className="text-center text-[14px] leading-5 text-[#5F6B80] lg:hidden">
        Already have an account?{" "}
        <Link href="/login?as=student" className={LINK}>Sign In</Link>
      </p>
    </form>
  );
}

"use client";

import { CityCombobox } from "@/components/ui/city-combobox";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { focusFormError } from "@/lib/ui/focus-form-error";
import { initialInvite, openInviteInApp } from "@/lib/auth/referral";
import {
  ArrowRight,
  BriefcaseBusiness,
  Check,
  CloudUpload,
  Gift,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  User,
  X,
} from "lucide-react";
import {
  usePreviewSignupResumeMutation,
  type CareerDetails,
  type ResumeDraft,
} from "@/features/student/profile/career-api";

import { SignUpTerms } from "@/components/auth/sign-up-terms";
import { AppSelect } from "@/components/ui/app-select";
import { PhoneNumberInput } from "@/components/ui/phone-number-input";
import { StudentBackButton } from "@/features/student/components/student-back-button";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import {
  MIN_CANDIDATE_PASSWORD_LENGTH,
  passwordError,
  useSignupFlow,
} from "@/features/auth/hooks/use-signup-flow";
import type { SignupResponse } from "@/features/auth/types";
import {
  useUpdateStudentLocationMutation,
  useUpdateStudentNameMutation,
} from "@/store/student";

import { INDIAN_STATES } from "../constants";
import {
  ErrorNote,
  Field,
  fieldBorder,
  fieldClass,
  PillButton,
  StepHeader,
} from "./ui";

const codeField = `${fieldClass} ${fieldBorder(false)} pl-[52px] text-[15px] text-[#4A3E8F] placeholder:text-[#65708A]`;
const codeIcon = "pointer-events-none absolute top-1/2 left-2 grid size-[34px] -translate-y-1/2 place-items-center rounded-xl bg-[#F1EAF7] text-[#5F4DB2]";
const sectionLabel = "flex items-center gap-3 text-lg font-semibold tracking-tight after:h-px after:flex-1 after:bg-[#E7E0D4]";

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/* -------------------------------------------------------------------------
 * 13 Create account - email and password, confirmed by a code emailed by
 * Cognito (the client has deferred phone OTP and SMS).
 * ---------------------------------------------------------------------- */
export interface AccountDraft {
  fullName?: string; email?: string; phone?: string; city?: string;
  workStatus?: string; referralCode?: string; resumeDetails?: CareerDetails;
  file?: File | null; touched?: string[]; resumeName?: string;
}

interface AccountStepProps {
  initialDraft?: AccountDraft;
  onDraftChange?: (draft: AccountDraft) => void;
  onSignedUp: (
    result: SignupResponse,
    email: string,
    referralCode: string,
    fullName: string,
    details: CareerDetails,
  ) => Promise<void>;
  existingAccount?: { fullName: string; email: string; referralCode: string };
  onDetailsSaved?: (fullName: string, referralCode: string) => void;
  onResumeSelected?: (file: File | null) => void;
  onResumeParsed?: (draft: ResumeDraft) => void;
}

export function AccountStep({
  onSignedUp,
  initialDraft,
  onDraftChange,
  existingAccount,
  onDetailsSaved,
  onResumeSelected,
  onResumeParsed,
}: Readonly<AccountStepProps>) {
  const [fullName, setFullName] = useState(existingAccount?.fullName ?? initialDraft?.fullName ?? "");
  const [email, setEmail] = useState(existingAccount?.email ?? initialDraft?.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState(initialInvite);
  const [referralCode, setReferralCode] = useState(
    existingAccount?.referralCode ?? initialDraft?.referralCode ?? "",
  );
  const [saveName, nameState] = useUpdateStudentNameMutation();
  const [detailsError, setDetailsError] = useState<string>();
  const [previewResume] = usePreviewSignupResumeMutation();
  const [resumeDetails, setResumeDetails] = useState<CareerDetails>(initialDraft?.resumeDetails ?? {});
  const [phone, setPhone] = useState(initialDraft?.phone ?? "");
  const [city, setCity] = useState(initialDraft?.city ?? "");
  const [workStatus, setWorkStatus] = useState(initialDraft?.workStatus ?? "");
  const [selectedResumeFile, setSelectedResumeFile] = useState<File | null>(initialDraft?.file ?? null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const touched = useRef(new Set<string>(initialDraft?.touched ?? []));
  const previewRequest = useRef(0);
  const [reading, setReading] = useState(false);
  const [resumeError, setResumeError] = useState<string>();
  const [resumeName, setResumeName] = useState(initialDraft?.resumeName ?? "");
  useEffect(() => {
    onDraftChange?.({ fullName, email, phone, city, workStatus, referralCode,
      resumeDetails, file: selectedResumeFile, touched: [...touched.current], resumeName });
  }, [onDraftChange, fullName, email, phone, city, workStatus, referralCode, resumeDetails, selectedResumeFile, resumeName]);
  useEffect(() => () => { previewRequest.current++; }, []);

  const askToAgree = () => {
    setErrors((current) => ({ ...current, terms: "Tick this box first, so that we can read your resume." }));
    focusFormError();
  };
  const readResume = async (file: File | null) => {
    // Reading it sends it to an AI company: not before the box is ticked.
    if (file && !existingAccount && !agreed) { askToAgree(); return; }
    const requestId = ++previewRequest.current;
    setResumeError(undefined);
    if (!file) { setReading(false); return; }
    setReading(true);
    try {
      const result = await previewResume(file).unwrap();
      if (requestId !== previewRequest.current) return;
      setResumeDetails(result.details);
      setResumeName(result.full_name ?? "");
      onResumeParsed?.(result);
      // A replacement CV replaces only CV-filled fields, including blanks.
      if (!touched.current.has("fullName")) setFullName(result.full_name ?? "");
      if (!touched.current.has("email")) setEmail(result.email ?? "");
      if (!touched.current.has("phone")) setPhone(String(result.details.phone ?? ""));
      if (!touched.current.has("city")) setCity(String(result.details.current_city ?? ""));
      if (!touched.current.has("workStatus")) setWorkStatus(String(result.details.work_status ?? ""));
    } catch (failure) {
      if (requestId !== previewRequest.current) return;
      setResumeError(getApiErrorMessage(failure, "Your resume could not be read. Please try again or enter your details."));
    } finally {
      if (requestId === previewRequest.current) setReading(false);
    }
  };
  const normalizedName = (name: string) => name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const identityNotice = resumeName && fullName.trim() && normalizedName(resumeName) !== normalizedName(fullName);

  const basicDetails = (): CareerDetails => ({
    ...resumeDetails,
    phone,
    current_city: foldApostrophes(city).split(/\s+/).join(" ").trim(),
    work_status: workStatus,
    ...(workStatus === "FRESHER"
      ? { experience_years: 0, experience_months: 0, currently_employed: "NO" }
      : {}),
  });
  const [errors, setErrors] = useState<{
    fullName?: string;
    email?: string;
    password?: string;
    city?: string;
    phone?: string;
    workStatus?: string;
    terms?: string;
  }>({});
  const [agreed, setAgreed] = useState(false);
  const passwordRequirements = [
    {
      label: `At least ${MIN_CANDIDATE_PASSWORD_LENGTH} characters`,
      met: password.length >= MIN_CANDIDATE_PASSWORD_LENGTH,
    },
    { label: "An uppercase letter", met: /[A-Z]/.test(password) },
    { label: "A lowercase letter", met: /[a-z]/.test(password) },
    { label: "A number", met: /\d/.test(password) },
  ];
  const showPasswordFeedback = password.length > 0 || Boolean(errors.password);
  const passwordInvalid =
    showPasswordFeedback && passwordRequirements.some((item) => !item.met);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  const flow = useSignupFlow("CANDIDATE", async (session, signedUpEmail) => {
    showSuccessFeedback("Your account is ready.");
    await onSignedUp(
      session,
      signedUpEmail,
      referralCode.trim().toUpperCase(),
      foldApostrophes(fullName).trim(),
      basicDetails(),
    );
  });

  const submitDetails = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reading) return;

    if (existingAccount) {
      const problem = nameError(fullName);
      setErrors({ fullName: problem });
      if (problem) { focusFormError(); return; }
      const normalized = foldApostrophes(fullName).split(/\s+/).join(" ").trim();
      setDetailsError(undefined);
      void saveName(normalized)
        .unwrap()
        .then(() =>
          onDetailsSaved?.(normalized, referralCode.trim().toUpperCase()),
        )
        .catch((failure) =>
          setDetailsError(
            getApiErrorMessage(
              failure,
              "We could not save your details. Please try again.",
            ),
          ),
        );
      return;
    }

    const next = {
      city: cityError(city, true),
      phone: /^\+[1-9]\d{7,14}$/.test(phone) ? undefined : "Enter a valid mobile number for the selected country.",
      workStatus: workStatus ? undefined : "Choose experienced or fresher.",
      fullName: nameError(fullName),
      email: EMAIL_PATTERN.test(email.trim())
        ? undefined
        : "Enter a valid email address.",
      password: passwordError(password, "CANDIDATE"),
      terms: agreed ? undefined : "Tick the box to create your account.",
    };
    setErrors(next);
    setConfirmTouched(true);
    if (Object.values(next).some(Boolean) || !passwordsMatch) {
      focusFormError();
      return;
    }

    void flow.register(email.trim(), password, invite);
  };

  const submitCode = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void flow.confirm(code.trim());
  };

  const errorNote = flow.error ? (
    <ErrorNote
      action={
        flow.existingAccount ? (
          <Link
            href={`/login?email=${encodeURIComponent(email.trim())}`}
            className="w-fit font-semibold text-[#0A1931] underline underline-offset-2 transition-colors hover:text-[#5F4DB2]"
          >
            Sign in instead
          </Link>
        ) : null
      }
    >
      {flow.error}
    </ErrorNote>
  ) : null;

  if (flow.phase === "CONFIRM") {
    return (
      <form onSubmit={submitCode} noValidate className="flex flex-col gap-6">
        <StepHeader
          step="account"
          title="Check your email"
          subtitle={`We sent a confirmation code to ${flow.email}.`}
        />

        {errorNote}
        {flow.notice && (
          <p className="m-0 text-[13px] text-green-700">{flow.notice}</p>
        )}

        <Field id="signup-code" label="Confirmation code">
          <div className="relative">
            <KeyRound
              className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#3A4761]"
              aria-hidden="true"
            />
            <input
              id="signup-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder="Code from your email"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className={`${fieldClass} ${fieldBorder(false)} pl-12 text-[17px] font-semibold`}
            />
          </div>
        </Field>

        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <StudentBackButton onClick={flow.back} />
            <PillButton
              type="submit"
              isLoading={flow.busy}
              disabled={code.trim().length < 4}
              className="flex-[2]"
            >
              {flow.busy ? "Confirming…" : "Confirm"}
            </PillButton>
          </div>
          <PillButton
            variant="ghost"
            onClick={() => void flow.resend()}
            disabled={flow.busy}
          >
            Resend code
          </PillButton>
        </div>
      </form>
    );
  }

  if (flow.phase !== "DETAILS") {
    return (
      <div className="flex flex-col gap-5">
        <StepHeader step="account" title="Email confirmed" subtitle="Sign in to finish setting up your account." />
        <Link
          href={`/login?email=${encodeURIComponent(flow.email)}`}
          className="rounded-full bg-[#5F4DB2] px-5 py-3 text-center text-sm font-semibold text-white"
        >
          Continue to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submitDetails} noValidate
      className="flex flex-col gap-5 [&_input]:scroll-mt-24 [&_input:focus-visible]:border-[#5F4DB2] [&_input:focus-visible]:ring-2 [&_input:focus-visible]:ring-[#5F4DB2]/15">
      <StepHeader
        step="account"
        title="Basic details"
        subtitle={!existingAccount && onResumeSelected
          ? "Use your resume to fill in your details or enter them below."
          : "Review your details before you continue."}
      />

      {errorNote}

      {detailsError && <ErrorNote>{detailsError}</ErrorNote>}
      {!existingAccount && (
        <SignUpTerms
          checked={agreed}
          error={errors.terms}
          onChange={(ticked) => { setAgreed(ticked); setErrors((current) => ({ ...current, terms: undefined })); }}
        />
      )}
      {!existingAccount && onResumeSelected && (
        <Field
          id="signup-resume"
          label="Upload your resume"
          labelMode="hidden"
          hint="PDF or DOCX. Your resume is read now. Scoring starts once you have a plan or a college seat."
        >
          <div className="flex items-center gap-2">
            <div className="relative flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-dashed border-[#9987D8] bg-[#F4F0FC] p-4 text-[#4A3E8F] transition hover:bg-[#EDE7FB] focus-within:ring-2 focus-within:ring-[#5F4DB2]">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-[#5F4DB2]">
                <CloudUpload size={23} aria-hidden="true" />
              </span>
              <span aria-hidden="true" className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                {selectedResumeFile?.name || "Upload your resume"}
              </span>
              <span aria-hidden="true" className="rounded-full bg-white px-4 py-2 text-[13px] font-semibold shadow-xs max-sm:hidden">
                {selectedResumeFile ? "Replace" : "Choose file"}
              </span>
              <ArrowRight aria-hidden="true" className="size-5 sm:hidden" />
              <input
                ref={fileInputRef}
                id="signup-resume"
                type="file"
                accept=".pdf,.docx"
                aria-describedby="signup-resume-hint"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onClick={(event) => {
                  if (!agreed) { event.preventDefault(); askToAgree(); }
                }}
                onChange={(event) => {
                  // A file dropped on the box never clicked it.
                  if (!agreed) { event.target.value = ""; askToAgree(); return; }
                  const file = event.target.files?.[0] ?? null;
                  setSelectedResumeFile(file);
                  onResumeSelected(file);
                  void readResume(file);
                }}
              />
            </div>
            {selectedResumeFile && (
              <button
                type="button"
                aria-label="Remove resume"
                onClick={() => {
                  void readResume(null);
                  setResumeName("");
                  setResumeError(undefined);
                  setSelectedResumeFile(null);
                  setResumeDetails({});
                  if (!touched.current.has("fullName")) setFullName("");
                  if (!touched.current.has("email")) setEmail("");
                  if (!touched.current.has("phone")) setPhone("");
                  if (!touched.current.has("city")) setCity("");
                  if (!touched.current.has("workStatus")) setWorkStatus("");
                  onResumeSelected(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-[16px] border-[1.5px] border-[#E7E0D4] bg-white text-[#0A1931] hover:bg-[#F7F4EC]"
              >
                <X size={18} />
              </button>
            )}
          </div>
          {reading && (
            <p role="status" className="text-[13px] text-[#5F4DB2]">
              Reading your resume and filling your details…
            </p>
          )}
        </Field>
      )}
      {resumeError && <ErrorNote action={selectedResumeFile ? <button type="button" onClick={() => void readResume(selectedResumeFile)} disabled={reading} className="font-semibold underline">Try again</button> : undefined}>{resumeError}</ErrorNote>}
      {identityNotice && <p role="status" className="rounded-xl bg-[#FFF3C7] p-3 text-[13px] text-[#9A4C17]">This resume names {resumeName}, which differs from the name you entered. Check that you uploaded your own resume. Your typed details have been kept.</p>}
      <div className="grid items-start gap-4 sm:grid-cols-2 [&>*]:min-w-0">
        <Field
          id="signup-full-name"
          loading={reading}
          label="Full name *"
          error={errors.fullName}
        >
          <div className="relative">
            <User
              className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#3A4761]"
              aria-hidden="true"
            />
            <input
              id="signup-full-name"
              disabled={reading}
              autoComplete="name"
              placeholder="e.g. Priya Sharma"
              value={fullName}
              aria-invalid={Boolean(errors.fullName)}
              onChange={(event) => {
                touched.current.add("fullName");
                setFullName(event.target.value);
                setErrors((current) => ({ ...current, fullName: undefined }));
              }}
              className={`${fieldClass} ${fieldBorder(Boolean(errors.fullName))} pl-12`}
            />
          </div>
        </Field>

        <Field
          id="signup-email"
          loading={reading}
          label={existingAccount ? "Email address" : "Email address *"}
          error={errors.email}
          hint={existingAccount ? "Your verified account email." : undefined}
        >
          <div className="relative">
            <Mail
              className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#3A4761]"
              aria-hidden="true"
            />
            <input
              id="signup-email"
              type="email"
              disabled={reading}
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              readOnly={Boolean(existingAccount)}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? "signup-email-error" : undefined}
              onChange={(event) => {
                touched.current.add("email");
                setEmail(event.target.value);
                setErrors((current) => ({ ...current, email: undefined }));
              }}
              className={`${fieldClass} ${fieldBorder(Boolean(errors.email))} pl-12 ${
                existingAccount ? "!bg-[#F3F4F6] !text-[#6B7280] cursor-not-allowed" : ""
              }`}
            />
          </div>
        </Field>

        {!existingAccount && (
          <>
            <Field
              id="signup-mobile"
              loading={reading}
              error={errors.phone}
              label="Mobile number *"
            >
              <PhoneNumberInput
                id="signup-mobile"
                variant="student"
                disabled={reading}
                value={phone}
                onChange={(next) => {
                  touched.current.add("phone");
                  setPhone(next);
                }}
                inputClassName={`${fieldClass} ${fieldBorder(Boolean(errors.phone))}`}
                ariaInvalid={Boolean(errors.phone)}
              />
            </Field>
            <Field
              id="signup-current-city"
              loading={reading}
              label="Current city *"
              error={errors.city}
            >
              <CityCombobox
                id="signup-current-city"
                disabled={reading}
                leading={
                  <MapPin
                    className="pointer-events-none absolute left-4 top-[27.5px] h-[18px] w-[18px] -translate-y-1/2 text-[#3A4761]"
                    aria-hidden="true"
                  />
                }
                placeholder="Search your city"
                value={city}
                invalid={Boolean(errors.city)}
                describedBy={errors.city ? "signup-current-city-error" : undefined}
                onChange={(next) => {
                  touched.current.add("city");
                  setCity(next);
                  setErrors((current) => ({ ...current, city: undefined }));
                }}
                inputClassName={`${fieldClass} ${fieldBorder(Boolean(errors.city))} pl-12`}
              />
            </Field>
          </>
        )}
      </div>

      {!existingAccount && (
        <Field id="signup-work-status" loading={reading} label="Work status *" labelMode="group" error={errors.workStatus}>
          <div
            className="grid grid-cols-2 gap-3"
            role="radiogroup"
            aria-labelledby="signup-work-status-label"
            aria-invalid={Boolean(errors.workStatus)}
            aria-required="true"
            aria-describedby={errors.workStatus ? "signup-work-status-error" : undefined}
          >
            {[
              { value: "EXPERIENCED", label: "I'm experienced", Icon: BriefcaseBusiness },
              { value: "FRESHER", label: "I'm a fresher", Icon: GraduationCap },
            ].map(({ value, label, Icon }) => (
              <label key={value} className="relative flex min-h-13 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-[#E7E0D4] bg-white px-2 text-center text-[14px] font-medium transition hover:border-[#9987D8] has-checked:border-[#5F4DB2] has-checked:bg-[#F4F0FC] has-checked:text-[#4A3E8F] has-focus-visible:ring-2 has-focus-visible:ring-[#5F4DB2]">
                <input
                  type="radio"
                  className="sr-only"
                  name="workStatus"
                  value={value}
                  checked={workStatus === value}
                  disabled={reading}
                  onChange={() => {
                    touched.current.add("workStatus");
                    setWorkStatus(value);
                    setErrors((current) => ({ ...current, workStatus: undefined }));
                  }}
                />
                <Icon size={18} aria-hidden="true" className="shrink-0" />
                {label}
              </label>
            ))}
          </div>
        </Field>
      )}

      <h2 className={sectionLabel}>Account security</h2>
      <div className="grid items-start gap-4 sm:grid-cols-2 [&>*]:min-w-0">
        <Field
          id="signup-password"
          label={existingAccount ? "Password" : "Password *"}
          hint={
            existingAccount
              ? "Your password is already set. You do not need to enter it again."
              : showPasswordFeedback
                ? undefined
                : `Use ${MIN_CANDIDATE_PASSWORD_LENGTH}+ characters with upper and lowercase letters and a number.`
          }
        >
          <div className="relative">
            <Lock
              className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#3A4761]"
              aria-hidden="true"
            />
            <input
              id="signup-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder={
                existingAccount
                  ? "Password set"
                  : "Create a password"
              }
              disabled={Boolean(existingAccount)}
              value={password}
              aria-invalid={passwordInvalid}
              aria-describedby={
                showPasswordFeedback
                  ? "signup-password-requirements"
                  : "signup-password-hint"
              }
              onChange={(event) => {
                setPassword(event.target.value);
                setErrors((current) => ({ ...current, password: undefined }));
              }}
              className={`${fieldClass} ${fieldBorder(passwordInvalid)} pl-12 pr-12`}
            />
            <button
              type="button"
              disabled={Boolean(existingAccount)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-controls="signup-password"
              aria-pressed={showPassword}
              onClick={() => setShowPassword((visible) => !visible)}
              className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[#5F6B80] transition hover:bg-[#F7F4EC] hover:text-[#0A1931] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]"
            >
              {showPassword ? (
                <EyeOff className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Eye className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
          {showPasswordFeedback && (
            <ul
              id="signup-password-requirements"
              aria-live="polite"
              className="mt-2 grid gap-1 text-[13px] font-medium leading-5"
            >
              {passwordRequirements.map(({ label, met }) => (
                <li
                  key={label}
                  className={`flex items-center gap-2 ${met ? "text-[#1F6B45]" : "text-[#A33A2B]"}`}
                >
                  {met ? (
                    <Check
                      className="h-4 w-4 shrink-0"
                      strokeWidth={2.5}
                      aria-hidden="true"
                    />
                  ) : (
                    <X
                      className="h-4 w-4 shrink-0"
                      strokeWidth={2.5}
                      aria-hidden="true"
                    />
                  )}
                  {label}
                  <span className="sr-only">{met ? ": met" : ": not met"}</span>
                </li>
              ))}
            </ul>
          )}
        </Field>

        <Field id="signup-confirm-password" label={existingAccount ? "Confirm password" : "Confirm password *"}>
          <div className="relative">
            <Lock
              className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#3A4761]"
              aria-hidden="true"
            />
            <input
              id="signup-confirm-password"
              disabled={Boolean(existingAccount)}
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder={
                existingAccount
                  ? "Confirmed"
                  : "Repeat password"
              }
              value={confirmPassword}
              aria-invalid={confirmTouched && !passwordsMatch}
              aria-describedby={
                confirmTouched ? "signup-confirm-password-feedback" : undefined
              }
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                setConfirmTouched(true);
              }}
              className={`${fieldClass} ${fieldBorder(confirmTouched && !passwordsMatch)} pl-12 pr-12`}
            />
            <button
              type="button"
              disabled={Boolean(existingAccount)}
              aria-label={
                showConfirmPassword
                  ? "Hide confirm password"
                  : "Show confirm password"
              }
              aria-controls="signup-confirm-password"
              aria-pressed={showConfirmPassword}
              onClick={() => setShowConfirmPassword((visible) => !visible)}
              className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[#5F6B80] transition hover:bg-[#F7F4EC] hover:text-[#0A1931] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]"
            >
              {showConfirmPassword ? (
                <EyeOff className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Eye className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
          {confirmTouched && (
            <span
              id="signup-confirm-password-feedback"
              aria-live="polite"
              className={`mt-1 flex items-center gap-2 font-sans text-[13px] font-medium leading-5 ${passwordsMatch ? "text-[#1F6B45]" : "text-[#A33A2B]"}`}
            >
              {passwordsMatch ? (
                <Check
                  className="h-4 w-4 shrink-0"
                  strokeWidth={2.5}
                  aria-hidden="true"
                />
              ) : (
                <X
                  className="h-4 w-4 shrink-0"
                  strokeWidth={2.5}
                  aria-hidden="true"
                />
              )}
              {passwordsMatch ? "Passwords match." : "Passwords do not match."}
            </span>
          )}
        </Field>
      </div>

      <h2 className={sectionLabel}>Referral codes</h2>
      <div className="grid items-start gap-4 sm:grid-cols-2 [&>*]:min-w-0">
        {!existingAccount && (
          <Field
            id="signup-personal-code"
            label="Friend’s referral code"
            hint="Your friend can earn points after your first payment."
          >
            <div className="relative">
              <span className={codeIcon}><Gift size={18} aria-hidden="true" /></span>
              <input
                id="signup-personal-code"
                aria-describedby="signup-personal-code-hint"
                className={`${codeField} pr-10`}
                autoComplete="off"
                placeholder="BP-ABCD-EFGH-JKMN"
                value={invite}
                maxLength={40}
                onChange={(event) => setInvite(event.target.value.toUpperCase())}
              />
              {invite && (
                <button type="button" aria-label="Clear friend’s referral code" onClick={() => setInvite("")}
                  className="absolute top-1/2 right-0 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-[#5F6B80] hover:text-[#4A3E8F]">
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
            {invite.trim() && (
              <button type="button" className="mt-2 text-sm font-semibold text-[#5F4DB2] md:hidden"
                onClick={() => void openInviteInApp(invite.trim())}>
                Continue in the BharatPath app
              </button>
            )}
          </Field>
        )}

        <Field
          id="signup-referral-code"
          label="College referral code"
          hint={existingAccount ? "Use the code provided by your college." : "After email verification, you can choose to link your college."}
        >
          <div className="relative">
            <span className={codeIcon}><GraduationCap size={19} aria-hidden="true" /></span>
            <input
              id="signup-referral-code"
              aria-describedby="signup-referral-code-hint"
              autoComplete="off"
              placeholder="ABCD-EFGH-JKMN"
              value={referralCode}
              maxLength={32}
              onChange={(event) =>
                setReferralCode(event.target.value.toUpperCase())
              }
              className={codeField}
            />
          </div>
        </Field>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex gap-2">
          <PillButton
            type="submit"
            isLoading={existingAccount ? nameState.isLoading : flow.busy}
            disabled={reading}
            className="flex-1"
          >
            {existingAccount
              ? "Continue"
              : flow.busy
                ? "Creating your account…"
                : <>Verify and continue <ArrowRight size={19} aria-hidden="true" /></>}
          </PillButton>
        </div>
        <p className="m-0 text-center text-[13px] leading-4 text-[#5F6B80] sm:hidden">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-semibold text-[#0A1931] underline underline-offset-2"
          >
            Sign in
          </Link>
        </p>
      </div>
    </form>
  );
}

/* -------------------------------------------------------------------------
 * About you - name (asked at sign-up, blockers E13) and declared location.
 * ---------------------------------------------------------------------- */
const NAME_PATTERN = /^[\p{L}\p{M} .'-]+$/u;
/** Phone keyboards type a curly apostrophe; the API folds it to ' (BP-19). */
function foldApostrophes(value: string): string {
  return value.replace(/[\u2018\u2019\u02BC]/g, "'");
}
const HAS_LETTER = /\p{L}/u;

function nameError(value: string): string | undefined {
  const name = foldApostrophes(value).split(/\s+/).join(" ").trim();
  if (!name) return "Enter your name.";
  if (name.length > 200) return "Use 200 characters or fewer.";
  if (!NAME_PATTERN.test(name) || !HAS_LETTER.test(name)) {
    return "Use letters, spaces and . ' - only.";
  }
  return undefined;
}

function cityError(value: string, required = false): string | undefined {
  const city = foldApostrophes(value).split(/\s+/).join(" ").trim();
  if (!city) return required ? "Enter your current city." : undefined;
  if (city.length > 100) return "Use 100 characters or fewer.";
  if (!NAME_PATTERN.test(city) || !HAS_LETTER.test(city)) {
    return "A city is letters, spaces and . ' - only.";
  }
  return undefined;
}

interface LocationStepProps {
  initial: { fullName: string; city: string; stateCode: string };
  onBack: (location: { city: string; stateCode: string }) => void;
  onDone: (location: { city: string; stateCode: string }) => void;
}

const selectClass =
  "[&>button]:h-[54px] [&>button]:rounded-[16px] [&>button]:border-[1.5px] [&>button]:px-4 [&>button>span]:font-medium";

export function LocationStep({
  initial,
  onBack,
  onDone,
}: Readonly<LocationStepProps>) {
  const [city, setCity] = useState(initial.city);
  const [stateCode, setStateCode] = useState(initial.stateCode);
  const [errors, setErrors] = useState<{ city?: string }>({});
  const [serverError, setServerError] = useState<unknown>(null);

  const [saveLocation, locationState] = useUpdateStudentLocationMutation();
  const saving = locationState.isLoading;

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);

    const nextErrors = { city: cityError(city) };
    setErrors(nextErrors);
    if (nextErrors.city) { focusFormError(); return; }

    try {
      const trimmedCity = foldApostrophes(city).split(/\s+/).join(" ").trim();
      if (trimmedCity || stateCode || initial.city || initial.stateCode) {
        await saveLocation({
          city: trimmedCity || null,
          stateCode: stateCode || null,
        }).unwrap();
      }
      showSuccessFeedback("Your location is saved.");
      onDone({ city: trimmedCity, stateCode });
    } catch (error) {
      setServerError(error);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <StepHeader
        step="location"
        title="Where are you based?"
        subtitle="Your city helps employers near you find you."
      />

      {serverError ? (
        <ErrorNote>
          {getApiErrorMessage(
            serverError,
            "We could not save your details. Please try again.",
          )}
        </ErrorNote>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          id="signup-city"
          label="City or town"
          optional
          error={errors.city}
        >
          <CityCombobox
            id="signup-city"
            leading={
              <MapPin
                className="pointer-events-none absolute left-4 top-[27.5px] h-[18px] w-[18px] -translate-y-1/2 text-[#3A4761]"
                aria-hidden="true"
              />
            }
            placeholder="Search your city, e.g. Pune"
            value={city}
            invalid={Boolean(errors.city)}
            onChange={(next) => {
              setCity(next);
              setErrors((current) => ({ ...current, city: undefined }));
            }}
            onSelectCity={(picked) => setStateCode(picked.state_code)}
            inputClassName={`${fieldClass} ${fieldBorder(Boolean(errors.city))} pl-12`}
          />
        </Field>

        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-[#0A1931]">
            State

          </span>
          <AppSelect
            value={stateCode}
            onChange={setStateCode}
            options={[
              { value: "", label: "Select a state" },
              ...INDIAN_STATES.map((state) => ({
                value: state.code,
                label: state.name,
              })),
            ]}
            placeholder="Select a state"
            ariaLabel="State"
            variant="student"
            className={selectClass}
            searchable
            searchPlaceholder="Search states"
          />
        </div>
      </div>

      <p className="m-0 text-[12px] leading-4 text-[#5F6B80]">
        Just the city - never your address or PIN code.
      </p>

      <div className="flex flex-col gap-3">
        <div className="flex gap-2">
          <StudentBackButton
            disabled={saving}
            onClick={() => onBack({ city, stateCode })}
          />
          <PillButton type="submit" isLoading={saving} className="flex-[2]">
            Continue
          </PillButton>
        </div>
      </div>
    </form>
  );
}

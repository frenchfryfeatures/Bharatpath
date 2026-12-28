"use client";

import { SelectDropdown } from "@/components/ui/select-dropdown";
import { ResumeNameNotice } from "@/features/student/components/resume-name-notice";
import { CityCombobox } from "@/components/ui/city-combobox";
import { focusFormError } from "@/lib/ui/focus-form-error";
import { Fragment, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ListChecks, MessageCircle, Mail, Plus, User, X } from "lucide-react";
import { StudentBackButton } from "@/features/student/components/student-back-button";
import { ConversationPrompt } from "./conversation-prompt";
import { conversationQuestion, type ConversationAnswer } from "./conversation-questions";
import { applyCareerAnswer, experienceNotAsked, OLDEST_STUDY_YEAR, parseConversationAnswer } from "./conversation-validation";
import { clearOnboardingDraft, readOnboardingDraft, writeOnboardingDraft, type OnboardingDraft } from "./onboarding-draft";
import { EducationField, useEducationAutoNA } from "./education-field";
import { isEducationKey, educationErrors } from "./education-state";
import { TaxonomyField } from "./taxonomy-field";
import { ExperienceFields } from "./experience-fields";
import { isTaxonomyKey, taxonomyErrors } from "./taxonomy-state";
import { AppSelect } from "@/components/ui/app-select";
import { MonthYearSelect } from "@/components/ui/month-year-select";
import { formatSalaryInput, salaryCaretPosition } from "../salary-input";
import { formatSalaryLpaFromRupees, isProfileSalary, parseSalaryLpa, profileFieldLabel, salaryInputFromRupees } from "../salary";
import { PhoneNumberInput } from "@/components/ui/phone-number-input";
import { FormSkeleton } from "@/components/common/loading";
import {
  useGetStudentProfileQuery,
  useUpdateStudentNameMutation,
} from "@/store/student";
import { useAppSelector } from "@/store/hooks";
import { getApiErrorCode, getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import {
  Field,
  fieldClass,
  fieldBorder,
  PillButton,
  StepHeader,
} from "@/features/student/onboarding/components/ui";
import {
  askedInProfileOnly,
  careerDetailsForSave,
  careerFieldRequired,
  visibleCareerField,
  useGetCareerIdentityQuery,
  useGetCareerFieldsQuery,
  useGetCareerProfileQuery,
  usePrefillCareerProfileMutation,
  useSaveCareerProfileMutation,
  usePreviewSignupResumeMutation,
  useIntakeCareerResumeMutation,
  type CareerDetails,
  type CareerField,
  type CareerProfile,
} from "./career-api";

const sections = [
  { key: "basic", title: "Basic details" },
  { key: "employment", title: "Employment details" },
  { key: "education", title: "Education details" },
  { key: "preferences", title: "Headline and preferences" },
] as const;

function incompleteCareerFields(error: unknown): string[] {
  if (!["career_profile_incomplete", "taxonomy_invalid", "taxonomy_use_existing", "education_taxonomy_invalid", "employment_dates_invalid", "education_years_invalid", "profile_date_in_future"].includes(getApiErrorCode(error) || "")) return [];
  if (typeof error !== "object" || error === null || !("data" in error))
    return [];
  const data = error.data;
  if (typeof data !== "object" || data === null || !("params" in data))
    return [];
  const params = data.params;
  if (typeof params !== "object" || params === null || !("fields" in params))
    return [];
  return Array.isArray(params.fields)
    ? params.fields.filter((field): field is string => typeof field === "string")
    : [];
}

export type CareerEditSection =
  | "all"
  | "headline"
  | (typeof sections)[number]["key"];

export function CareerForm({
  resumeVersionId,
  resumeFilename,
  onDone,
  onBack,
  editing = false,
  editSection = "all",
  initialSection = 0,
  onSectionChange,
  onConversationModeChange,
}: {
  resumeVersionId?: string;
  resumeFilename?: string;
  onDone: (profile: CareerProfile) => void;
  onBack: () => void;
  editing?: boolean;
  editSection?: CareerEditSection;
  initialSection?: number;
  onSectionChange?: (section: number) => void;
  onConversationModeChange?: (active: boolean) => void;
}) {
  const fields = useGetCareerFieldsQuery();
  const identity = useGetStudentProfileQuery();
  const email = useAppSelector((state) => state.auth.user?.email ?? "");
  const userId = useAppSelector((state) => state.auth.user?.id);
  const storageKey = userId ? `bharatpath:onboarding:v2:${userId}:${resumeVersionId ?? "new"}` : null;
  const account = useGetCareerIdentityQuery();
  const [saveName] = useUpdateStudentNameMutation();
  const [editedName, setFullName] = useState<string | null>(null);
  const fullName = editedName ?? identity.data?.fullName ?? "";
  const saved = useGetCareerProfileQuery();
  const [prefill, prefillState] = usePrefillCareerProfileMutation();
  const prefillRequest = useRef<{
    id: string;
    promise: Promise<CareerProfile>;
  } | null>(null);
  const [save, saveState] = useSaveCareerProfileMutation();
  const [previewSelectedResume, selectedPreviewState] =
    usePreviewSignupResumeMutation();
  const [intakeSelectedResume, selectedIntakeState] =
    useIntakeCareerResumeMutation();
  const [selectedVersionId, setSelectedVersionId] = useState<string>();
  const [selectedFilename, setSelectedFilename] = useState<string>();
  const [editedDraft, setDraft] = useState<CareerDetails | null>(null);
  const draft = editedDraft ?? saved.data?.details ?? null;
  const hideEducationSpecialization = useEducationAutoNA(draft, setDraft);
  const [step, setStep] = useState(initialSection);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [errorScroll, setErrorScroll] = useState<string[] | null>(null);
  const [listText, setListText] = useState<Record<string, string>>({});
  const [salaryText, setSalaryText] = useState<Record<string, string>>({});
  const [locationInput, setLocationInput] = useState("");
  const [serverRequiresSkills, setServerRequiresSkills] = useState(false);
  const [mode, setMode] = useState<"manual" | "conversation" | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [finalSaving, setFinalSaving] = useState(false);
  const [finishReadyConversation, setFinishReadyConversation] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!finishReadyConversation) return;
    const timer = setTimeout(() => {
      setFinishReadyConversation(false);
      formRef.current?.requestSubmit();
    }, 0);
    return () => clearTimeout(timer);
  }, [finishReadyConversation]);
  useEffect(() => {
    if (!errorScroll?.length) return;
    focusFormError(formRef.current, errorScroll);
  }, [errorScroll]);
  const [conversationHistory, setConversationHistory] = useState<ConversationAnswer[]>([]);
  const [conversationInput, setConversationInput] = useState<string | null>(null);
  const [conversationError, setConversationError] = useState("");
  const [attempts, setAttempts] = useState<{ key: string; answer: string; message: string }[]>([]);
  const [draftRestored, setDraftRestored] = useState(false);
  const resumeCheckpoint = useRef<OnboardingDraft | null>(null);
  const completed = useRef(false);
  const skipQuestion = useRef(false);
  const transitionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(transitionTimer.current), []);
  useEffect(() => {
    if (editing || !storageKey) return;
    const timer = setTimeout(() => {
      const restored = readOnboardingDraft(storageKey);
      if (restored) {
        resumeCheckpoint.current = restored.draft;
        setDraft(restored.draft.details);
        setFullName(restored.draft.fullName);
        setConversationHistory(restored.draft.history);
        if (restored.sameVisit) {
          setMode(restored.draft.mode);
          setStep(restored.draft.stepDone ? Math.min(restored.draft.step + 1, sections.length - 1) : restored.draft.step);
          setQuestionIndex(restored.draft.stepDone ? 0 : restored.draft.questionIndex);
          onConversationModeChange?.(restored.draft.mode === "conversation");
          setConversationInput(restored.draft.input);
        } else {
          setMode(restored.draft.mode);
          setStep(0);
        }
      }
      setDraftRestored(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [editing, storageKey, onConversationModeChange]);
  useEffect(() => {
    if (editing || !storageKey || !draftRestored || !draft || completed.current || thinking) return;
    const checkpoint = !mode && resumeCheckpoint.current;
    writeOnboardingDraft(storageKey, {
      details: draft, fullName, mode, step: checkpoint ? checkpoint.step : step,
      questionIndex: checkpoint ? checkpoint.questionIndex : questionIndex,
      stepDone: false,
      history: conversationHistory, input: checkpoint ? checkpoint.input : conversationInput,
    });
  }, [editing, storageKey, draftRestored, draft, fullName, mode, step, questionIndex, conversationHistory, conversationInput, thinking]);
  useEffect(() => {
    onSectionChange?.(step);
  }, [step, onSectionChange]);

  useEffect(() => {
    if (!saved.data || editedDraft) return;
    let cancelled = false;
    if (
      !editing &&
      resumeVersionId &&
      saved.data.resume_version_id !== resumeVersionId
    ) {
      if (prefillRequest.current?.id !== resumeVersionId)
        prefillRequest.current = {
          id: resumeVersionId,
          promise: prefill(resumeVersionId).unwrap(),
        };
      prefillRequest.current.promise
        .then((result) => {
          if (!cancelled) setDraft(result.details);
        })
        .catch((failure) => {
          if (!cancelled) {
            setDraft(saved.data!.details);
            setError(
              getApiErrorMessage(
                failure,
                "Resume prefill could not finish. Enter or correct your details below.",
              ),
            );
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [saved.data, resumeVersionId, editing, prefill, editedDraft]);

  if (givesWay(fields) || givesWay(saved))
    return (
      <div
        role="alert"
        className="rounded-2xl border border-red-200 bg-white p-6"
      >
        <p>
          Your profile details could not be loaded. Check your connection and
          try again.
        </p>
        <button
          type="button"
          className="mt-3 underline"
          onClick={() => {
            void fields.refetch();
            void saved.refetch();
          }}
        >
          Try again
        </button>
      </div>
    );
  if (!draft || !fields.data || prefillState.isLoading || (!editing && storageKey && !draftRestored))
    return (
      <div
        className={editing ? "min-h-72" : "min-h-[calc(100dvh-8rem)]"}
      >
        <FormSkeleton fields={5} />
      </div>
    );
  const allFields = fields.data;
  const section = sections[step];
  const editingAll = editing && editSection === "all";
  const updateEmploymentFields = !editing || editingAll || editSection === "employment";
  const showIdentityFields = section.key === "basic" && (!editing || editingAll);
  const modalFieldClass = editing ? "!rounded-lg !border !px-3 !py-2.5 !text-[13px] !leading-5" : "";
  const educationYearSpan = allFields.find((field) => field.key === "passing_year")?.rules?.education_max_years ?? 7;
  const maxPassingYear = draft.starting_year ? Math.min(2100, Number(draft.starting_year) + educationYearSpan) : 2100;
  const sectionFields = allFields.filter(
    (field) => !(field.key === "specialization" && hideEducationSpecialization) &&
      (editingAll ||
        (editing && editSection === "headline"
          ? field.key === "headline"
          : field.section === section.key &&
          (!editing || field.key !== "headline"))) &&
      (visibleCareerField(field, draft) ||
        (editing && askedInProfileOnly(field)) ||
        ((editing || serverRequiresSkills) && field.key === "key_skills")),
  );
  const conversational = !editing && step > 0 && mode === "conversation";
  const currentQuestionIndex = Math.min(questionIndex, Math.max(0, sectionFields.length - 1));
  const activeFields = conversational ? sectionFields.slice(currentQuestionIndex, currentQuestionIndex + 1) : sectionFields;
  const lastQuestion = !conversational || currentQuestionIndex >= sectionFields.length - 1;
  const finishing = step === sections.length - 1 && lastQuestion;
  const fieldRequired = (field: CareerField, details: CareerDetails) =>
    careerFieldRequired(field, details) ||
    (conversational && details.work_status === "EXPERIENCED" &&
      (field.key === "experience_years" || field.key === "experience_months")) ||
    (serverRequiresSkills && field.key === "key_skills");
  const busy =
    saveState.isLoading ||
    selectedPreviewState.isLoading ||
    selectedIntakeState.isLoading || thinking || finalSaving;
  const currentField = conversational ? activeFields[0] : undefined;
  const currentValue = currentField ? draft[currentField.key] : null;
  const answerText = conversationInput ?? (currentField?.options.find((option) => option.value === currentValue)?.label ??
    (currentField && isProfileSalary(currentField.key) ? salaryInputFromRupees(currentValue) :
      Array.isArray(currentValue) ? currentValue.join(", ") : String(currentValue ?? "")));
  const formatSalaryChange = (input: HTMLInputElement, key: string, onChange: (raw: string) => void) => {
    const raw = input.value;
    const formatted = formatSalaryInput(raw, draft[key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency"]);
    const caret = salaryCaretPosition(raw, formatted, input.selectionStart ?? raw.length);
    onChange(formatted);
    requestAnimationFrame(() => {
      if (document.activeElement === input) input.setSelectionRange(caret, caret);
    });
  };
  const update = (key: string, value: CareerDetails[string]) => {
    setDraft((current) => {
      const next = { ...(current ?? draft), [key]: value };
      if (key === "employment_start" && (!value || (next.employment_end && String(next.employment_end) <= String(value)))) next.employment_end = "";
      if (key === "work_status" && value === "FRESHER")
        Object.assign(next, {
          experience_years: 0,
          experience_months: 0,
          currently_employed: "NO",
          company_name: "",
          job_title: "",
          employment_start: "",
          employment_end: "",
          annual_salary: null,
          notice_period: "IMMEDIATE",
          job_role: "",
        });
      if (updateEmploymentFields && key === "currently_employed" && value === "YES") {
        next.employment_end = "";
        if (next.work_status !== "EXPERIENCED") next.work_status = "EXPERIENCED";
      }
      if (key === 'currently_employed' && value === 'NO') next.notice_period = 'IMMEDIATE';
      return next;
    });
    setErrors((current) =>
      key === "currently_employed"
        ? {
          ...current,
          [key]: "",
          company_name: "",
          job_title: "",
          employment_start: "",
          annual_salary: "",
          notice_period: "",
          employment_end: "",
          job_role: "",
        }
        : { ...current, [key]: "" },
    );
  };
  const addPreferredLocation = (picked?: string) => {
    const location = (picked ?? locationInput).trim();
    const locations = Array.isArray(draft.preferred_locations)
      ? draft.preferred_locations
      : [];
    if (
      !location ||
      locations.length >= 5 ||
      locations.some((saved) => saved.toLowerCase() === location.toLowerCase())
    ) return;
    update("preferred_locations", [...locations, location]);
    setLocationInput("");
  };
  const showMissingFields = (missing: string[], details: CareerDetails = draft) => {
    if (editing && !editingAll) return false;
    const first = missing.find((key) =>
      key === "full_name" ||
      allFields.some(
        (field) =>
          field.key === key &&
          (visibleCareerField(field, details) || key === "key_skills"),
      ),
    );
    if (!first) return false;
    if (missing.includes("key_skills")) setServerRequiresSkills(true);
    setErrors(
      Object.fromEntries(missing.map((key) => [key, "This field is required."])),
    );
    setError("Complete the highlighted profile fields to continue.");
    const sectionKey =
      first === "full_name"
        ? "basic"
        : allFields.find((field) => field.key === first)?.section;
    const targetStep = sections.findIndex((item) => item.key === sectionKey);
    const targetIndex = allFields.filter((field) => field.section === sectionKey &&
      (visibleCareerField(field, details) || (missing.includes("key_skills") && field.key === "key_skills")))
      .findIndex((field) => field.key === first);
    if (targetStep >= 0) {
      setDraft(details);
      setStep(targetStep);
    }
    setErrorScroll([mode === "conversation" && targetStep > 0
      ? "conversation-answer"
      : first === "full_name" ? "career-full-name" : `career-${first}`]);
    setQuestionIndex(Math.max(0, targetIndex));
    setConversationInput(null);
    setAttempts([]);
    if (mode === "conversation") {
      setConversationError("Sorry, please correct this answer before we finish your profile.");
    }
    return true;
  };
  /** Open the first unanswered question, carrying prefills through completed sections. */
  const startConversationStep = (target: number, base: ConversationAnswer[], details: CareerDetails = draft): { step: number; questionIndex: number; readyToFinish: boolean } | null => {
    let history = base;
    for (let nextStep = target; nextStep < sections.length; nextStep++) {
      const asked = allFields.filter((field) => field.section === sections[nextStep].key &&
        (visibleCareerField(field, details) || (serverRequiresSkills && field.key === "key_skills")));
      const firstOpen = asked.findIndex((field) => {
        const value = details[field.key];
        const skipped = history.some((item) => item.key === field.key && item.answer === "Skipped for now");
        if (skipped && !fieldRequired(field, details)) return false;
        if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) return true;
        if (experienceNotAsked(field.key, details, history)) return true;
        const answer = isProfileSalary(field.key) ? salaryInputFromRupees(value) : Array.isArray(value) ? value.join(", ") : String(value);
        return Boolean(parseConversationAnswer(field, answer, fieldRequired(field, details), details).error);
      });
      const lastStep = nextStep === sections.length - 1;
      const shown = firstOpen < 0 && lastStep ? Math.max(0, asked.length - 1) : firstOpen < 0 ? asked.length : firstOpen;
      const seeded: ConversationAnswer[] = asked.slice(0, shown).map((field, position) => {
        const value = details[field.key];
        const previousSkip = history.find((item) => item.key === field.key && item.answer === "Skipped for now");
        return {
          key: field.key, step: nextStep, questionIndex: position, question: conversationQuestion(field, draft),
          answer: previousSkip && !fieldRequired(field, details) ? previousSkip.answer : isProfileSalary(field.key) ? formatSalaryLpaFromRupees(value, draft[field.key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency"]) : field.options.find((option) => option.value === value)?.label ??
            (Array.isArray(value) ? value.join(", ") : String(value)),
        };
      });
      history = [
        ...history.filter((item) => !seeded.some((answer) => answer.key === item.key)),
        ...seeded,
      ].sort((left, right) => left.step - right.step || left.questionIndex - right.questionIndex);
      if (firstOpen >= 0 || lastStep) {
        const index = firstOpen < 0 ? Math.max(0, asked.length - 1) : firstOpen;
        setConversationHistory(history);
        setStep(nextStep);
        setQuestionIndex(index);
        setConversationInput(null);
        if (lastStep && firstOpen < 0) setFinishReadyConversation(true);
        return { step: nextStep, questionIndex: index, readyToFinish: lastStep && firstOpen < 0 };
      }
    }
    return null;
  };
  const leavesForm = !editing && step === 0;
  const actionRow = <div className="flex items-center gap-3">
    {!leavesForm && <StudentBackButton disabled={busy}
      className={editing ? "!h-9 !rounded-lg !py-2 !text-[13px]" : ""}
      label={editing ? "Close" : "Back"}
      onClick={() => {
        setConversationInput(null);
        setConversationError("");
        if (editing) onBack();
        else if (conversational) {
          setMode(null);
          setStep(0);
          setQuestionIndex(0);
          setAttempts([]);
          setError("");
          setErrors({});
          onConversationModeChange?.(false);
        } else if (step > 0) {
          setStep(step - 1);
          setQuestionIndex(0);
        } else onBack();
      }} />}
    <PillButton type="submit" isLoading={busy} className={`flex-1 ${editing ? "!h-9 !rounded-lg !py-2 !text-[13px]" : ""}`}>
      {editing ? "Save profile" : conversational ? finishing ? "Send answer and finish" : "Send answer" : finishing ? "Save" : "Continue"}
    </PillButton>
  </div>;

  if (!editing && step > 0 && mode === null) return <div className="flex flex-col gap-6">
    <StepHeader step={section.key === "basic" ? "account" : section.key} title="How would you like to complete your profile?" subtitle="Choose a form or a guided conversation for the remaining steps." />
    <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Choose onboarding mode">
      {(["manual", "conversation"] as const).map((option) => <button key={option} type="button"
        onClick={() => {
          setMode(option);
          onConversationModeChange?.(option === "conversation");
          setError("");
          const checkpoint = resumeCheckpoint.current;
          if (option === "conversation" && checkpoint && checkpoint.step > 0) {
            const resumed = startConversationStep(
              checkpoint.stepDone ? Math.min(checkpoint.step + 1, sections.length - 1) : checkpoint.step,
              checkpoint.history,
              checkpoint.details,
            );
            if (resumed && !resumed.readyToFinish && resumed.step === checkpoint.step &&
              resumed.questionIndex === checkpoint.questionIndex) setConversationInput(checkpoint.input);
          } else if (option === "conversation") startConversationStep(1, []);
          resumeCheckpoint.current = null;
        }} className="rounded-2xl border border-[#C9BEEB] bg-white p-5 text-left hover:border-[#5F4DB2] hover:bg-[#F8F5FF]">
        {option === "manual" ? <ListChecks className="mb-3 h-6 w-6 text-[#5F4DB2]" aria-hidden="true" /> : <MessageCircle className="mb-3 h-6 w-6 text-[#5F4DB2]" aria-hidden="true" />}
        <span className="block font-semibold text-[#5F4DB2]">{option === "manual" ? "Manual Form" : "Conversational Mode"}</span>
        <span className="mt-2 block text-sm text-[#5F6B80]">{option === "manual" ? "Fill in your details in the familiar form." : "Answer one question at a time. Type or choose a suggestion."}</span>
      </button>)}
    </div>
    <StudentBackButton label="Back" onClick={() => setStep(0)} />
  </div>;

  return (
    <form
      ref={formRef}
      noValidate
      className={`flex flex-col ${conversational ? "h-full min-h-0 gap-3" : "gap-6"} ${editing ? "font-sans text-[13px] leading-5" : ""}`}
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const pendingLocation = locationInput.trim();
        const savedLocations = Array.isArray(draft.preferred_locations)
          ? draft.preferred_locations
          : [];
        const locationDraft =
          pendingLocation &&
            savedLocations.length < 5 &&
            !savedLocations.some(
              (location) => location.toLowerCase() === pendingLocation.toLowerCase(),
            )
            ? { ...draft, preferred_locations: [...savedLocations, pendingLocation] }
            : draft;
        const submittedDraft = { ...locationDraft };
        if (!conversational) {
          for (const [key, raw] of Object.entries(salaryText)) {
            const salaryField = allFields.find((field) => field.key === key);
            if (salaryField && !visibleCareerField(salaryField, submittedDraft)) continue;
            if (!raw.trim()) {
              submittedDraft[key] = null;
              continue;
            }
            const parsed = parseSalaryLpa(raw, draft[key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency"]);
            if (parsed.error) {
              setErrors((current) => ({ ...current, [key]: parsed.error }));
              setErrorScroll([`career-${key}`]);
              return;
            }
            submittedDraft[key] = parsed.value!;
          }
        }
        let employmentDetails = submittedDraft;
        const skipping = conversational && skipQuestion.current;
        skipQuestion.current = false;
        if (conversational && currentField) {
          const parsed = parseConversationAnswer(currentField, skipping ? "" : answerText, fieldRequired(currentField, draft), draft);
          if (parsed.error) {
            const message = `Sorry, ${parsed.error.charAt(0).toLowerCase()}${parsed.error.slice(1)}`;
            setConversationError(message);
            setAttempts((list) => [...list, { key: currentField.key, answer: answerText, message }]);
            setConversationInput("");
            setErrorScroll(["conversation-answer"]);
            return;
          }
          employmentDetails = applyCareerAnswer(draft, currentField.key, parsed.value!);
        }
        const nextErrors: Record<string, string> = Object.fromEntries(Object.entries({...taxonomyErrors(employmentDetails), ...educationErrors(employmentDetails)}).filter(([key]) => activeFields.some((field) => field.key === key)));
        for (const field of activeFields)
          if (
            fieldRequired(field, employmentDetails) &&
            ((employmentDetails[field.key] === null || employmentDetails[field.key] === undefined || employmentDetails[field.key] === "") ||
              (Array.isArray(employmentDetails[field.key]) &&
                !(employmentDetails[field.key] as string[]).length))
          )
            nextErrors[field.key] = "This field is required.";
        if (
          activeFields.some((field) => field.key === "phone") &&
          employmentDetails.phone &&
          !/^\+[1-9]\d{7,14}$/.test(String(employmentDetails.phone))
        )
          nextErrors.phone = "Enter a valid mobile number for the selected country.";
        if (showIdentityFields && !fullName.trim())
          nextErrors.full_name = "Enter your full name.";
        if (
          activeFields.some((field) => field.key === "experience_years") &&
          employmentDetails.work_status === "EXPERIENCED" &&
          (typeof employmentDetails.experience_years !== "number" ||
            !Number.isInteger(employmentDetails.experience_years) ||
            employmentDetails.experience_years < 0 ||
            employmentDetails.experience_years > 60)
        )
          nextErrors.experience_years = "Enter a whole number from 0 to 60.";
        if (
          activeFields.some((field) => field.key === "experience_months") &&
          employmentDetails.work_status === "EXPERIENCED" &&
          (typeof employmentDetails.experience_months !== "number" ||
            !Number.isInteger(employmentDetails.experience_months) ||
            employmentDetails.experience_months < 0 ||
            employmentDetails.experience_months > 11)
        )
          nextErrors.experience_months = "Enter a whole number from 0 to 11.";
        if (
          activeFields.some((field) => field.key === (conversational ? "experience_months" : "experience_years")) &&
          employmentDetails.work_status === "EXPERIENCED" &&
          !Number(employmentDetails.experience_years) &&
          !Number(employmentDetails.experience_months) &&
          !nextErrors.experience_years &&
          !nextErrors.experience_months
        )
          nextErrors[conversational ? "experience_months" : "experience_years"] =
            "Enter at least one month of experience, or choose fresher.";
        if (!editing && finishing) {
          for (const field of allFields) {
            if (!visibleCareerField(field, employmentDetails) && !(serverRequiresSkills && field.key === "key_skills")) continue;
            const value = employmentDetails[field.key];
            const answer = isProfileSalary(field.key) ? salaryInputFromRupees(value) : Array.isArray(value) ? value.join(", ") : String(value ?? "");
            const validation = parseConversationAnswer(field, answer, fieldRequired(field, employmentDetails), employmentDetails);
            if (validation.error) nextErrors[field.key] = validation.error;
          }
          if (employmentDetails.work_status === "EXPERIENCED" && !Number(employmentDetails.experience_years) && !Number(employmentDetails.experience_months))
            nextErrors.experience_months = "Enter at least one month of experience, or choose fresher.";
          if (!fullName.trim())
            nextErrors.full_name = "Enter your full name.";
        }
        if (
          !editing && finishing &&
          Object.keys(nextErrors).some((key) =>
            key === "full_name" ||
            allFields.some((field) => field.key === key && (field.section !== section.key || (conversational && key !== currentField?.key))),
          )
        ) {
          showMissingFields(Object.keys(nextErrors), employmentDetails);
          return;
        }
        for (const field of activeFields) {
          const value = employmentDetails[field.key];
          if (value === null || value === undefined || value === "") continue;
          const dated = field.key === "employment_start" || field.key === "employment_end" || field.key === "starting_year" || field.key === "passing_year";
          // Words are checked for length only: an old answer the server still
          // takes must not stop an edit beside it.
          const long = Array.isArray(value) ? value.length > 100 || value.some((item) => item.length > 80) : field.type === "text" && String(value).length > 300;
          if (!dated && !long && field.key !== "team_size_managed") continue;
          const validation = parseConversationAnswer(field, Array.isArray(value) ? value.join(", ") : String(value), false, employmentDetails);
          if (validation.error) nextErrors[field.key] = validation.error;
        }
        setErrors(nextErrors);
        if (Object.keys(nextErrors).length) {
          setErrorScroll(conversational
            ? ["conversation-answer"]
            : Object.keys(nextErrors).map((key) => key === "full_name" ? "career-full-name" : `career-${key}`));
          if (conversational) {
            const message = `Sorry, ${Object.values(nextErrors)[0]}`;
            setConversationError(message);
            if (currentField) setAttempts((list) => [...list, { key: currentField.key, answer: answerText, message }]);
            setConversationInput("");
          }
          return;
        }
        setError("");
        setConversationError("");
        setAttempts([]);
        setDraft(employmentDetails);
        setLocationInput("");
        let acceptedHistory = conversationHistory;
        if (conversational && currentField) {
          const value = employmentDetails[currentField.key];
          const answer = isProfileSalary(currentField.key) ? formatSalaryLpaFromRupees(value, draft[currentField.key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency"]) : currentField.options.find((option) => option.value === value)?.label ??
            (Array.isArray(value) ? value.join(", ") : String(value ?? ""));
          acceptedHistory = [
            ...conversationHistory.filter((item) => item.key !== currentField.key),
            {
              key: currentField.key, step, questionIndex: currentQuestionIndex,
              question: conversationQuestion(currentField, draft), answer: skipping ? "Skipped for now" : answer || "Skipped for now"
            },
          ].sort((left, right) => left.step - right.step || left.questionIndex - right.questionIndex);
          setConversationHistory(acceptedHistory);
        }
        if (!editing && !finishing) {
          if (conversational) {
            if (storageKey) writeOnboardingDraft(storageKey, {
              details: employmentDetails, fullName, mode, step,
              questionIndex: currentQuestionIndex,
              stepDone: false,
              history: acceptedHistory,
              input: null,
            });
            setThinking(true);
            transitionTimer.current = setTimeout(() => {
              startConversationStep(step, acceptedHistory, employmentDetails);
              setConversationInput(null);
              setThinking(false);
            }, 550);
          } else {
            setStep(step + 1);
            setQuestionIndex(0);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
          return;
        }
        setFinalSaving(true);
        try {
          if ((showIdentityFields || (!editing && finishing)) && fullName.trim() !== identity.data?.fullName)
            await saveName(fullName.trim()).unwrap();
          const detailsToSave =
            editing && !editingAll
              ? {
                ...saved.data?.details,
                ...Object.fromEntries(
                  allFields
                    .filter((field) =>
                      editSection === "headline"
                        ? field.key === "headline"
                        : field.section === section.key &&
                        field.key !== "headline"
                    )
                    .map((field) => [field.key, employmentDetails[field.key]]),
                ),
              }
              : employmentDetails;
          const cleanedDetails = careerDetailsForSave(detailsToSave);
          if (serverRequiresSkills)
            cleanedDetails.key_skills = detailsToSave.key_skills;
          const result = await save({
            expected_details_revision: editing ? saved.data?.details_revision : undefined,
            details: cleanedDetails,
            resume_filename: selectedFilename ?? resumeFilename,
            resume_version_id:
              selectedVersionId ??
              resumeVersionId ??
              saved.data?.resume_version_id,
            complete: editing
              ? Boolean(saved.data?.completed)
              : finishing,
          }).unwrap();
          if (!editing) {
            completed.current = true;
            if (storageKey) clearOnboardingDraft(storageKey);
          }
          onDone(result);
        } catch (failure) {
          const missing = incompleteCareerFields(failure);
          if (missing.length && showMissingFields(missing, employmentDetails)) return;
          setError(
            getApiErrorMessage(failure, "Check your details and try again."),
          );
        } finally {
          setFinalSaving(false);
        }
      }}
    >
      {(editing || !conversational) && <div>
        {editing ? (
          <p className="text-[13px] leading-5 text-[#3A4761]">
            Update your profile details below.
          </p>
        ) : (
          <StepHeader
            step={section.key === "basic" ? "account" : section.key}
            title={section.title}
            subtitle={selectedVersionId || resumeVersionId || saved.data?.resume_version_id
              ? "We filled what we could read from your resume. Review it and add anything missing."
              : "Add your details. Uploading a resume fills in most of them for you."}
          />
        )}
      </div>}
      {conversational && <ConversationPrompt
        thinking={thinking || saveState.isLoading || finalSaving}
        question={conversationQuestion(activeFields[0], draft)}
        history={conversationHistory.filter((item) =>
          (item.step < step || (item.step === step && item.questionIndex < currentQuestionIndex)) &&
          allFields.some((field) => field.key === item.key && visibleCareerField(field, draft)))
          .sort((left, right) => left.step - right.step || left.questionIndex - right.questionIndex)
          .map((item) => isProfileSalary(item.key) && /^\d+$/.test(item.answer)
            ? { ...item, answer: formatSalaryLpaFromRupees(Number(item.answer)) }
            : item)}
        disabled={busy}
        retryMessage={conversationError}
        attempts={attempts.filter((item) => item.key === currentField?.key)}
        onEdit={(answer) => {
          setStep(answer.step);
          const visible = allFields.filter((field) => field.section === sections[answer.step].key &&
            (visibleCareerField(field, draft) || (serverRequiresSkills && field.key === "key_skills")));
          setQuestionIndex(Math.max(0, visible.findIndex((field) => field.key === answer.key)));
          setConversationHistory((history) => history.filter((item) =>
            item.step < answer.step || (item.step === answer.step && item.questionIndex < answer.questionIndex)));
          setAttempts([]);
          setError("");
          setConversationError("");
          setConversationInput(null);
        }}
      >
        <fieldset disabled={busy} className="mt-4 space-y-4">
          {currentField && <>
            {currentField.options.length > 0 && <div role="group" aria-label={`Suggested answers for ${currentField.label}`} className="flex flex-wrap gap-2">
              {currentField.options.map((option) => <button key={option.value} type="button"
                aria-pressed={answerText === option.label}
                onClick={() => {
                  setConversationInput(option.label);
                  setConversationError("");
                  // Submit after React has rendered the selected answer.
                  setTimeout(() => formRef.current?.requestSubmit(), 0);
                }}
                className={`rounded-full border px-4 py-2.5 text-sm font-medium ${answerText === option.label ? "border-[#5F4DB2] bg-[#F1EAF7] text-[#4A3E8F]" : "border-[#C9BEEB] bg-white text-[#3A4761] hover:border-[#5F4DB2]"}`}
              >{option.label}</button>)}
            </div>}
            {isProfileSalary(currentField.key) && <SelectDropdown ariaLabel="Salary currency"
              value={String(draft[currentField.key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency"] ?? "INR")}
              onChange={(currency) => update(currentField.key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency", currency)}
              options={[{value:"INR",label:"\u20b9 INR"},{value:"USD",label:"$ USD"}]}
              containerClassName="!w-[108px] shrink-0" className="!h-12" />}
            <label htmlFor="conversation-answer" className="sr-only">{profileFieldLabel(currentField.key, currentField.label, draft)}</label>
            {isEducationKey(currentField.key) ? (
              <EducationField fieldKey={currentField.key} id="conversation-answer" label={currentField.label} details={draft} invalid={Boolean(conversationError)}
                onChange={(next) => {setDraft(next); setConversationInput(String(next[currentField.key] || "")); setConversationError("");}} />
            ) : isTaxonomyKey(currentField.key) ? (
              <TaxonomyField fieldKey={currentField.key} id="conversation-answer" label={currentField.label} details={draft} invalid={Boolean(conversationError)}
                onChange={(next) => { setDraft(next); setConversationInput(String(next[currentField.key] || "")); setConversationError(""); }} />
            ) : currentField.type === "month" ? (
              <MonthYearSelect
                key={currentField.key}
                id="conversation-answer"
                label={currentField.label}
                value={answerText}
                after={currentField.key === "employment_end" ? String(draft.employment_start || "") : undefined}
                disabled={currentField.key === "employment_end" && !draft.employment_start}
                onChange={setConversationInput}
                invalid={Boolean(conversationError)}
                describedBy={conversationError ? "conversation-retry" : undefined}
              />
            ) : currentField.type === "tel" ? (
              <PhoneNumberInput
                id="conversation-answer"
                variant="student"
                value={answerText}
                onChange={setConversationInput}
                ariaLabel={currentField.label}
                ariaInvalid={Boolean(conversationError)}
                ariaDescribedBy={conversationError ? "conversation-retry" : undefined}
                inputClassName={`${fieldClass} bg-white ${fieldBorder(Boolean(conversationError))}`}
              />
            ) : (
              <input id="conversation-answer" type="text" value={isProfileSalary(currentField.key) ? formatSalaryInput(answerText, draft[currentField.key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency"]) : answerText}
                inputMode={isProfileSalary(currentField.key) ? "decimal" : currentField.type === "number" ? "numeric" : "text"}
                placeholder={isProfileSalary(currentField.key) ? "Enter the full annual amount" : currentField.type === "list" ? "Type answers separated by commas" : "Type your answer here…"}
                aria-invalid={Boolean(conversationError)} aria-describedby={conversationError ? "conversation-retry" : undefined}
                className={`${fieldClass} bg-white ${fieldBorder(Boolean(conversationError))}`}
                onChange={(event) => isProfileSalary(currentField.key) ? formatSalaryChange(event.currentTarget, currentField.key, setConversationInput) : setConversationInput(event.target.value)} />
            )}
            {!fieldRequired(currentField, draft) && <div className="flex justify-end">
              <button type="button" disabled={busy} className="text-xs text-[#5F6B80] underline underline-offset-4 hover:text-[#5F4DB2] disabled:opacity-50"
                onClick={(event) => { skipQuestion.current = true; event.currentTarget.form?.requestSubmit(); }}>Skip this question</button>
            </div>}
          </>}
          {actionRow}
        </fieldset>
      </ConversationPrompt>}
      <ResumeNameNotice message={selectedVersionId ? selectedIntakeState.data?.resume_name_notice : saved.data?.resume_name_notice} />
      {error && (
        <p
          role="alert"
          className="flex gap-2 rounded-xl bg-red-50 p-4 text-sm text-red-700"
        >
          <AlertCircle size={18} className="shrink-0" />
          {error}
        </p>
      )}
      {!conversational && <fieldset disabled={busy} className="grid min-w-0 gap-6">
        {!editing && section.key === "basic" && (
          <Field
            id="career-resume"
            label="Upload your resume"
            hint="Read your PDF or DOCX to fill the fields below, or enter your details yourself."
          >
            <div className="flex items-center gap-2">
              <input
                id="career-resume"
                type="file"
                accept=".pdf,.docx"
                disabled={busy}
                className={`${fieldClass} flex-1 text-[13px]`}
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setError("");
                  try {
                    const preview = await previewSelectedResume(file).unwrap();
                    const version = await intakeSelectedResume(file).unwrap();
                    const filled = {
                      ...draft,
                      ...Object.fromEntries(
                        Object.entries(preview.details).filter(
                          ([, value]) =>
                            value !== "" &&
                            value !== null &&
                            (!Array.isArray(value) || value.length),
                        ),
                      ),
                    };
                    setDraft(filled);
                    setSelectedVersionId(version.resume_version_id);
                    setSelectedFilename(file.name);
                    if (!fullName && preview.full_name)
                      setFullName(preview.full_name);
                    setListText({});
                    setSalaryText({});
                    await save({
                      details: careerDetailsForSave(filled),
                      resume_version_id: version.resume_version_id,
                      resume_filename: file.name,
                      complete: false,
                    }).unwrap();
                  } catch (failure) {
                    setError(
                      getApiErrorMessage(
                        failure,
                        "Your resume could not be read. Try again or enter your details.",
                      ),
                    );
                  }
                }}
              />
              {(selectedFilename || resumeFilename || saved.data?.resume_filename) && (
                <button
                  type="button"
                  aria-label="Remove resume"
                  disabled={busy}
                  onClick={() => {
                    setSelectedVersionId(undefined);
                    setSelectedFilename(undefined);
                    const fileEl = document.getElementById("career-resume") as HTMLInputElement | null;
                    if (fileEl) fileEl.value = "";
                  }}
                  className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-[16px] border-[1.5px] border-[#E7E0D4] bg-white text-[#0A1931] hover:bg-[#F7F4EC] disabled:opacity-50"
                >
                  <X size={18} />
                </button>
              )}
            </div>
            {(selectedPreviewState.isLoading ||
              selectedIntakeState.isLoading) && (
                <p role="status" className="text-[13px] text-[#5F4DB2]">
                  Reading your resume and filling your details…
                </p>
              )}
          </Field>
        )}
        {editingAll && (
          <h3 className="text-[16px] font-semibold text-[#0A1931]">
            Basic details
          </h3>
        )}
        {showIdentityFields && (
          <>
            <Field
              id="career-full-name"
              label="Full name *"
              error={errors.full_name}
            >
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#3A4761]"
                  aria-hidden="true"
                />
                <input
                  id="career-full-name"
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  aria-invalid={Boolean(errors.full_name)}
                  aria-describedby={errors.full_name ? "career-full-name-error" : undefined}
                  className={`${fieldClass} ${modalFieldClass} ${fieldBorder(Boolean(errors.full_name))} !pl-12`}
                />
              </div>
            </Field>
            <Field
              id="career-email"
              label="Email ID"
              hint="Your verified account email."
            >
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#3A4761]"
                  aria-hidden="true"
                />
                <input
                  id="career-email"
                  type="email"
                  readOnly
                  value={email || account.data?.email || ""}
                  className={`${fieldClass} ${modalFieldClass} border-[#E7E0D4] !pl-12 !bg-[#F3F4F6] !text-[#6B7280] cursor-not-allowed`}
                />
              </div>
            </Field>
          </>
        )}
        {activeFields.map((field, index) => {
          if (field.key === "experience_months") return null;
          if (field.key === "experience_years") return (
            <ExperienceFields key={field.key} details={draft} errors={errors} compact={editing}
              onChange={(key, value) => update(key, value)} />
          );
          const value = draft[field.key];
          const id = `career-${field.key}`;
          return (
            <Fragment key={field.key}>
              {editingAll &&
                field.section !== "basic" &&
                field.section !== activeFields[index - 1]?.section && (
                  <h3 className="text-[16px] font-semibold text-[#0A1931]">
                    {sections.find((item) => item.key === field.section)?.title}
                  </h3>
                )}
              <Field
                id={id}
                label={`${field.key === "notice_period" ? "Notice Period" : profileFieldLabel(field.key, field.label, draft)}${fieldRequired(field, draft) ? " *" : ""}`}
                error={errors[field.key]}
                optional={false}
                hint={
                  field.type === "list"
                    ? field.key === "preferred_locations"
                      ? "Add up to five preferred work locations."
                      : "Separate skills with commas."
                    : field.type === "month"
                      ? "Month and year"
                      : field.key === "passing_year" && draft.starting_year
                        ? `Graduation must be by ${maxPassingYear}, within ${educationYearSpan} years of your starting year.`
                        : undefined
                }
              >
                {field.key === "notice_period" && draft.currently_employed === "NO" ? (
                  <AppSelect id={id} disabled value="IMMEDIATE" ariaLabel="Notice Period" options={[{value: "IMMEDIATE", label: "Immediate"}]} onChange={() => {}} variant="student"
                    className="[&>button]:h-[54px] [&>button]:rounded-[16px] [&>button]:border-[1.5px] [&>button]:px-4" />
                ) : isEducationKey(field.key) ? (
                  <EducationField compact={editing} fieldKey={field.key} id={id} label={field.label} details={draft} invalid={Boolean(errors[field.key])} onChange={(next) => {setDraft(next); setErrors((current) => ({...current, [field.key]: ""}));}} />
                ) : isTaxonomyKey(field.key) ? (
                  <TaxonomyField compact={editing} fieldKey={field.key} id={id} label={profileFieldLabel(field.key, field.label, draft)} details={draft} invalid={Boolean(errors[field.key])}
                    onChange={(next) => { setDraft(next); setErrors((current) => ({ ...current, [field.key]: "" })); }} />
                ) : field.type === "select" ? (
                  <AppSelect
                    id={id}
                    value={String(value || (field.key === "currently_employed" ? "NO" : ""))}
                    onChange={(v) => update(field.key, v)}
                    options={[{ value: "", label: "Select" }, ...field.options]}
                    ariaLabel={field.label}
                    ariaInvalid={Boolean(errors[field.key])}
                    ariaDescribedBy={errors[field.key] ? `${id}-error` : undefined}
                    menuPlacement="auto"
                    portal
                    variant={editing ? "student-compact" : "student"}
                    className={`[&>button]:h-[54px] [&>button]:rounded-[16px] [&>button]:border-[1.5px] [&>button]:px-4 [&>button>span]:font-medium ${editing ? "[&>button]:!h-10 [&>button]:!rounded-lg [&>button]:!border [&>button]:!px-3" : ""}`}
                  />
                ) : field.key === "preferred_locations" ? (
                  <div className="space-y-3">
                    <div className="relative">
                      <CityCombobox
                        id={id}
                        value={locationInput}
                        disabled={Array.isArray(value) && value.length >= 5}
                        placeholder="Search a city to add"
                        invalid={Boolean(errors[field.key])}
                        describedBy={errors[field.key] ? `${id}-error` : `${id}-hint`}
                        inputClassName={`${fieldClass} ${modalFieldClass} ${fieldBorder(Boolean(errors[field.key]))} pr-14`}
                        onChange={setLocationInput}
                        onSelectCity={(picked) => addPreferredLocation(picked.label)}
                        onEnter={() => addPreferredLocation()}
                      />
                      <button
                        type="button"
                        onClick={() => addPreferredLocation()}
                        disabled={!locationInput.trim() || (Array.isArray(value) && value.length >= 5)}
                        aria-label="Add work location"
                        className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-xl text-[#5F4DB2] hover:bg-[#F1EAF7] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Plus size={20} />
                      </button>
                    </div>
                    {Array.isArray(value) && value.length > 0 && (
                      <ul className="flex flex-wrap gap-2" aria-label="Selected work locations">
                        {value.map((location, index) => (
                          <li key={`${location}-${index}`} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#C9BEEB] bg-[#F1EAF7] px-3 py-1.5 text-[13px] font-medium text-[#4A3E8F]">
                            <span className="truncate">{location}</span>
                            <button
                              type="button"
                              onClick={() => update(field.key, value.filter((_, itemIndex) => itemIndex !== index))}
                              aria-label={`Remove ${location}`}
                              className="shrink-0 rounded-full p-0.5 hover:bg-[#E5DCF5]"
                            >
                              <X size={14} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : field.type === "month" ? (
                  <MonthYearSelect
                    id={id}
                    label={field.label}
                    value={String(value ?? "")}
                    after={field.key === "employment_end" ? String(draft.employment_start || "") : undefined}
                    disabled={field.key === "employment_end" && !draft.employment_start}
                    onChange={(next) => update(field.key, next)}
                    invalid={Boolean(errors[field.key])}
                    describedBy={errors[field.key] ? `${id}-error` : `${id}-hint`}
                    compact={editing}
                  />
                ) : field.key === "phone" ? (
                  <PhoneNumberInput
                    id={id}
                    variant={editing ? "student-compact" : "student"}
                    value={String(value ?? "")}
                    onChange={(next) => update(field.key, next)}
                    ariaInvalid={Boolean(errors[field.key])}
                    ariaDescribedBy={errors[field.key] ? `${id}-error` : undefined}
                    inputClassName={`${fieldClass} ${editing ? "!px-3 !py-2.5 !text-[13px] !leading-5" : ""} ${fieldBorder(Boolean(errors[field.key]))}`}
                  />
                ) : field.key === "starting_year" ? (
                  <AppSelect
                    id={id}
                    value={value != null && value !== "" ? String(value) : ""}
                    onChange={(v) => update(field.key, v ? Number(v) : null)}
                    options={[
                      { value: "", label: "Select year" },
                      ...Array.from({ length: new Date().getFullYear() - OLDEST_STUDY_YEAR + 1 }, (_, i) => {
                        const yr = String(new Date().getFullYear() - i);
                        return { value: yr, label: yr };
                      }),
                    ]}
                    ariaLabel={field.label}
                    ariaInvalid={Boolean(errors[field.key])}
                    ariaDescribedBy={errors[field.key] ? `${id}-error` : undefined}
                    menuPlacement="auto"
                    portal
                    scrollToSelectedOnOpen
                    variant={editing ? "student-compact" : "student"}
                    className={`[&>button]:h-[54px] [&>button]:rounded-[16px] [&>button]:border-[1.5px] [&>button]:px-4 [&>button>span]:font-medium ${editing ? "[&>button]:!h-10 [&>button]:!rounded-lg [&>button]:!border [&>button]:!px-3" : ""}`}
                  />
                ) : field.key === "passing_year" ? (
                  <AppSelect
                    id={id}
                    value={value != null && value !== "" ? String(value) : ""}
                    onChange={(v) => update(field.key, v ? Number(v) : null)}
                    options={(() => {
                      const currentYear = new Date().getFullYear();
                      const topYear = draft.starting_year
                        ? Math.min(currentYear + 7, Number(draft.starting_year) + educationYearSpan)
                        : currentYear + 7;
                      const bottomYear = draft.starting_year
                        ? Number(draft.starting_year)
                        : OLDEST_STUDY_YEAR;
                      const opts = [{ value: "", label: "Select year" }];
                      for (let y = topYear; y >= bottomYear; y--) {
                        opts.push({ value: String(y), label: String(y) });
                      }
                      return opts;
                    })()}
                    ariaLabel={field.label}
                    ariaInvalid={Boolean(errors[field.key])}
                    ariaDescribedBy={errors[field.key] ? `${id}-error` : undefined}
                    menuPlacement="auto"
                    portal
                    scrollToSelectedOnOpen
                    variant={editing ? "student-compact" : "student"}
                    className={`[&>button]:h-[54px] [&>button]:rounded-[16px] [&>button]:border-[1.5px] [&>button]:px-4 [&>button>span]:font-medium ${editing ? "[&>button]:!h-10 [&>button]:!rounded-lg [&>button]:!border [&>button]:!px-3" : ""}`}
                  />
                ) : isProfileSalary(field.key) ? (
                  <input
                    id={id}
                    type="text"
                    inputMode="decimal"
                    value={formatSalaryInput(salaryText[field.key] ?? salaryInputFromRupees(value), draft[field.key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency"])}
                    placeholder="Enter annual amount"
                    aria-invalid={Boolean(errors[field.key])}
                    aria-describedby={errors[field.key] ? `${id}-error` : undefined}
                    className={`${fieldClass} ${modalFieldClass} ${fieldBorder(Boolean(errors[field.key]))}`}
                    onChange={(event) => formatSalaryChange(event.currentTarget, field.key, (raw) => {
                      setSalaryText((current) => ({ ...current, [field.key]: raw }));
                      if (!raw.trim()) update(field.key, null);
                      else {
                        const parsed = parseSalaryLpa(raw, draft[field.key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency"]);
                        if (!parsed.error) update(field.key, parsed.value!);
                      }
                    })}
                  />
                ) : field.key === "current_city" ? (
                  <CityCombobox
                    id={id}
                    value={String(value ?? "")}
                    placeholder="Search your city, e.g. Pune"
                    invalid={Boolean(errors[field.key])}
                    describedBy={errors[field.key] ? `${id}-error` : undefined}
                    inputClassName={`${fieldClass} ${modalFieldClass} ${fieldBorder(Boolean(errors[field.key]))}`}
                    onChange={(next) => update(field.key, next)}
                  />
                ) : (
                  <div className="relative">
                    <input
                      id={id}
                      type={field.type === "list" ? "text" : field.type}
                      placeholder={profileFieldLabel(field.key, field.label, draft)}
                      value={field.type === "list" ? (listText[field.key] ?? (Array.isArray(value) ? value.join(", ") : "")) : String(value ?? "")}
                      min={field.key === "passing_year" && draft.starting_year ? Number(draft.starting_year) : field.key === "experience_years" ? 0 : field.key.endsWith("year") ? 1950 : 0}
                      max={
                        field.key === "experience_months"
                          ? 11
                          : field.key === "experience_years"
                            ? 60
                            : field.key === "starting_year"
                              ? new Date().getFullYear()
                              : field.key === "passing_year"
                                ? maxPassingYear
                                : undefined
                      }
                      step={field.key.startsWith("experience_") ? 1 : undefined}
                      aria-invalid={Boolean(errors[field.key])}
                      aria-describedby={
                        errors[field.key] ? `${id}-error` : undefined
                      }
                      className={`${fieldClass} ${modalFieldClass} ${fieldBorder(Boolean(errors[field.key]))}`}
                      onChange={(event) => {
                        const raw = event.target.value;
                        if (field.type === "list") {
                          setListText((current) => ({
                            ...current,
                            [field.key]: raw,
                          }));
                          update(
                            field.key,
                            raw
                              .split(",")
                              .map((item) => item.trim())
                              .filter(Boolean),
                          );
                        } else
                          update(
                            field.key,
                            field.type === "number"
                              ? raw === ""
                                ? field.key.startsWith("experience_")
                                  ? 0
                                  : null
                                : Number(raw)
                              : raw,
                          );
                      }}
                    />
                  </div>
                )}
              </Field>
            </Fragment>
          );
        })}
      </fieldset>}
      {(editingAll || activeFields.some((field) => field.key === "gender")) && (
        <p className="flex items-center gap-2 text-xs text-[#5F6B80]">
          <CheckCircle2 size={16} />
          Gender does not affect your Bharatpath Score.
        </p>
      )}
      {!conversational && actionRow}
    </form>
  );
}

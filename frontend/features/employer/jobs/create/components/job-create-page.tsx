"use client";

import { useGetEmployerReferenceQuery } from "@/store/employer/settings";
import {
  Chips,
  Degrees,
  DescriptionEditor,
  Interviews,
  PayExtras,
  Requirements,
  Schedule,
  suggestions,
  titles,
} from "./posting-fields";
import { useRecovery, Stepper, Review, DuplicateCheck } from "./composer-tools";
import { WorkLocation } from "./work-location";
import type { Posting } from "@/features/jobs/posting";
import { validateJob, errorStep } from "../schemas/job.schema";
import { humanizeCode } from "@/lib/format/labels";
import {
  Copy,
  Eye,
  Loader2,
  LockKeyhole,
  UsersRound,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

import { usePageHeader } from "@/components/layout/header-context";
import { DatePicker } from "@/components/ui/date-time-picker";
import { Modal } from "@/components/ui/modal";
import { useConfirmDialog } from "@/features/employer/components/use-confirm-dialog";
import {
  EDUCATION_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  JobDescriptionView,
  JOB_TYPE_LABELS,
  NOTICE_PERIOD_LABELS,
  SHIFT_LABELS,
  TRAVEL_LABELS,
  type WorkShift,
  type WorkTravel,
  optionsOf,
  RELOCATION_LABELS,
  SALARY_PERIOD_LABELS,
  SALARY_TYPE_LABELS,
  TIMELINE_LABELS,
  VISIBILITY_LABELS,
  WORK_MODE_LABELS,
  type ApplicationMethod,
  type EmploymentKind,
  type HiringTimeline,
  type JobType,
  type MinimumEducation,
  type NoticePeriod,
  type Priority,
  type Relocation,
  type SalaryPeriod,
  type SalaryType,
  type Visibility,
} from "@/features/jobs";
import { getApiErrorCode, getApiErrorMessage, getApiErrorParams } from "@/lib/api/error-message";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";

import { useJobCreateForm } from "../hooks/use-job-create-form";
import {
  hasThreshold,
  previewThreshold,
  reachSentence,
  sliderMax,
  THRESHOLD_MIN,
  THRESHOLD_STEP,
} from "../threshold";
import type { CreateJobFormValues } from "../types";
import { jobViewFromForm } from "../../job-view-data";
import {
  CheckboxRow,
  ChoiceGroup,
  Field,
  FieldGrid,
  inputClasses,
  invalidClasses,
  LinesInput,
  NumberInput,
  SectionCard,
  SectionTitle,
  SelectInput,
  TagInput,
  TextInput,
} from "./job-form-fields";
import { JobSkillsField } from "./job-skills-field";
import { ApplicationInfoHint } from "./application-info-hint";
import { ScreeningQuestionsField } from "./screening-questions-field";
import { JobFormInterview } from "@/features/employer/ai-interviews/job-form-interview";
import { useGetInterviewPricesQuery } from "@/store/employer/ai-interviews";
import {
  useCloseEmployerJobMutation,
  useCreateEmployerJobMutation,
  usePauseEmployerJobMutation,
  usePublishEmployerJobMutation,
  usePreviewEmployerJobThresholdQuery,
  useUpdateEmployerJobMutation,
} from "@/store/employer/jobs";
import { CityCombobox } from "@/components/ui/city-combobox";
import { useGetEmployerOrganisationQuery } from "@/store/employer/settings";
import type { ApiJobStatus, JobWorkMode } from "../../types";
import { BackLink } from "@/components/common/back-link";

const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const MAX_SKILL_YEARS_ROWS = 50;

/** Why the job was refused. Only the server compares the whole posting, so for
 * details that disagree its own reason is the one that says what to change. */
function jobRefusal(error: unknown, fallback: string): string {
  const reason = getApiErrorParams(error)?.reason;
  if (getApiErrorCode(error) !== "job_details_invalid" || typeof reason !== "string" || !reason) {
    return getApiErrorMessage(error, fallback);
  }
  // Some of its reasons are written as a phrase, not a sentence.
  return `${reason[0].toUpperCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? "" : "."}`;
}

export interface JobCreatePageProps {
  initialValues?: CreateJobFormValues;
  heading?: string;
  jobId?: string;
  jobStatus?: ApiJobStatus;
  /** Which of the four steps to open on. */
  initialStep?: number;
}

export function JobCreatePage({
  initialValues,
  heading = "Create job",
  jobId,
  jobStatus,
  initialStep = 1,
}: JobCreatePageProps) {
  const router = useRouter();
  // Cached query data can be available before this server-rendered tree hydrates.
  const hasHydrated = useSyncExternalStore(
    subscribeToHydration,
    getClientSnapshot,
    getServerSnapshot,
  );
  const [statusOverride, setStatusOverride] = useState<
    ApiJobStatus | undefined
  >();
  const [previewOpen, setPreviewOpen] = useState(false);
  const currentStatus = statusOverride ?? jobStatus;
  const { confirm, dialog } = useConfirmDialog();
  const isEditing = Boolean(jobId);
  const isDraft = currentStatus === "DRAFT";
  const isPublished = currentStatus === "PUBLISHED";
  const isPaused = currentStatus === "PAUSED";
  const isClosed = currentStatus === "CLOSED";
  const isFormEditable = !isEditing || isDraft || isPaused;
  const canChangeToPublished = !isEditing || isDraft || isPaused;
  const disabled = !isFormEditable;

  const {
    values,
    setValues,
    setErrors,
    errors,
    setValue,
    setDetail,
    setScreeningQuestions,
    validate,
  } = useJobCreateForm(initialValues);
  const { details } = values;
  const [step, setStep] = useState(initialStep);
  const [newId, setNewId] = useState<string>();
  const recovery = useRecovery(values, jobId, isFormEditable);
  const { data: references } = useGetEmployerReferenceQuery();
  const posting = details.posting;
  const tips = suggestions(values.title);
  const patch = (update: Partial<Posting>) =>
    setValues((v) => ({
      ...v,
      details: { ...v.details, posting: { ...v.details.posting, ...update } },
    }));
  const extra = { p: posting, patch };
  const problems = validateJob(values);
  const go = (target: number) => {
    setStep(target);
    setErrors(target === 4 ? problems : {});
    window.requestAnimationFrame(() =>
      document
        .getElementById("composer-start")
        ?.scrollIntoView({ block: "start" }),
    );
  };
  const next = () => {
    const issues = Object.entries(problems).filter(
      ([k]) => errorStep(k) === step && !(k === "fee" && posting.candidate_fee),
    );
    if (issues.length) {
      setErrors(Object.fromEntries(issues));
      document.getElementById("composer-start")?.scrollIntoView();
      return;
    }
    go(step + 1);
  };
  const visibleIssues = Object.entries(problems).filter(
    ([k]) => step === 4 || errors[k],
  );
  const experienceRange = ["EXPERIENCED", "RANGE"].includes(posting.experience);
  const variableOnly = details.compensation.salary_type === "INCENTIVE_ONLY";
  const reachSkill = useDebouncedValue(
    details.skills.primary || values.skills[0],
    800,
  );
  const reachMonths = useDebouncedValue(
    Math.round(Number(values.experienceMin) * 12),
    800,
  );
  const { data: organisation } = useGetEmployerOrganisationQuery();
  const canPublish = hasHydrated && organisation?.kybStatus === "APPROVED";
  // Keep the slider responsive, but wait for one second of inactivity before
  // changing the query argument. An unchanged score keeps the same query.
  const debouncedMinScore = useDebouncedValue(values.minScore, 1_000);
  const { currentData: thresholdPreviewData, isError: reachError } =
    usePreviewEmployerJobThresholdQuery(
      {
        score: Math.max(700, previewThreshold(debouncedMinScore)),
        skill: reachSkill || undefined,
        months: reachMonths || undefined,
      },
      {
        skip: !isFormEditable || step !== 4,
      },
    );
  const thresholdPreview =
    hasHydrated && values.minScore === debouncedMinScore
      ? thresholdPreviewData
      : undefined;
  const isThresholdPreviewLoading =
    !thresholdPreview && isFormEditable && step === 4;
  const thresholdSet = step === 4;
  const [createJob, { isLoading: isCreating }] = useCreateEmployerJobMutation();
  const [updateJob, { isLoading: isUpdating }] = useUpdateEmployerJobMutation();
  const [publish, { isLoading: isPublishing }] =
    usePublishEmployerJobMutation();
  const [pauseJob, { isLoading: isPausing }] = usePauseEmployerJobMutation();
  const [closeJob, { isLoading: isClosing }] = useCloseEmployerJobMutation();
  const isSaving =
    isCreating || isUpdating || isPublishing || isPausing || isClosing;

  // Empty while they are not on sale. A live or closed job keeps its own panel
  // on the job's page, because this form cannot be changed then.
  const { data: interviewOffers = [] } = useGetInterviewPricesQuery(undefined, {
    skip: !isFormEditable,
  });
  const showInterviews = isFormEditable && interviewOffers.length > 0;

  const [toast, setToast] = useState<string | null>(null);

  usePageHeader(
    heading,
    isClosed
      ? "Closed jobs cannot reopen. Duplicate this job to create a new posting"
      : "Set requirements once. Every applicant is matched against them",
  );

  const showToast = (message: string) => {
    setToast(message);

    window.setTimeout(() => setToast(null), 6000);
  };

  /** Open the step the first of these is on, mark them all, and say so. */
  const showProblems = (
    found: typeof problems,
    message: string,
    first = '[role="alert"], [aria-invalid="true"]',
  ) => {
    go(errorStep(Object.keys(found)[0]));
    setErrors(found);
    showToast(message);
    window.requestAnimationFrame(() => {
      document
        .querySelector(first)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  /** Validate, and if anything is wrong, say so and show the first one. */
  const checkForm = () => {
    if (validate()) return true;
    showProblems(
      problems,
      "Some required details are missing. Check the fields in red.",
    );
    return false;
  };

  const saveJob = async () => {
    // A draft may be unfinished, but the server takes none with a question it
    // refuses, and that question may be one of several.
    const questions = Object.entries(problems).filter(([key]) =>
      key.startsWith("screening."),
    );
    if (questions.length) {
      showProblems(
        Object.fromEntries(questions),
        "The job was not saved. Change or remove the question in red, then save again.",
        '[aria-invalid="true"]',
      );
      return;
    }
    const partial = Object.keys(problems).length > 0;
    if (partial && isPaused) {
      checkForm();
      return;
    }
    try {
      const draft = { ...values, partial };
      const target = jobId || newId;
      const result = target
        ? await updateJob({ id: target, values: draft }).unwrap()
        : await createJob(draft).unwrap();
      if (!jobId) setNewId(result.id);
      recovery.clear();
      showSuccessFeedback(
        posting.candidate_fee
          ? "Draft saved for fee review."
          : partial
            ? "Incomplete draft saved."
            : "Job saved.",
      );
      router.push("/employer/jobs");
    } catch (error) {
      showToast(
        jobRefusal(
          error,
          "Check your entries. Unfinished changes remain in this browser.",
        ),
      );
    }
  };

  /** AI Interviews are bought for a job, so this one has to exist first. */
  const saveForInterviews = async () => {
    try {
      const draft = { ...values, partial: Object.keys(problems).length > 0 };
      const target = jobId || newId;
      const saved = target
        ? await updateJob({ id: target, values: draft }).unwrap()
        : await createJob(draft).unwrap();
      recovery.clear();
      router.replace(`/employer/jobs/${saved.id}/edit?step=3#ai-interview`);
    } catch (error) {
      showToast(
        getApiErrorMessage(
          error,
          "The draft could not be saved. Your changes are still here.",
        ),
      );
    }
  };

  const publishJob = async () => {
    if (!canPublish) {
      return;
    }

    if (!validate()) {
      return;
    }

    try {
      const target = jobId || newId;
      const saved = target
        ? await updateJob({ id: target, values }).unwrap()
        : await createJob(values).unwrap();
      if (!jobId) setNewId(saved.id);
      const published = await publish(saved.id).unwrap();
      recovery.clear();
      setStatusOverride(published.status);
      showSuccessFeedback("Job published.");
      router.replace("/employer/jobs");
    } catch (error) {
      showToast(jobRefusal(error, "Could not publish the job"));
    }
  };

  const pauseCurrentJob = async () => {
    if (!jobId) return;

    try {
      const paused = await pauseJob(jobId).unwrap();
      setStatusOverride(paused.status);
    } catch (error) {
      showToast(getApiErrorMessage(error, "Could not pause the job"));
    }
  };

  const closeCurrentJob = async () => {
    if (!jobId) return;

    try {
      const closed = await closeJob(jobId).unwrap();
      setStatusOverride(closed.status);
    } catch (error) {
      showToast(getApiErrorMessage(error, "Could not close the job"));
    }
  };

  const askPublish = () => {
    // Validate first so the dialog is never shown for a form that cannot go live.
    if (!canPublish || !checkForm()) return;

    confirm({
      title: "Publish this job?",
      description:
        details.settings.visibility === "PUBLIC"
          ? "Matching candidates will be able to see and apply to this job straight away."
          : "The job goes live but stays off the job board. Candidates reach it only through a link you share or an invitation.",
      confirmLabel: "Publish job",
      onConfirm: publishJob,
    });
  };

  const askPause = () =>
    confirm({
      title: "Pause this job?",
      description:
        "Candidates will no longer see the job or be able to apply while it is paused. Applications you already have are kept.",
      confirmLabel: "Pause job",
      onConfirm: pauseCurrentJob,
    });

  const askClose = () =>
    confirm({
      title: "Close this job?",
      description:
        "Closing is permanent. Candidates will no longer see the job, and it cannot be reopened. You can duplicate it later to create a new posting.",
      confirmLabel: "Close job",
      tone: "danger",
      onConfirm: closeCurrentJob,
    });

  const askDuplicate = () =>
    confirm({
      title: "Duplicate this job?",
      description:
        "A new draft will be created with the same details. The closed job stays as it is.",
      confirmLabel: "Duplicate job",
      onConfirm: duplicateJob,
    });

  const askDiscard = () =>
    confirm({
      title: isEditing ? "Discard your changes?" : "Discard this job?",
      description: isEditing
        ? "Anything you changed since the last save will be lost."
        : "Nothing you entered will be saved.",
      confirmLabel: "Discard",
      tone: "danger",
      onConfirm: () => {
        recovery.clear();
        router.push(jobId ? `/employer/jobs/${jobId}` : "/employer/jobs");
      },
    });

  const duplicateJob = () => {
    if (!jobId) return;
    router.push(
      `/employer/jobs/create?duplicateFrom=${encodeURIComponent(jobId)}`,
    );
  };

  const skillYears = details.skills.experience;
  const setSkillYears = (rows: typeof skillYears) =>
    setDetail("skills", "experience", rows);

  return (
    <main className="min-h-full bg-[#f7f8fa]">
      <div className="w-full max-w-[860px]">
        <BackLink
          href={jobId ? `/employer/jobs/${jobId}` : "/employer/jobs"}
          className="mb-5"
        >
          {jobId ? "Back to job" : "Back to jobs"}
        </BackLink>

        <div id="composer-start" className="scroll-mt-24" />
        {recovery.pending && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-blue-50 p-4 text-sm">
            Unsaved changes found on this browser.
            <button
              type="button"
              className="font-semibold text-blue-800"
              onClick={() => {
                if (recovery.pending) setValues(recovery.pending);
                recovery.clear(false);
              }}
            >
              Restore changes
            </button>
            <button type="button" onClick={() => recovery.clear(false)}>
              Dismiss
            </button>
          </div>
        )}
        <Stepper values={values} step={step} go={go} saved={recovery.saved} />
        {isFormEditable && visibleIssues.length > 0 && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
          >
            <strong>Before publishing</strong>
            {visibleIssues.map(([k, message]) => (
              <button
                key={k}
                type="button"
                className="mt-1 block text-left underline-offset-2 hover:underline"
                onClick={() => {
                  go(errorStep(k));
                  setErrors(problems);
                }}
              >
                {errorStep(k)} · {message}
              </button>
            ))}
          </div>
        )}
        {isPublished ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-[#edf2fa] px-4 py-3 text-[13px] leading-5 text-[#28578f]">
            This job is live. Pause it before changing its details.
            <button
              type="button"
              onClick={askPause}
              disabled={isSaving}
              className="cursor-pointer font-semibold underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Pause job
            </button>
          </div>
        ) : null}
        {isClosed ? (
          <div className="mb-4 rounded-[10px] bg-[#f4f5f7] px-4 py-3 text-[13px] leading-5 text-[#5d6673]">
            This job is permanently closed. Duplicate it to create a new draft
            with the same details.
          </div>
        ) : null}
        <fieldset disabled={disabled} className="min-w-0">
          {step === 1 && (
            <>
              {/* 1. BASIC JOB DETAILS */}
              <SectionCard number={1} title="Basic job details">
                <FieldGrid>
                  <div className="col-span-full rounded-xl bg-slate-50 p-4 text-sm">
                    <span className="text-slate-500">Posting as </span>
                    <strong>{organisation?.legalName}</strong>
                  </div>
                  {organisation?.businessType === "STAFFING_AGENCY" && (
                    <Field
                      label="Company hiring for"
                      hint="Leave blank when hiring for your own organisation."
                      wide
                    >
                      <TextInput
                        ariaLabel="Client company"
                        value={posting.client_company}
                        onChange={(client_company) => patch({ client_company })}
                      />
                    </Field>
                  )}
                  <Field label="Job title" required wide error={errors.title}>
                    <TextInput
                      value={values.title}
                      maxLength={255}
                      disabled={disabled}
                      invalid={Boolean(errors.title)}
                      suggestions={titles}
                      ariaLabel="Job title"
                      placeholder="Lab Analyst Trainee"
                      onChange={(title) => setValue("title", title)}
                    />
                  </Field>

                  <DuplicateCheck title={values.title} jobId={jobId} />
                  {tips.category && tips.department && !isPaused && (
                    <div className="col-span-full flex flex-wrap items-center gap-3 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">
                      Suggested department and category · {tips.department} /{" "}
                      {tips.category}
                      <button
                        type="button"
                        className="font-semibold underline"
                        onClick={() => {
                          setDetail("basics", "category", tips.category!);
                          setDetail("basics", "department", tips.department!);
                        }}
                      >
                        Use suggestion
                      </button>
                    </div>
                  )}
                  <Field
                    label="Job type"
                    required
                    wide
                    error={errors["basics.job_type"]}
                  >
                    <ChoiceGroup<JobType>
                      value={details.basics.job_type}
                      options={
                        optionsOf(JOB_TYPE_LABELS) as Array<{
                          value: JobType;
                          label: string;
                        }>
                      }
                      disabled={disabled}
                      ariaLabel="Job type"
                      onChange={(jobType) =>
                        setDetail("basics", "job_type", jobType)
                      }
                    />
                  </Field>

                  <Field
                    label="Employment type"
                    required
                    error={errors["basics.employment_type"]}
                  >
                    <SelectInput<EmploymentKind>
                      value={details.basics.employment_type}
                      options={optionsOf(EMPLOYMENT_TYPE_LABELS)}
                      disabled={disabled}
                      invalid={Boolean(errors["basics.employment_type"])}
                      ariaLabel="Employment type"
                      onChange={(kind) =>
                        setDetail("basics", "employment_type", kind)
                      }
                    />
                  </Field>

                  <Field
                    label="Number of openings"
                    required
                    error={errors["basics.openings"]}
                  >
                    <NumberInput
                      value={details.basics.openings}
                      min={1}
                      max={10_000}
                      step={1}
                      disabled={disabled}
                      invalid={Boolean(errors["basics.openings"])}
                      ariaLabel="Number of openings"
                      placeholder="1"
                      onChange={(openings) =>
                        setDetail(
                          "basics",
                          "openings",
                          openings === "" ? null : Math.trunc(openings),
                        )
                      }
                    />
                  </Field>

                  <Field
                    label="Department"
                    required
                    error={errors["basics.department"]}
                  >
                    <TextInput
                      value={details.basics.department}
                      disabled={disabled}
                      invalid={Boolean(errors["basics.department"])}
                      ariaLabel="Department"
                      placeholder="Quality Control"
                      onChange={(department) =>
                        setDetail("basics", "department", department)
                      }
                    />
                  </Field>

                  <Field
                    label="Job category"
                    required
                    error={errors["basics.category"]}
                  >
                    <TextInput
                      value={details.basics.category}
                      disabled={
                        disabled ||
                        (isPaused && !!initialValues?.details.basics.category)
                      }
                      invalid={Boolean(errors["basics.category"])}
                      ariaLabel="Job category"
                      placeholder="Laboratory & Testing"
                      onChange={(category) =>
                        setDetail("basics", "category", category)
                      }
                    />
                  </Field>

                  <Field label="Industry type" wide>
                    <TextInput
                      value={
                        references?.industries.find(
                          (item) => item.code === details.basics.industry,
                        )?.label ?? details.basics.industry
                      }
                      disabled={disabled}
                      suggestions={
                        references?.industries.map((v) => v.label) ?? []
                      }
                      ariaLabel="Industry type"
                      placeholder={
                        humanizeCode(organisation?.industry) ||
                        "Pharmaceuticals"
                      }
                      onChange={(industry) =>
                        setDetail("basics", "industry", industry)
                      }
                    />
                  </Field>
                </FieldGrid>
              </SectionCard>

              {/* 2. JOB LOCATION */}
              <SectionCard number={2} title="Job location">
                <FieldGrid>
                  <Field
                    label="Work mode"
                    required
                    wide
                    error={errors.workMode}
                  >
                    <ChoiceGroup<JobWorkMode>
                      value={values.workMode as JobWorkMode}
                      options={
                        optionsOf(WORK_MODE_LABELS) as Array<{
                          value: JobWorkMode;
                          label: string;
                        }>
                      }
                      disabled={disabled}
                      ariaLabel="Work mode"
                      onChange={(mode) => {
                        setValue("workMode", mode);
                        if (mode === "REMOTE" && !values.location)
                          setValue("location", "India");
                        if (mode !== "REMOTE" && values.location === "India")
                          setValue("location", "");
                      }}
                    />
                  </Field>

                  <Field
                    label={
                      values.workMode === "REMOTE"
                        ? "Eligible region"
                        : "Work city"
                    }
                    required
                    reserveHintSpace
                    error={errors.location}
                  >
                    <CityCombobox
                      value={values.location}
                      maxLength={255}
                      disabled={disabled}
                      invalid={Boolean(errors.location)}
                      ariaLabel="Job location"
                      placeholder="Search a city, or type an area, e.g. Kothrud, Pune"
                      onChange={(location) => {
                        setValue("location", location);
                        patch({ latitude: null, longitude: null });
                      }}
                      inputClassName={`${inputClasses} ${errors.location ? invalidClasses : ""}`}
                    />
                  </Field>

                  <WorkLocation
                    {...extra}
                    city={values.location}
                    setCity={(city) => setValue("location", city)}
                    mode={values.workMode}
                    disabled={disabled}
                  />
                  <Field
                    label="Multiple locations"
                    hint="Other cities this role can be based in."
                  >
                    <TagInput
                      value={details.location.additional_locations}
                      max={20}
                      disabled={disabled}
                      ariaLabel="Additional locations"
                      placeholder="Search a city to add"
                      cities
                      onChange={(places) =>
                        setDetail("location", "additional_locations", places)
                      }
                    />
                  </Field>

                  <div className="sm:col-span-2">
                    <CheckboxRow
                      label="Relocation assistance"
                      hint="You help a hire move to the job location."
                      checked={details.location.relocation_assistance}
                      disabled={disabled}
                      onChange={(checked) =>
                        setDetail("location", "relocation_assistance", checked)
                      }
                    />
                  </div>
                </FieldGrid>
              </SectionCard>

              {/* 3. EXPERIENCE & COMPENSATION */}
              <SectionCard number={3} title="Schedule and compensation">
                <FieldGrid>
                  {" "}
                  <Field label="Work shift">
                    <SelectInput<WorkShift>
                      value={details.requirements.shift ?? ""}
                      options={optionsOf(SHIFT_LABELS, "Not specified")}
                      disabled={disabled}
                      ariaLabel="Work shift"
                      onChange={(v) => setDetail("requirements", "shift", v)}
                    />
                  </Field>
                  <Field label="Work travel">
                    <SelectInput<WorkTravel>
                      value={details.requirements.travel ?? ""}
                      options={optionsOf(TRAVEL_LABELS, "Not specified")}
                      disabled={disabled}
                      ariaLabel="Work travel"
                      onChange={(v) => setDetail("requirements", "travel", v)}
                    />
                  </Field>
                  <Schedule {...extra} />{" "}
                  <Field label="Salary type">
                    <SelectInput<SalaryType>
                      value={details.compensation.salary_type}
                      options={optionsOf(SALARY_TYPE_LABELS, "Not specified")}
                      disabled={disabled}
                      ariaLabel="Salary type"
                      onChange={(kind) => {
                        setDetail("compensation", "salary_type", kind);
                        if (kind === "INCENTIVE_ONLY") {
                          setValue("salaryMin", 0);
                          setValue("salaryMax", 0);
                        } else if (variableOnly) {
                          setValue("salaryMin", "");
                          setValue("salaryMax", "");
                        }
                      }}
                    />
                  </Field>
                  {!variableOnly && (
                    <>
                      <Field
                        label="Minimum fixed pay (₹)"
                        required
                        hint="Always entered, even when not shown."
                        error={errors.salaryMin}
                      >
                        <NumberInput
                          value={values.salaryMin}
                          disabled={disabled}
                          invalid={Boolean(errors.salaryMin)}
                          ariaLabel="Minimum salary in rupees"
                          placeholder="20000"
                          onChange={(amount) => setValue("salaryMin", amount)}
                        />
                      </Field>

                      <Field
                        label="Maximum fixed pay (₹)"
                        required
                        error={errors.salaryMax}
                      >
                        <NumberInput
                          value={values.salaryMax}
                          disabled={disabled}
                          invalid={Boolean(errors.salaryMax)}
                          ariaLabel="Maximum salary in rupees"
                          placeholder="35000"
                          onChange={(amount) => setValue("salaryMax", amount)}
                        />
                      </Field>
                    </>
                  )}
                  <Field
                    label="Salary period"
                    required
                    error={errors["compensation.period"]}
                  >
                    <SelectInput<SalaryPeriod>
                      value={details.compensation.period}
                      options={optionsOf(SALARY_PERIOD_LABELS)}
                      disabled={disabled}
                      invalid={Boolean(errors["compensation.period"])}
                      ariaLabel="Salary period"
                      onChange={(period) =>
                        setDetail("compensation", "period", period)
                      }
                    />
                  </Field>
                  <CheckboxRow
                    label="Show salary to candidates"
                    hint="Off shows “Not disclosed” on the listing. The range is still sent to the candidate app and used by the salary filter, so this changes how it is shown, not who can see it."
                    checked={details.compensation.disclosed}
                    disabled={disabled}
                    onChange={(checked) =>
                      setDetail("compensation", "disclosed", checked)
                    }
                  />
                  <CheckboxRow
                    label="Salary is negotiable"
                    checked={details.compensation.negotiable}
                    disabled={disabled}
                    onChange={(checked) =>
                      setDetail("compensation", "negotiable", checked)
                    }
                  />
                  <PayExtras
                    {...extra}
                    values={values}
                    benefits={(items) =>
                      setDetail("content", "benefits", items)
                    }
                  />
                </FieldGrid>
              </SectionCard>
            </>
          )}
          {step === 2 && (
            <>
              <SectionCard number={1} title="Experience">
                <FieldGrid>
                  <Field label="Experience required" wide>
                    <ChoiceGroup<Posting["experience"]>
                      ariaLabel="Experience required"
                      disabled={disabled}
                      options={[
                        { value: "ANY", label: "Any experience" },
                        { value: "FRESHER", label: "Freshers only" },
                        { value: "EXPERIENCED", label: "Experienced only" },
                        { value: "RANGE", label: "Custom range" },
                      ]}
                      value={posting.experience}
                      onChange={(experience) => {
                        patch({ experience });
                        setValue(
                          "experienceMin",
                          experience === "FRESHER" ? 0 : "",
                        );
                        setValue(
                          "experienceMax",
                          experience === "FRESHER" ? 0 : "",
                        );
                      }}
                    />
                  </Field>
                  {experienceRange && (
                    <>
                      {" "}
                      <Field
                        label="Minimum experience (years)"
                        required
                        error={errors.experienceMin}
                      >
                        <NumberInput
                          value={values.experienceMin}
                          min={0}
                          max={50}
                          step={0.5}
                          disabled={disabled}
                          invalid={Boolean(errors.experienceMin)}
                          ariaLabel="Minimum experience in years"
                          placeholder="0"
                          onChange={(years) => setValue("experienceMin", years)}
                        />
                      </Field>
                      <Field
                        label="Maximum experience (years)"
                        required
                        error={errors.experienceMax}
                      >
                        <NumberInput
                          value={values.experienceMax}
                          min={0}
                          max={50}
                          step={0.5}
                          disabled={disabled}
                          invalid={Boolean(errors.experienceMax)}
                          ariaLabel="Maximum experience in years"
                          placeholder="3"
                          onChange={(years) => setValue("experienceMax", years)}
                        />
                      </Field>
                    </>
                  )}
                </FieldGrid>
              </SectionCard>
              {/* 4. JOB DESCRIPTION */}
              <SectionCard number={2} title="Job description">
                <FieldGrid>
                  <Field
                    label="Job description"
                    required
                    wide
                    error={errors.description}
                  >
                    <DescriptionEditor
                      text={values.description}
                      disabled={disabled}
                      change={(description) => {
                        setValue("description", description);
                        patch({ formatted_description: true });
                      }}
                    />
                  </Field>

                  <Field
                    label="Key responsibilities"
                    required
                    wide
                    hint="One per line."
                    error={errors["content.responsibilities"]}
                  >
                    <LinesInput
                      value={details.content.responsibilities}
                      disabled={disabled}
                      invalid={Boolean(errors["content.responsibilities"])}
                      ariaLabel="Key responsibilities"
                      placeholder={
                        "Run daily quality checks on incoming samples\nMaintain lab records"
                      }
                      onChange={(items) =>
                        setDetail("content", "responsibilities", items)
                      }
                    />
                  </Field>

                  <Field
                    label="Required qualifications"
                    required
                    wide
                    hint="One per line."
                    error={errors["content.required_qualifications"]}
                  >
                    <LinesInput
                      value={details.content.required_qualifications}
                      disabled={disabled}
                      invalid={Boolean(
                        errors["content.required_qualifications"],
                      )}
                      ariaLabel="Required qualifications"
                      placeholder="B.Sc. in Chemistry or a related field"
                      onChange={(items) =>
                        setDetail("content", "required_qualifications", items)
                      }
                    />
                  </Field>

                  <Field
                    label="Preferred qualifications"
                    wide
                    hint="One per line."
                    error={errors["content.preferred_qualifications"]}
                  >
                    <LinesInput
                      rows={3}
                      value={details.content.preferred_qualifications}
                      disabled={disabled}
                      invalid={Boolean(
                        errors["content.preferred_qualifications"],
                      )}
                      ariaLabel="Preferred qualifications"
                      onChange={(items) =>
                        setDetail("content", "preferred_qualifications", items)
                      }
                    />
                  </Field>
                </FieldGrid>
              </SectionCard>

              {/* 5. SKILLS & TECHNOLOGIES */}
              <SectionCard number={3} title="Skills & technologies">
                <div className="space-y-5">
                  {tips.skills.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-600">
                        Suggested skills
                      </p>
                      <Chips
                        options={tips.skills}
                        values={values.skills.filter((v) =>
                          tips.skills.includes(v),
                        )}
                        change={(v) =>
                          setValue("skills", [
                            ...values.skills.filter(
                              (x) => !tips.skills.includes(x),
                            ),
                            ...v,
                          ])
                        }
                      />
                    </div>
                  )}
                  <JobSkillsField
                    value={values.skills}
                    error={errors.skills}
                    disabled={disabled}
                    onChange={(skills) => setValue("skills", skills)}
                  />

                  <FieldGrid>
                    <Field
                      label="Primary skill"
                      hint="The one skill this role needs most."
                    >
                      <SelectInput<string>
                        value={details.skills.primary}
                        options={[
                          { value: "", label: "None" },
                          ...values.skills.map((skill) => ({
                            value: skill,
                            label: skill,
                          })),
                        ]}
                        placeholder={
                          values.skills.length
                            ? "Select"
                            : "Add required skills first"
                        }
                        disabled={disabled || !values.skills.length}
                        ariaLabel="Primary skill"
                        onChange={(skill) =>
                          setDetail("skills", "primary", skill)
                        }
                      />
                    </Field>

                    <Field label="Technologies / tools" reserveHintSpace>
                      <TagInput
                        value={details.skills.tools}
                        disabled={disabled}
                        ariaLabel="Technologies and tools"
                        placeholder="e.g. HPLC, Excel"
                        onChange={(tools) =>
                          setDetail("skills", "tools", tools)
                        }
                      />
                    </Field>
                  </FieldGrid>

                  <JobSkillsField
                    label="Preferred skills"
                    required={false}
                    value={details.skills.preferred}
                    disabled={disabled}
                    onChange={(skills) =>
                      setDetail("skills", "preferred", skills)
                    }
                  />

                  <JobSkillsField
                    label="Nice-to-have skills"
                    required={false}
                    value={details.content.nice_to_have_skills}
                    disabled={disabled}
                    onChange={(skills) =>
                      setDetail("content", "nice_to_have_skills", skills)
                    }
                  />

                  <Field
                    label="Years of experience per skill"
                    hint="Optional. Only for required skills."
                    error={errors["skills.experience"]}
                  >
                    <div className="flex flex-col gap-2">
                      {skillYears.map((row, index) => (
                        <div key={index} className="flex gap-2">
                          <div className="flex-1">
                            <SelectInput<string>
                              value={row.skill}
                              options={values.skills
                                .filter(
                                  (skill) =>
                                    skill === row.skill ||
                                    !skillYears.some(
                                      (item, at) =>
                                        at !== index && item.skill === skill,
                                    ),
                                )
                                .map((skill) => ({
                                  value: skill,
                                  label: skill,
                                }))}
                              disabled={disabled}
                              ariaLabel={`Skill ${index + 1}`}
                              onChange={(skill) =>
                                setSkillYears(
                                  skillYears.map((item, at) =>
                                    at === index ? { ...item, skill } : item,
                                  ),
                                )
                              }
                            />
                          </div>
                          <div className="w-32">
                            <NumberInput
                              value={row.years}
                              min={0}
                              max={50}
                              step={1}
                              disabled={disabled}
                              ariaLabel={`Years of ${row.skill || "skill"}`}
                              placeholder="Years"
                              onChange={(years) =>
                                setSkillYears(
                                  skillYears.map((item, at) =>
                                    at === index
                                      ? {
                                          ...item,
                                          years:
                                            years === ""
                                              ? 0
                                              : Math.trunc(years),
                                        }
                                      : item,
                                  ),
                                )
                              }
                            />
                          </div>
                          {!disabled ? (
                            <button
                              type="button"
                              aria-label={`Remove skill experience ${index + 1}`}
                              onClick={() =>
                                setSkillYears(
                                  skillYears.filter((_, at) => at !== index),
                                )
                              }
                              className="cursor-pointer rounded-[10px] border border-[#e1e5ea] bg-white px-3 text-[13px] font-semibold text-[#b42318] hover:bg-[#fff4f2]"
                            >
                              Remove
                            </button>
                          ) : null}
                        </div>
                      ))}
                      {(() => {
                        const firstUnused = values.skills.find(
                          (skill) =>
                            !skillYears.some((row) => row.skill === skill),
                        );
                        return !disabled &&
                          firstUnused !== undefined &&
                          skillYears.length < MAX_SKILL_YEARS_ROWS ? (
                          <button
                            type="button"
                            onClick={() =>
                              setSkillYears([
                                ...skillYears,
                                { skill: firstUnused, years: 1 },
                              ])
                            }
                            className="w-fit cursor-pointer rounded-[8px] border border-[#e1e5ea] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#151b2b] transition hover:bg-[#f7f8fa]"
                          >
                            Add years for a skill
                          </button>
                        ) : null;
                      })()}
                    </div>
                  </Field>
                </div>
              </SectionCard>

              {/* 6. EDUCATION REQUIREMENTS */}
              <SectionCard number={4} title="Education requirements">
                <FieldGrid>
                  <Field label="Minimum education" wide>
                    <SelectInput<MinimumEducation>
                      value={details.education.minimum}
                      options={optionsOf(EDUCATION_LABELS, "Not specified")}
                      disabled={disabled}
                      ariaLabel="Minimum education"
                      onChange={(level) =>
                        setDetail("education", "minimum", level)
                      }
                    />
                  </Field>
                  <Degrees {...extra} title={values.title} />
                  {(details.education.ug_qualification ||
                    details.education.ug_specialization ||
                    details.education.pg_qualification ||
                    details.education.pg_specialization) && (
                    <>
                      <Field label="UG qualification">
                        <TextInput
                          value={details.education.ug_qualification}
                          disabled={disabled}
                          ariaLabel="UG qualification"
                          placeholder="B.Sc"
                          onChange={(text) =>
                            setDetail("education", "ug_qualification", text)
                          }
                        />
                      </Field>
                      <Field label="UG specialization">
                        <TextInput
                          value={details.education.ug_specialization}
                          disabled={disabled}
                          ariaLabel="UG specialization"
                          placeholder="Chemistry"
                          onChange={(text) =>
                            setDetail("education", "ug_specialization", text)
                          }
                        />
                      </Field>
                      <Field label="PG qualification">
                        <TextInput
                          value={details.education.pg_qualification}
                          disabled={disabled}
                          ariaLabel="PG qualification"
                          placeholder="M.Sc"
                          onChange={(text) =>
                            setDetail("education", "pg_qualification", text)
                          }
                        />
                      </Field>
                      <Field label="PG specialization">
                        <TextInput
                          value={details.education.pg_specialization}
                          disabled={disabled}
                          ariaLabel="PG specialization"
                          placeholder="Analytical Chemistry"
                          onChange={(text) =>
                            setDetail("education", "pg_specialization", text)
                          }
                        />
                      </Field>
                    </>
                  )}
                  <Field label="Certifications" wide>
                    <TagInput
                      value={details.education.certifications}
                      disabled={disabled}
                      ariaLabel="Certifications"
                      placeholder="e.g. GLP certification"
                      onChange={(items) =>
                        setDetail("education", "certifications", items)
                      }
                    />
                  </Field>
                </FieldGrid>
              </SectionCard>

              {/* 7. CANDIDATE REQUIREMENTS */}
              <SectionCard
                number={5}
                title="Candidate requirements"
                description="Ask about what the work needs. Age, date of birth and gender cannot be job requirements on BharatPath."
              >
                <FieldGrid>
                  <Requirements {...extra} />
                  <Field label="Required languages" wide>
                    <TagInput
                      value={details.requirements.languages}
                      max={20}
                      disabled={disabled}
                      ariaLabel="Required languages"
                      placeholder="e.g. Hindi, Marathi"
                      onChange={(items) =>
                        setDetail("requirements", "languages", items)
                      }
                    />
                  </Field>
                  <Field label="Notice period">
                    <SelectInput<NoticePeriod>
                      value={details.requirements.notice_period}
                      options={optionsOf(NOTICE_PERIOD_LABELS, "Not specified")}
                      disabled={disabled}
                      ariaLabel="Notice period"
                      onChange={(period) =>
                        setDetail("requirements", "notice_period", period)
                      }
                    />
                  </Field>
                  <Field label="Willingness to relocate">
                    <SelectInput<Relocation>
                      value={details.requirements.relocation}
                      options={optionsOf(RELOCATION_LABELS, "Not specified")}
                      disabled={disabled}
                      ariaLabel="Willingness to relocate"
                      onChange={(choice) =>
                        setDetail("requirements", "relocation", choice)
                      }
                    />
                  </Field>
                  <Field label="Work authorization" wide>
                    <TextInput
                      value={details.requirements.work_authorization}
                      disabled={disabled}
                      ariaLabel="Work authorization"
                      placeholder="Authorised to work in India"
                      onChange={(text) =>
                        setDetail("requirements", "work_authorization", text)
                      }
                    />
                  </Field>
                </FieldGrid>
              </SectionCard>
            </>
          )}
          {step === 3 && (
            <>
              {/* 8. APPLICATION SETTINGS */}
              <SectionCard number={1} title="Application settings">
                <FieldGrid>
                  <Field label="Application method" wide>
                    <ChoiceGroup<ApplicationMethod>
                      value={details.application.method}
                      options={[
                        { value: "BHARATPATH", label: "Apply on BharatPath" },
                        { value: "EXTERNAL", label: "External application" },
                      ]}
                      disabled={disabled}
                      ariaLabel="Application method"
                      onChange={(method) =>
                        setDetail("application", "method", method)
                      }
                    />
                  </Field>
                  {details.application.method === "EXTERNAL" ? (
                    <Field
                      label="External application URL"
                      required
                      wide
                      error={errors["application.external_url"]}
                    >
                      <TextInput
                        type="url"
                        maxLength={500}
                        value={details.application.external_url}
                        disabled={disabled}
                        invalid={Boolean(errors["application.external_url"])}
                        ariaLabel="External application URL"
                        placeholder="https://careers.example.com/apply"
                        onChange={(url) =>
                          setDetail("application", "external_url", url)
                        }
                      />
                    </Field>
                  ) : null}
                  <Field label="Application deadline">
                    <DatePicker
                      value={details.application.deadline ?? ""}
                      disabled={disabled}
                      ariaLabel="Application deadline"
                      className={inputClasses}
                      onChange={(date) =>
                        setDetail("application", "deadline", date || null)
                      }
                    />
                  </Field>
                  <Field
                    label="Application email"
                    error={errors["application.email"]}
                  >
                    <TextInput
                      type="email"
                      maxLength={254}
                      value={details.application.email}
                      disabled={disabled}
                      invalid={Boolean(errors["application.email"])}
                      ariaLabel="Application email"
                      placeholder="careers@example.com"
                      onChange={(email) =>
                        setDetail("application", "email", email)
                      }
                    />
                  </Field>
                  <div className="grid grid-cols-1 gap-2 sm:col-span-2 sm:grid-cols-3">
                    <CheckboxRow
                      label="Resume required"
                      checked={details.application.resume_required}
                      disabled={disabled}
                      onChange={(checked) =>
                        setDetail("application", "resume_required", checked)
                      }
                    />
                    <CheckboxRow
                      label="Cover letter required"
                      checked={details.application.cover_letter_required}
                      disabled={disabled}
                      onChange={(checked) =>
                        setDetail(
                          "application",
                          "cover_letter_required",
                          checked,
                        )
                      }
                    />
                    <CheckboxRow
                      label="Portfolio required"
                      checked={details.application.portfolio_required}
                      disabled={disabled}
                      onChange={(checked) =>
                        setDetail("application", "portfolio_required", checked)
                      }
                    />
                  </div>
                </FieldGrid>
              </SectionCard>

              {showInterviews ? (
                <SectionCard number={2} title="AI Interview (optional)">
                  <JobFormInterview
                    jobId={jobId}
                    offers={interviewOffers}
                    external={details.application.method === "EXTERNAL"}
                    saving={isSaving}
                    onSaveDraft={() => void saveForInterviews()}
                  />
                </SectionCard>
              ) : null}

              {/* 9. SCREENING QUESTIONS */}
              <SectionCard
                number={showInterviews ? 3 : 2}
                title="Screening questions"
                titleAside={<ApplicationInfoHint />}
              >
                <div className="mb-4 flex flex-wrap gap-2">
                  {[
                    ...posting.equipment.map(
                      (v) => "Do you have access to " + v + " for this job?",
                    ),
                    ...values.skills
                      .slice(0, 2)
                      .map((v) => "Have you worked with " + v + "?"),
                    ...(details.requirements.shift
                      ? [
                          "Can you work the " +
                            details.requirements.shift.toLowerCase() +
                            " shift?",
                        ]
                      : []),
                  ]
                    .filter(
                      (q) =>
                        !details.screening_questions.some(
                          (item) => item.question === q,
                        ),
                    )
                    .map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={details.screening_questions.length >= 10}
                        className="rounded-xl border border-blue-200 bg-blue-50 p-2 text-left text-xs text-blue-900 disabled:opacity-40"
                        onClick={() =>
                          setScreeningQuestions([
                            ...details.screening_questions,
                            {
                              question: q,
                              type: "YES_NO",
                              mandatory: false,
                              knockout: false,
                              accepted_answers: [],
                              options: [],
                            },
                          ])
                        }
                      >
                        + {q}
                      </button>
                    ))}
                </div>
                <ScreeningQuestionsField
                  value={details.screening_questions}
                  errors={errors}
                  disabled={disabled}
                  onChange={setScreeningQuestions}
                />
              </SectionCard>

              {/* 10. HIRING PROCESS */}
              <SectionCard
                number={showInterviews ? 4 : 3}
                title="Hiring process"
              >
                <FieldGrid>
                  <Interviews {...extra} city={values.location} />
                  <Field
                    label="Hiring manager / recruiter"
                    required
                    hint="Seen by your team only."
                    error={errors["hiring.hiring_manager"]}
                  >
                    <TextInput
                      value={details.hiring.hiring_manager}
                      disabled={disabled}
                      invalid={Boolean(errors["hiring.hiring_manager"])}
                      ariaLabel="Hiring manager or recruiter"
                      placeholder="Priya Sharma"
                      onChange={(name) =>
                        setDetail("hiring", "hiring_manager", name)
                      }
                    />
                  </Field>
                  <Field label="Priority" reserveHintSpace>
                    <ChoiceGroup<Priority>
                      value={details.hiring.priority}
                      options={[
                        { value: "NORMAL", label: "Normal" },
                        { value: "URGENT", label: "Urgent" },
                      ]}
                      disabled={disabled}
                      ariaLabel="Priority"
                      onChange={(priority) =>
                        setDetail("hiring", "priority", priority)
                      }
                    />
                  </Field>
                  <Field
                    label="Interview rounds"
                    wide
                    hint="In order, e.g. Technical, HR."
                  >
                    <TagInput
                      value={details.hiring.interview_rounds}
                      max={10}
                      disabled={disabled}
                      ariaLabel="Interview rounds"
                      placeholder="Add a round"
                      onChange={(rounds) =>
                        setDetail("hiring", "interview_rounds", rounds)
                      }
                    />
                  </Field>
                  <Field label="Expected hiring timeline">
                    <SelectInput<HiringTimeline>
                      value={details.hiring.timeline}
                      options={optionsOf(TIMELINE_LABELS, "Not specified")}
                      disabled={disabled}
                      ariaLabel="Expected hiring timeline"
                      onChange={(timeline) =>
                        setDetail("hiring", "timeline", timeline)
                      }
                    />
                  </Field>
                  <Field label="Expected joining date">
                    <DatePicker
                      value={details.hiring.expected_joining_date ?? ""}
                      disabled={disabled}
                      ariaLabel="Expected joining date"
                      className={inputClasses}
                      onChange={(date) =>
                        setDetail(
                          "hiring",
                          "expected_joining_date",
                          date || null,
                        )
                      }
                    />
                  </Field>
                </FieldGrid>
              </SectionCard>
            </>
          )}
          {step === 4 && (
            <>
              <Review
                values={values}
                employer={organisation?.legalName ?? null}
                go={go}
              />
              {/* 11. EMPLOYER / VISIBILITY SETTINGS */}
              <SectionCard number={1} title="Employer & visibility settings">
                <div className="space-y-5">
                  <Field
                    label="Job visibility"
                    required
                    hint={
                      details.settings.visibility === "PUBLIC"
                        ? "Listed on the job board for every candidate."
                        : "Live but unlisted: candidates reach it only by a link you share or an invitation."
                    }
                  >
                    <ChoiceGroup<Visibility>
                      value={details.settings.visibility}
                      options={
                        optionsOf(VISIBILITY_LABELS) as Array<{
                          value: Visibility;
                          label: string;
                        }>
                      }
                      disabled={disabled}
                      ariaLabel="Job visibility"
                      onChange={(visibility) =>
                        setDetail("settings", "visibility", visibility)
                      }
                    />
                  </Field>

                  <FieldGrid>
                    <CheckboxRow
                      label="Featured job"
                      hint="Shows a Featured badge on the listing."
                      checked={details.settings.featured}
                      disabled={disabled}
                      onChange={(checked) =>
                        setDetail("settings", "featured", checked)
                      }
                    />
                    {/* Referrals, applicant access and scheduled publishing are
                  stored by the backend but change nothing yet, so they are
                  not offered here. Their values round-trip untouched. */}
                  </FieldGrid>

                  {/* MINIMUM SCORE - unchanged from the original composer */}
                  <Field
                    label="Minimum Bharatpath Score threshold"
                    hint="Candidates below it cannot apply. 900 is the highest score a resume can earn."
                    trailing={
                      <span className="text-[15px] font-bold text-[#151b2b]">
                        {hasThreshold(values.minScore)
                          ? values.minScore
                          : "No minimum"}
                      </span>
                    }
                    error={errors.minScore}
                  >
                    <input
                      type="range"
                      min={THRESHOLD_MIN}
                      max={sliderMax(values.minScore)}
                      step={THRESHOLD_STEP}
                      value={values.minScore}
                      disabled={disabled}
                      aria-label="Minimum Bharatpath Score threshold"
                      aria-valuetext={
                        hasThreshold(values.minScore)
                          ? `Selected Bharatpath Score ${values.minScore}`
                          : "No minimum Bharatpath Score"
                      }
                      onChange={(event) =>
                        setValue("minScore", Number(event.target.value))
                      }
                      className="w-full cursor-pointer accent-[#2f5da8] disabled:cursor-not-allowed disabled:opacity-60"
                    />

                    <div className="mt-1.5 flex justify-between text-[11px] text-[#7b8493]">
                      <span>No minimum</span>
                      <span>{sliderMax(values.minScore)}</span>
                    </div>
                  </Field>

                  {isFormEditable && thresholdSet ? (
                    <div
                      className="flex min-h-12 items-center gap-2.5 rounded-[10px] bg-[#edf2fa] px-3.5 py-3"
                      role="status"
                      aria-live="polite"
                    >
                      <UsersRound
                        size={17}
                        strokeWidth={2}
                        className="shrink-0 text-[#28578f]"
                      />

                      {reachError ? (
                        <span className="text-sm">
                          Reach estimate unavailable. Try again later.
                        </span>
                      ) : isThresholdPreviewLoading ? (
                        <span className="flex items-center gap-2 text-[13px] font-medium leading-[17px] text-[#28578f]">
                          <Loader2
                            size={15}
                            className="shrink-0 animate-spin"
                            aria-hidden="true"
                          />
                          Fetching candidates that meet this Bharatpath Score…
                        </span>
                      ) : (
                        <span className="text-[13px] font-medium leading-[17px] text-[#28578f]">
                          {thresholdPreview ? reachSentence(thresholdPreview, values.minScore) : null}
                        </span>
                      )}
                    </div>
                  ) : null}
                </div>
              </SectionCard>
            </>
          )}
        </fieldset>
        {/* 12. PREVIEW & PUBLISH */}
        <section className="mt-5 rounded-[14px] border border-[#e1e5ea] bg-white p-5 shadow-[0_4px_12px_rgba(19,26,38,0.025)] sm:p-6">
          <SectionTitle>
            {step === 4 ? "Review and publish" : "Step " + step + " of 4"}
          </SectionTitle>

          {isPaused ? (
            <div className="mb-4 rounded-[10px] bg-[#fff7e8] px-4 py-3.5 text-xs leading-[17px] text-[#8a5a00]">
              This job is paused and hidden from candidates. You can update its
              details, publish it again, or close it.
            </div>
          ) : null}

          {canChangeToPublished &&
          hasHydrated &&
          organisation &&
          !canPublish ? (
            <div className="mb-4 flex items-start gap-2.5 rounded-[10px] bg-[#fff7e8] px-4 py-3.5">
              <LockKeyhole
                size={17}
                strokeWidth={2}
                className="mt-0.5 shrink-0 text-[#8a5a00]"
              />

              <p className="text-xs leading-[17px] text-[#8a5a00]">
                Publishing is locked until your business verification is
                approved. You can save this as a draft now and publish the
                moment you&apos;re cleared.
              </p>
            </div>
          ) : null}

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            {step > 1 && (
              <button
                type="button"
                className="rounded-[8px] border border-[#e1e5ea] bg-white px-5 py-3 text-sm font-semibold text-[#151b2b] transition hover:bg-[#f7f8fa]"
                onClick={() => go(step - 1)}
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="inline-flex min-w-[150px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-[8px] border border-[#e1e5ea] bg-white px-4 py-3 text-sm font-semibold text-[#151b2b] transition hover:bg-[#f7f8fa]"
            >
              <Eye aria-hidden="true" size={16} />
              Preview job
            </button>

            {step < 4 && (
              <button
                type="button"
                className="order-last flex-1 rounded-lg bg-[#17365c] px-5 py-3 text-sm font-semibold text-white"
                onClick={disabled ? () => go(step + 1) : next}
              >
                Continue →
              </button>
            )}
            {!isEditing ? (
              <>
                <button
                  type="button"
                  onClick={saveJob}
                  disabled={isSaving}
                  className="flex-1 cursor-pointer rounded-[8px] border border-[#e1e5ea] bg-white px-4 py-3 text-sm font-semibold text-[#151b2b] transition hover:bg-[#f7f8fa] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Save as draft
                </button>

                {step === 4 && (
                  <button
                    type="button"
                    onClick={askPublish}
                    disabled={
                      !canPublish || isSaving || posting.candidate_fee === true
                    }
                    className="flex-[1.5] cursor-pointer rounded-[8px] bg-[#151b2b] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#222b3e] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Publish job
                  </button>
                )}
              </>
            ) : null}

            {isEditing && isFormEditable ? (
              <button
                type="button"
                onClick={saveJob}
                disabled={isSaving}
                className="min-w-[150px] flex-1 cursor-pointer rounded-[8px] border border-[#e1e5ea] bg-white px-4 py-3 text-sm font-semibold text-[#151b2b] transition hover:bg-[#f7f8fa] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isDraft ? "Save draft" : "Update job"}
              </button>
            ) : null}

            {isEditing && canChangeToPublished && step === 4 ? (
              <button
                type="button"
                onClick={askPublish}
                disabled={
                  !canPublish || isSaving || posting.candidate_fee === true
                }
                className="min-w-[150px] flex-1 cursor-pointer rounded-[8px] bg-[#151b2b] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#222b3e] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Publish job
              </button>
            ) : null}

            {isEditing && isPublished ? (
              <button
                type="button"
                onClick={askPause}
                disabled={isSaving}
                className="min-w-[150px] flex-1 cursor-pointer rounded-[8px] border border-[#e8d7b5] bg-[#fffaf0] px-4 py-3 text-sm font-semibold text-[#8a5a00] transition hover:bg-[#fff4dc] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isPausing ? "Pausing…" : "Pause job"}
              </button>
            ) : null}

            {isEditing && !isClosed ? (
              <button
                type="button"
                onClick={askClose}
                disabled={isSaving}
                className="min-w-[150px] flex-1 cursor-pointer rounded-[8px] border border-[#efc8c4] bg-white px-4 py-3 text-sm font-semibold text-[#b42318] transition hover:bg-[#fff4f2] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Close job
              </button>
            ) : null}

            {isEditing && isClosed ? (
              <button
                type="button"
                onClick={askDuplicate}
                className="inline-flex min-w-[180px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-[8px] bg-[#151b2b] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#222b3e]"
              >
                <Copy aria-hidden="true" size={16} />
                Duplicate job
              </button>
            ) : null}
          </div>

          {isFormEditable ? (
            <button
              type="button"
              onClick={askDiscard}
              disabled={isSaving}
              className="mt-3 cursor-pointer text-[13px] font-semibold text-[#687386] transition hover:text-[#b42318] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isEditing ? "Cancel and discard changes" : "Cancel and discard"}
            </button>
          ) : null}
        </section>

        <Modal
          open={previewOpen}
          title="Job preview"
          description="This is how candidates will see the job. Your team-only details are not shown."
          onClose={() => setPreviewOpen(false)}
          panelClassName="max-w-[980px]"
        >
          <div className="rounded-[12px] bg-[#f7f8fa] p-1">
            <JobDescriptionView
              tone="employer"
              job={jobViewFromForm(values, organisation?.legalName ?? null)}
            />
          </div>
        </Modal>

        {toast ? (
          <div
            role="status"
            className="fixed bottom-5 right-5 rounded-[10px] bg-[#151b2b] px-4 py-3 text-sm font-semibold text-white shadow-lg"
          >
            {toast}
          </div>
        ) : null}

        {dialog}
      </div>
    </main>
  );
}

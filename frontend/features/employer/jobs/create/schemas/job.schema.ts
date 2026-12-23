import type { CreateJobFormValues } from "../types";
import type { ScreeningQuestion } from "@/features/jobs/job-details";
import { passingAnswers } from "../job-form-values";
import { API_THRESHOLD_MAX, THRESHOLD_MAX, THRESHOLD_MIN } from "../threshold";

/**
 * Keyed by field: a top-level name (`title`), a details path
 * (`basics.department`), or `screening.<index>` for a question.
 */
export type JobValidationErrors = Partial<Record<string, string>>;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const CHOICE = new Set(["SINGLE_CHOICE", "MULTIPLE_CHOICE"]);

/** Mirrors the server's wording rule; the server stays the authority. */
const PERSONAL_WORDS =
  /\b(age|aged|ages|how\s+old|years?\s+old|birth\w*|born|d\.?o\.?b|gender|sex|male|males|female|females|woman|women|transgender|umar|umr|umra|ladka|ladki)\b/i;

export function screeningQuestionError(
  question: ScreeningQuestion,
): string | null {
  if (question.question.trim().length < 3) {
    return "Write the question (at least 3 characters).";
  }
  if (
    [question.question, ...question.options].some((text) =>
      PERSONAL_WORDS.test(text),
    )
  ) {
    return "Screening questions can't ask about age or gender.";
  }
  const options = question.options
    .map((option) => option.trim())
    .filter(Boolean);
  if (CHOICE.has(question.type)) {
    if (options.length < 2) {
      return "A choice question needs at least two options.";
    }
    if (
      new Set(options.map((option) => option.toLocaleLowerCase())).size !==
      options.length
    ) {
      return "Options must be different from each other.";
    }
  }
  if (question.knockout) {
    if (!CHOICE.has(question.type) && question.type !== "YES_NO") {
      return "Only yes/no and choice questions can flag answers.";
    }
    if (
      !passingAnswers(question.type, options, question.accepted_answers).length
    ) {
      return "Pick the answers you are looking for.";
    }
  }
  return null;
}

/**
 * The composer's required fields (the asterisks) and the cross-field rules.
 * The API holds the shape and the cross-checks again; it does not hold which
 * fields an employer must fill, so an older client still works.
 */
export function validateJob(values: CreateJobFormValues): JobValidationErrors {
  const errors: JobValidationErrors = {};
  const { details } = values;
  const required = (key: string, value: unknown, message: string) => {
    if (
      value === "" ||
      value == null ||
      (typeof value === "string" && !value.trim()) ||
      (Array.isArray(value) && !value.some((item) => String(item).trim()))
    ) {
      errors[key] = message;
    }
  };

  // 1. Basic job details
  if (!values.title.trim()) {
    errors.title = "Job title is required.";
  } else if (values.title.trim().length < 3) {
    errors.title = "Job title must be at least 3 characters.";
  }
  required("basics.job_type", details.basics.job_type, "Choose a job type.");
  required(
    "basics.employment_type",
    details.basics.employment_type,
    "Choose an employment type.",
  );
  required(
    "basics.department",
    details.basics.department,
    "Department is required.",
  );
  required(
    "basics.category",
    details.basics.category,
    "Job category is required.",
  );
  if (!details.basics.openings || details.basics.openings < 1) {
    errors["basics.openings"] = "At least one opening is required.";
  }

  // 2. Location
  required("workMode", values.workMode, "Choose a work mode.");
  required("location", values.location, "Job location is required.");

  // 3. Experience & compensation
  const p = details.posting;
  if (["RANGE", "EXPERIENCED"].includes(p.experience)) {
    required(
      "experienceMin",
      values.experienceMin,
      "Minimum experience is required.",
    );
    required(
      "experienceMax",
      values.experienceMax,
      "Maximum experience is required.",
    );
    if (
      values.experienceMin !== "" &&
      values.experienceMax !== "" &&
      values.experienceMax < values.experienceMin
    ) {
      errors.experienceMax = "Maximum experience must be at least the minimum.";
    }
    if (values.experienceMin !== "" && values.experienceMin < 0) {
      errors.experienceMin = "Experience cannot be negative.";
    }
    if (p.experience === "EXPERIENCED" && !values.experienceMin)
      errors.experienceMin =
        "Select a positive minimum for experienced applicants.";
  }
  if (
    p.relevant_months != null &&
    values.experienceMax !== "" &&
    p.relevant_months > Math.round(values.experienceMax * 12)
  )
    errors.experienceMax = "Relevant experience exceeds total experience.";
  if (details.compensation.salary_type !== "INCENTIVE_ONLY") {
    if (values.salaryMin === "") {
      errors.salaryMin = "Minimum salary is required.";
    } else if (values.salaryMin < 0) {
      errors.salaryMin = "Minimum salary cannot be negative.";
    }
    if (values.salaryMax === "") {
      errors.salaryMax = "Maximum salary is required.";
    } else if (values.salaryMax < 0) {
      errors.salaryMax = "Maximum salary cannot be negative.";
    }
    if (
      values.salaryMin !== "" &&
      values.salaryMax !== "" &&
      values.salaryMax < values.salaryMin
    ) {
      errors.salaryMax =
        "Maximum salary must be greater than or equal to minimum salary.";
    }
  }
  if ([values.salaryMin, values.salaryMax].some((v) => Number(v) > 21474836.47))
    errors.salaryMax = "Use an amount up to ₹2,14,74,836.47 per pay period.";
  if (p.candidate_fee === null)
    errors.fee = "Confirm whether applicants must pay a fee.";
  if (p.candidate_fee === true)
    errors.fee = "This job requires review. Save the draft to submit it.";
  if (
    ["FIXED_PLUS_VARIABLE", "INCENTIVE_ONLY"].includes(
      details.compensation.salary_type,
    )
  ) {
    if (
      p.incentive_min_minor === null ||
      !p.incentive_max_minor ||
      p.incentive_max_minor < p.incentive_min_minor
    )
      errors.incentives = "Enter a valid minimum and maximum incentive.";
    if (
      details.compensation.salary_type === "INCENTIVE_ONLY" &&
      !p.incentive_basis.trim()
    )
      errors.basis = "Explain how the incentive is calculated.";
  }
  if (
    !!p.schedule_start !== !!p.schedule_end ||
    (p.schedule_start && p.schedule_start === p.schedule_end)
  )
    errors.schedule =
      "Choose both shift times, with different start and end times.";
  if (p.working_days === 0)
    errors.days = "Working days must be between 1 and 7.";
  if (
    values.workMode === "HYBRID" &&
    (!p.office_days || p.office_days > (p.working_days || 7))
  )
    errors.office = "Choose office days within the working week.";
  if (values.workMode === "FIELD" && !p.territory.trim())
    errors.territory = "Add the field service territory.";
  if (values.workMode !== "REMOTE" && p.pin && !/^[1-9]\d{5}$/.test(p.pin))
    errors.pin = "Enter a six-digit PIN code.";
  if (values.workMode !== "REMOTE" && p.radius_km && p.latitude === null)
    errors.radius = "Confirm a map pin to use a hiring radius.";
  if (p.interviews.includes("Walk-in")) {
    const now = new Date(Date.now() + 19800000).toISOString();
    if (
      !p.walk_start ||
      !p.walk_end ||
      p.walk_end <= p.walk_start ||
      !p.walk_dates.some((d) => d + "T" + p.walk_end! > now.slice(0, 16))
    )
      errors.walk =
        "Choose upcoming walk-in dates and valid start and end times in IST.";
    if (!p.venue.trim()) errors.venue = "Add a walk-in venue.";
    if (
      !p.address_public &&
      p.address.trim() &&
      p.venue.toLowerCase().includes(p.address.trim().toLowerCase())
    )
      errors.venue = "Use a different venue or make the office address public.";
    if (p.capacity === 0) errors.capacity = "Enter a positive attendee limit.";
    if (p.registration && !p.instructions.trim())
      errors.registration = "Explain how attendees should register.";
  }
  required(
    "compensation.period",
    details.compensation.period,
    "Choose a salary period.",
  );

  // 4. Job description
  if (!values.description.trim()) {
    errors.description = "Description is required.";
  } else if (values.description.trim().length < 20) {
    errors.description = "Description should be at least 20 characters.";
  }
  required(
    "content.responsibilities",
    details.content.responsibilities,
    "Add at least one key responsibility.",
  );
  required(
    "content.required_qualifications",
    details.content.required_qualifications,
    "Add at least one required qualification.",
  );

  // 5. Skills
  if (!values.skills.length) {
    errors.skills = "Select at least one required skill.";
  }

  // 8. Application settings
  const { application } = details;
  if (application.email && !EMAIL.test(application.email.trim())) {
    errors["application.email"] = "Enter a valid email address.";
  }
  if (application.method === "EXTERNAL") {
    const url = application.external_url.trim();
    if (!url) {
      errors["application.external_url"] =
        "External application URL is required.";
    } else if (!url.startsWith("https://")) {
      errors["application.external_url"] = "The URL must start with https://";
    }
  }

  // 9. Screening questions
  details.screening_questions.forEach((question, index) => {
    const error = screeningQuestionError(question);
    if (error) errors[`screening.${index}`] = error;
  });

  // 10. Hiring process
  required(
    "hiring.hiring_manager",
    details.hiring.hiring_manager,
    "Name the hiring manager or recruiter.",
  );

  if (values.minScore < THRESHOLD_MIN || values.minScore > API_THRESHOLD_MAX) {
    errors.minScore = `Choose a minimum score up to ${THRESHOLD_MAX}, or no minimum.`;
  }

  return errors;
}

export function errorStep(key: string) {
  if (
    /^(description|content|skills|education|requirements|experience)/.test(key)
  )
    return 2;
  if (
    /^(screening|application|hiring|walk|venue|registration|capacity)/.test(key)
  )
    return 3;
  if (key === "minScore") return 4;
  return 1;
}

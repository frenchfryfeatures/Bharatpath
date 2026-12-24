import type { CreateJobFormValues } from "../types";
import type { ScreeningQuestion } from "@/features/jobs/job-details";
import { LINK_PROBLEM, isShareableLink } from "@/lib/https-link";
import { passingAnswers } from "../job-form-values";
import { API_THRESHOLD_MAX, THRESHOLD_MAX, THRESHOLD_MIN } from "../threshold";

/**
 * Keyed by field: a top-level name (`title`), a details path
 * (`basics.department`), or `screening.<index>` for a question.
 */
export type JobValidationErrors = Partial<Record<string, string>>;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** The server's own limits (`jobs/details.py`). The composer's buttons do not
 * submit a form, so a `max` on an input stops nobody by itself. */
const MAX_OPENINGS = 10_000;
const MAX_YEARS = 50;
const MAX_LINES = 30;
const MAX_LINE_CHARS = 500;
const MAX_APPLY_LINK = 500;
const CHOICE = new Set(["SINGLE_CHOICE", "MULTIPLE_CHOICE"]);

/**
 * What a screening question may not ask. The server's own rule, piece for piece
 * (`jobs/details.py` says why each one is there), so the question is marked here
 * before anything is sent; the server stays the authority. One list of examples
 * tests both. The Hindi is escaped because one of its letters can be typed as
 * one character or two, and an editor may change which.
 */
const PERSONAL_WORDS =
  /\b(age|aged|ages|how\s+old|years?\s+old|birth\w*|born|d\.?o\.?b|gender|sex|male|males|female|females|woman|women|transgender|umar|umr|umra|ladka|ladki)\b|\u0909\u092e\u094d\u0930|\u0909\u092e\u0930|\u0906\u092f\u0941|\u091c\u0928\u094d\u092e|\u0932\u093f\u0902\u0917|\u092e\u0939\u093f\u0932\u093e|\u092a\u0941\u0930\u0941\u0937/i;

const AGE =
  String.raw`(?:1[4-9]|[2-6]\d|70|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty)` +
  String.raw`(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?)(?:\s*(?:years?|yrs?)\b)?`;
const STOP = String.raw`\s*(?:$|[?!;:)]|[.,](?!\d)|(?:and|or|as\s+o[nf]|now|today|currently|at\s+present)\b)`;
const END = String.raw`\s*(?:$|[?!;)]|\.(?!\d))`;
const WHEN = String.raw`\s+(?:soon|recently|in|within|this|next|at)\b`;
const LEAVE = String.raw`(?:\s+leave\b(?!\s+(?:cover|vacancy|replacement)\b)|${END})`;
const LADKA = String.raw`\u0932\u0921\u093c\u0915[\u093e\u0940]`;
const LADKE = String.raw`\u0932\u0921\u093c\u0915[\u0900-\u0963]*`;
const HAIN_YA =
  String.raw`\s+(?:\u0939\u0948\u0902?|\u0939\u0942[\u0901\u0902]|\u0939\u094b(?:\u0928[\u093e\u0940\u0947])?` +
  String.raw`|\u092f\u093e)(?![\u0900-\u0963])`;
const YOU_ARE =
  String.raw`\b(?:(?:are|r)\s+(?:you|u)|you(?:['\u2019]re|\s+are)|i(?:['\u2019]m|\s+am)|do\s+you\s+fall` +
  String.raw`|you\s+(?:must|should|have\s+to|need\s+to)\s+be` +
  String.raw`|(?:candidates?|applicants?|(?:need|want|prefer|require|looking\s+for)\s+(?:someone|anyone))` +
  String.raw`(?:\s+(?:must|should|have\s+to|need\s+to)\s+be)?)` +
  String.raw`(?:\s+(?:currently|presently|still|now|already|not|newly|recently))*`;
/** The server's `\w+` and `\W*`, which know the letters of every script. */
const WORD = String.raw`[\p{L}\p{N}_]+`;
const MARKS = String.raw`[^\p{L}\p{N}_]*`;
const WORKS_WITH_US =
  String.raw`(?:['\u2019]s)?(?:(?:,|\s+(?:or|and)\b|\s*/)\s*(?:(?:any|other|your|close|family)\s+)*` +
  String.raw`${WORD}(?:['\u2019]s)?)*,?\s+(?:(?:an?|also|currently|already|ever|been)\s+)*` +
  String.raw`(?:employe\w+|work\w*|own\w*|holds?|director|partner|shareholder|supplier|vendor|related` +
  String.raw`|associated|connected|firm|company|business|in(?=\s+(?:our|this)\b)` +
  String.raw`|ha(?:ve|s)\s+(?:(?:an?|any|some)\s+)?(?:business|shares?|stakes?|interests?|links?|ties))\b` +
  String.raw`(?:,?\s+[^\s,?.!]+){0,5}?,?\s+(?:here|us|ours?|compet\w+` +
  String.raw`|th(?:is|e)\s+(?:company|organi[sz]ation|firm|school|college))\b`;
/** Once this much is read it is not given back: the server's `?+`. */
const whole = (name: string, optional: string) =>
  String.raw`(?=(?<${name}>(?:${optional})?))\k<${name}>`;

const ABOUT_THE_PERSON = new RegExp(
  [
    // Age.
    String.raw`(?:${YOU_ARE}(?:\s+an?\s+${WORD})?\s+` +
      String.raw`(?:(?:under|below|over|above|(?:in\s+)?between|within|past|at\s+(?:least|most)|up\s*to` +
      String.raw`|(?:young|old)er\s+than|(?:less|more)\s+than|max(?:imum)?|min(?:imum)?)\s+)?` +
      String.raw`|\bhave\s+you\s+(?:already\s+)?(?:turned|crossed|completed|attained)\s+)` +
      AGE +
      whole("range", String.raw`\s*(?:-|\u2013|to|and|or)\s*${AGE}`) +
      whole(
        "more",
        String.raw`\s*\+|\s+plus\b|\s+or\s+(?:older|younger|above|below|over|under|more|less)\b(?!\s+\d)`,
      ) +
      STOP,
    String.raw`\bin\s+your\s+(?:(?:early|mid|late)[\s-]+)?` +
      String.raw`(?:teens|twenties|thirties|forties|fifties|sixties|[2-6]0['\u2019]?s)\b`,
    String.raw`${YOU_ARE}\s+(?:(?:a\s+)?young\b|a\s+(?:minor|teenager|senior\s+citizen)${STOP})`,
    String.raw`\baap\s+${AGE}\s+(?:saal\s+)?se\s+` +
      String.raw`(?:${AGE}\s+(?:saal\s+)?ke\s+bee?ch|kam|zyada|upar|niche|neeche)\s+(?:ke\s+)?(?:hain|ho)\b`,
    // Marriage and family.
    String.raw`${YOU_ARE}\s+(?:a\s+)?(?:un)?married\b`,
    String.raw`${YOU_ARE}\s+(?:single|divorced|widowed|separated)${STOP}`,
    // "Currently engaged" is mostly about a job, and "expecting" about pay.
    String.raw`^${MARKS}(?:are|r)\s+(?:you|u)\s+engaged${MARKS}$`,
    String.raw`${YOU_ARE}\s+engaged\s*(?:[,/]|\b(?:or|and|to\s+be)\b)\s*(?:(?:un)?married|single)\b`,
    String.raw`(?:^${MARKS}|[.?!]\s*)${YOU_ARE}\s+expecting(?:\s+(?:now|today|currently|at\s+present))?${END}`,
    String.raw`\bexpecting\s+(?:(?:a|your)\s+)?(?:baby|child)(?:${END}|${WHEN})`,
    String.raw`${YOU_ARE}\s+a\s+(?:mother|father|parent|bachelor|housewife)${STOP}`,
    String.raw`\bmarital\s+status\b|\byour\s+marriage\b`,
    String.raw`\b(?:your|have\s+a)\s+(?:husband|wife)\b(?!${WORKS_WITH_US})`,
    String.raw`\byou\s+(?:get|getting|got|be)\s+married\b|\bto\s+get\s+married\b`,
    String.raw`\b(?:to|you)\s+marry(?:${STOP}|${WHEN})`,
    String.raw`${YOU_ARE}\s+pregnant\b|\b(?:been|get|getting|become)\s+pregnant\b`,
    String.raw`(?:${YOU_ARE}|\bwere\s+you|\b(?:be|been|go|going|gone|went))\s+on\s+maternity${LEAVE}`,
    String.raw`\b(?:take|taking|taken|took|need|planning)\s+maternity${LEAVE}`,
    String.raw`\b(?:plan\w*|start\w*)\s+(?:(?:on|of|for)\s+)?(?:(?:a|your|any|small|young)\s+)*` +
      String.raw`(?:family|baby|child|pregnancy|children|kids)(?:${END}|${WHEN})`,
    String.raw`\b(?:have|having|want)\s+(?:(?:a|your|any|small|young)\s+)*` +
      String.raw`(?:family|baby|child|pregnancy|children|kids)` +
      String.raw`(?:${END}|\s+now${END}|\s+(?:soon|recently|at\s+home|(?:this|next)\s+(?:year|month)` +
      String.raw`|(?:with)?in\s+(?:the\s+(?:next|near)|(?:an?|one|two|three|\d+)\s+(?:year|month)s?))\b)`,
    String.raw`\bhow\s+many\s+(?:children|kids)\s+do\s+you\s+have\s*(?:$|[?.!,])`,
    String.raw`\baap\s+(?:(?:un)?married|single|pregnant)\b`,
    // Gender.
    String.raw`${YOU_ARE}\s+(?:an?\s+)?(?:(?:boy|girl)\b(?!['\u2019])|(?:man|lady|gentleman|guy)${STOP})`,
    String.raw`^${MARKS}(?:boys?|girls?)\s*(?:or|/)\s*(?:boys?|girls?)${MARKS}$`,
    // After "you" (or "I", in an answer) it is about their work: "do you coach girls only?"
    // After a school or a shop it is about who goes there, unless the job is named.
    String.raw`\b(?:role|job|post|position|vacancy|opening)\b[^.?!;]*\bis\s+` +
      String.raw`(?:only\s+(?:for\s+)?(?:boys|girls|ladies|gents|men)` +
      String.raw`|(?:for\s+)?(?:boys|girls|ladies|gents|men)\s+only)${STOP}`,
    String.raw`(?:^|[.?!;])(?:(?!\b(?:your?|u|i|schools?|colleges?|hostel|pg|gym|salon|parlou?r|clinic` +
      String.raw`|coaching|batch|class|stores?|shop|showroom|customers?|clients?|students?)\b)[^.?!;])*` +
      String.raw`(?:\b(?:boys|girls|ladies|gents|men)\s+only${STOP}` +
      String.raw`|\bonly\s+(?:for\s+)?(?:boys|girls|ladies|gents|men)(?:${STOP}` +
      String.raw`|\s+(?:can|could|may|should|must|need|are|will|would|who|that|to|with|without|from|between` +
      String.raw`|under|below|over|above|in|at|on|for|of|as|having|living|candidates?|applicants?|staff` +
      String.raw`|workers?|employees?|apply|allowed|required|preferred|wanted|needed|please)\b))`,
    // Hindi: married, "your marriage", pregnant.
    String.raw`\bsha+di[\s-]*shuda\b|\ba?vivahit\b|\baapk[ai]\s+(?:sha+di|vivah)\b|\bgarbhvati\b`,
    String.raw`\u0936\u093e\u0926\u0940\s*\u0936\u0941\u0926\u093e|\u0935\u093f\u0935\u093e\u0939\u093f\u0924`,
    String.raw`\u0906\u092a\u0915[\u0940\u093e]\s+(?:\u0936\u093e\u0926\u0940|\u0935\u093f\u0935\u093e\u0939)`,
    String.raw`\u0917\u0930\u094d\u092d\u0935\u0924\u0940`,
    // Hindi: "are you a boy", "boy or girl", "only (for) boys", then "boys (only)
    // wanted", "boys (only) apply" and "it is for boys".
    String.raw`${LADKA}(?:${HAIN_YA}|\s*/)|\u0906\u092a\s+\u0932\u0921\u093c\u0915\u0947${HAIN_YA}`,
    String.raw`(?:\u0915\u0947\u0935\u0932|\u0938\u093f\u0930\u094d\u092b\u093c?)\s+${LADKE}` +
      String.raw`\s*(?:$|[?!.,\u0964]|\u0939\u0940|\u0915\u0947\s+\u0932\u093f)`,
    String.raw`${LADKE}\s+(?:(?:\u0939\u0940|\u0939\u094b\u0928[\u093e\u0940\u0947])\s+)*(?:\u091a\u093e\u0939\u093f` +
      String.raw`|\u0906\u0935\u0947\u0926\u0928|\u0915\u0947\s+\u0932\u093f\u090f\s+(?:\u0939\u0940\s+)?\u0939\u0948)`,
  ].join("|"),
  "iu",
);
/** The same, offered as an answer to pick. */
const PERSONAL_ANSWER = new RegExp(
  String.raw`^(?:boy|girl|man|lady|gent|gentleman|(?:un)?married|divorced|widow(?:ed|er)?|${LADKA})$`,
  "iu",
);
/** These are also what a shop calls its customers, so they count only when no
 * other kind is offered. */
const GROUP_ANSWER = new RegExp(
  String.raw`^(?:only\s+)?(?:boys|girls|men|ladies|gents|gentlemen|${LADKE})(?:\s+only)?$`,
  "iu",
);
const ANY_GROUP =
  /^(?:both|all|any(?:one|body)?|either|others?|none|n\/?a|not\s+applicable|.*\bnot\s+(?:to\s+)?(?:say|tell|answer|share)|\u0926\u094b\u0928\u094b\u0902|\u0915\u094b\u0908\s+\u092d\u0940|\u0905\u0928\u094d\u092f)$/i;

function asksAboutThePerson(question: ScreeningQuestion): boolean {
  const [text, ...options] = [question.question, ...question.options].map(
    (typed) => typed.normalize("NFC").trim(),
  );
  // Boxes not filled in yet are not answers.
  const answers = options.filter(Boolean);
  const groups = answers.filter((answer) => !ANY_GROUP.test(answer));
  const sentences = [text, ...answers.filter((answer) => !GROUP_ANSWER.test(answer))];
  return (
    [text, ...answers].some((part) => PERSONAL_WORDS.test(part)) ||
    sentences.some((part) => ABOUT_THE_PERSON.test(part)) ||
    answers.some((answer) => PERSONAL_ANSWER.test(answer)) ||
    (groups.length > 0 && groups.every((answer) => GROUP_ANSWER.test(answer)))
  );
}

export function screeningQuestionError(
  question: ScreeningQuestion,
): string | null {
  if (question.question.trim().length < 3) {
    return "Write the question (at least 3 characters).";
  }
  if (asksAboutThePerson(question)) {
    return "Screening questions can't ask about age, gender, marriage, pregnancy or family. Change this one or remove it.";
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
  } else if (details.basics.openings > MAX_OPENINGS) {
    errors["basics.openings"] =
      `Enter ${MAX_OPENINGS.toLocaleString("en-IN")} openings or fewer.`;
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
    for (const key of ["experienceMin", "experienceMax"] as const) {
      if (Number(values[key]) > MAX_YEARS) {
        errors[key] = `Enter ${MAX_YEARS} years or fewer.`;
      }
    }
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
    } else if (values.salaryMax === 0 && details.basics.job_type !== "INTERNSHIP") {
      errors.salaryMax = "Enter the salary, or choose Incentive only as the salary type.";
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
  for (const key of [
    "responsibilities",
    "required_qualifications",
    "preferred_qualifications",
  ] as const) {
    const lines = details.content[key]
      .map((line) => line.trim())
      .filter(Boolean);
    if (
      lines.length > MAX_LINES ||
      lines.some((line) => line.length > MAX_LINE_CHARS)
    ) {
      errors[`content.${key}`] =
        `Use up to ${MAX_LINES} lines of up to ${MAX_LINE_CHARS} characters each.`;
    }
  }

  // 5. Skills
  if (!values.skills.length) {
    errors.skills = "Select at least one required skill.";
  }
  if (
    details.skills.experience.some(
      (row) => row.years < 0 || row.years > MAX_YEARS,
    )
  ) {
    errors["skills.experience"] =
      `Enter from 0 to ${MAX_YEARS} years for each skill.`;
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
    } else if (!isShareableLink(url, MAX_APPLY_LINK)) {
      errors["application.external_url"] = LINK_PROBLEM;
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

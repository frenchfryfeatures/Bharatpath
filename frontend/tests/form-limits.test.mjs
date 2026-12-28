import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { component, drawn, nodes, tick, words } from "./support/component.mjs";

/* What a form says when the server refuses, and the limits it shows before
   anything is sent (2026-12-24). Several forms had one fixed sentence for
   every refusal, and one told a college that had paid that it had not. */
const messages = component("lib/api/error-message.ts", {
  "./errors": { ApiError: class ApiError extends Error {} },
  "@/lib/format/labels": component("lib/format/labels.ts", {}).exports,
}).exports;
const links = component("lib/https-link.ts", {}).exports;
const teamInvite = component("lib/api/team-invite-error.ts", { "./error-message": messages }).exports;
const shared = {
  "@/lib/api/error-message": messages,
  "@/lib/api/team-invite-error": teamInvite,
  "@/lib/https-link": links,
};
const refused = (status, code, params = {}) => ({ status, data: { status, code, title: code, params } });
const offline = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const said = (error) => messages.getApiErrorMessage(error);
const event = { preventDefault() {} };
const server = (file) => fs.readFileSync(new URL(`../../backend/app/${file}`, import.meta.url), "utf8");
/** Examples the server's own tests read as well, so the two rules stay equal. */
const examples = (file) => JSON.parse(fs.readFileSync(new URL(`../../backend/tests/fixtures/${file}`, import.meta.url), "utf8"));
/** A Python constant such as `MAX_CODE_USES: Final = 10_000`. */
const limit = (source, name) => Number(new RegExp(`^${name}: Final = ([\\d_]+)`, "m").exec(source)[1].replaceAll("_", ""));

/** A form that is filled in, sent, and drawn again. */
function form(path, name, props, modules = {}, globals = {}) {
  const page = component(path, { ...shared, ...modules }, globals);
  const draw = () => drawn(page.render(() => page.exports[name](props)));
  const find = (match) => nodes(draw()).find(match);
  return {
    draw, find,
    text: () => words(draw()),
    field: (index) => nodes(draw()).filter((node) => node.type === "input")[index],
    send: async () => { find((node) => node.type === "form").props.onSubmit(event); await tick(); return words(draw()); },
  };
}

/* The college's referral code */
const codeForm = (onIssueCode) => form(
  "features/college/students/referral-codes/invite-student-modal.tsx", "InviteStudentModal",
  { isOpen: true, onClose() {}, onIssueCode },
);

test("a referral code outside the server's limits is caught before it is sent, by name", async () => {
  const college = server("modules/college/domain.py");
  assert.equal(limit(college, "MAX_CODE_VALID_DAYS"), 365);
  assert.equal(limit(college, "MAX_CODE_USES"), 10_000);
  const page = codeForm(() => assert.fail("it was sent"));
  page.field(0).props.onChange({ target: { value: "400" } });
  assert.match(await page.send(), /365 days/);
  page.field(0).props.onChange({ target: { value: "90" } });
  page.field(1).props.onChange({ target: { value: "10001" } });
  assert.match(await page.send(), /10,000/);
  assert.deepEqual([page.field(0).props.max, page.field(1).props.max], [365, 10_000]);
  assert.equal(page.field(1).props.value, "10001", "what was typed is still there");
});

test("a refused referral code says why, and blames the plan only when that is the reason", async () => {
  for (const error of [refused(402, "subscription_required"), refused(429, "rate_limited"), offline]) {
    assert.ok((await codeForm(() => Promise.reject(error)).send()).includes(said(error)));
  }
  const other = await codeForm(() => Promise.reject(new Error("no answer"))).send();
  assert.match(other, /Could not issue a code/);
  assert.doesNotMatch(other, /subscription/i);
});

/* The college's student file */
function rosterCard(onUpload) {
  const reader = class { readAsText() { void this.onload({ target: { result: "phone\n9876543210" } }); } };
  const page = form("features/college/students/roster-imports/bulk-upload-card.tsx", "BulkUploadCard", { onUpload }, {}, { FileReader: reader });
  return {
    ...page,
    async choose(file) { page.field(0).props.onChange({ target: { files: [file] } }); await tick(); return page.text(); },
  };
}

test("the student file card names the server's own limit and checks the size first", async () => {
  const college = server("modules/college/domain.py");
  assert.equal(limit(college, "MAX_ROSTER_ROWS"), 5_000);
  assert.equal(limit(college, "MAX_ROSTER_BYTES"), 1_000_000);
  const page = rosterCard(() => assert.fail("it was sent"));
  assert.match(page.text(), /Up to\s+5,000\s+rows/);
  assert.match(await page.choose({ name: "students.csv", size: 1_000_001 }), /1 MB/);
});

test("a college that has sent its invitations for the day is told so, and what still fits", async () => {
  const answers = [
    refused(429, "college_invitations_daily_limit", { left: 2000, retry_after_seconds: 80_000 }),
    refused(429, "college_invitations_daily_limit", { left: 0, retry_after_seconds: 80_000 }),
    offline,
  ];
  const act = async () => { const answer = answers.shift(); if (answer) throw answer; };
  const file = { id: "1", fileName: "students.csv", validRows: 3000, invalidRows: 0, duplicateRows: 0, totalRows: 3000, invitations: { pending: 3000, sent: 0, accepted: 0 } };
  const imports = [{ ...file, state: "COMMITTED" }, { ...file, id: "2", state: "PREVIEW" }];
  const page = form("features/college/students/roster-imports/roster-imports-card.tsx", "RosterImportsCard", { imports, onSend: act, onCommit: act, onDiscard: act });
  const problem = () => words(nodes(page.draw()).filter((node) => node.props.role === "alert"));
  const press = async (name) => { await page.find((node) => node.type === "Button" && words(node).includes(name)).props.onClick(); await tick(); return problem(); };
  assert.equal(problem(), "");
  const some = await press("Send invites");
  assert.match(some, /5,000 invitations a day.*None were sent.*up to 2,000 students/);
  assert.doesNotMatch(some, /too many tries/i, "it tried once");
  const none = await press("Send invites");
  assert.match(none, /5,000 invitations a day.*tomorrow/);
  assert.doesNotMatch(none, /up to/);
  assert.ok((await press("Commit")).includes(said(offline)));
  assert.equal(await press("Send invites"), "", "a sending that worked clears it");
});

test("a refused student file says why instead of always blaming the header row", async () => {
  for (const error of [refused(429, "rate_limited"), refused(402, "subscription_required"), offline]) {
    const text = await rosterCard(() => Promise.reject(error)).choose({ name: "STUDENTS.CSV", size: 20 });
    assert.ok(text.includes(said(error)), text);
    assert.doesNotMatch(text, /header row/);
  }
});

/* The employer's message to an applicant */
function messageForm(send) {
  return form("features/employer/applications/components/application-messages.tsx", "ApplicationMessages", { applicationId: "a1" }, {
    "@/store/employer/applications/applications.api": {
      useGetEmployerMessagesQuery: () => ({ data: [], isLoading: false }),
      useSendEmployerMessageMutation: () => [(body) => ({ unwrap: () => send(body) }), { isLoading: false }],
    },
  });
}
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 16);
const fillMessage = (page, { when = inDays(2), link = "" } = {}) => {
  page.find((node) => node.type === "textarea").props.onChange({ target: { value: "Come and meet us" } });
  page.find((node) => node.type === "DateTimePicker").props.onChange(when);
  page.field(0).props.onChange({ target: { value: link } });
};

test("a refused message says why, and keeps the message", async () => {
  for (const error of [refused(429, "rate_limited"), refused(402, "subscription_required"), offline]) {
    const page = messageForm(() => Promise.reject(error));
    fillMessage(page);
    assert.ok((await page.send()).includes(said(error)));
    assert.equal(page.find((node) => node.type === "textarea").props.value, "Come and meet us");
  }
});

test("a message is not sent with a time that has passed or a link that hides where it goes", async () => {
  const page = messageForm(() => assert.fail("it was sent"));
  fillMessage(page, { when: "2020-01-01T10:00" });
  assert.match(await page.send(), /already passed/);
  fillMessage(page, { when: inDays(400) });
  assert.match(await page.send(), /within the next year/);
  fillMessage(page, { link: "https://meet.google.com@example.org/a" });
  assert.match(await page.send(), /user name/);
  assert.equal(page.field(0).props.maxLength, 1024);
});

/* Adding somebody to a team */
const ABOUT_SOMEBODY_ELSE = [
  "identity_cannot_add_member", "identity_account_exists", "identity_already_in_organisation", "a_conflict_added_later",
];
const employerInvite = (error) => form("features/employer/settings/components/invite-member-modal.tsx", "InviteMemberModal", {}, {
  "@/store/hooks": { useAppDispatch: () => () => {} },
  "@/store/employer/settings": { closeInviteModal: () => ({}), useAddEmployerTeamMemberMutation: () => [() => {}, { isLoading: false, error }] },
}).text();
async function collegeInvite(error) {
  const page = form("features/college/settings/components/college-users.tsx", "CollegeUsers", {}, {
    "../hooks/use-settings": { useSettings: () => ({ users: [], inviteUser: () => Promise.reject(error) }) },
  });
  page.find((node) => node.type === "DataTable").props.header.props.children[1].props.onClick();
  page.field(0).props.onChange({ target: { value: "someone@example.org" } });
  page.find((node) => node.type === "button" && words(node).includes("Add user")).props.onClick();
  await tick();
  return page.text();
}

test("a team invitation never says whether somebody else has an account", async () => {
  const [one] = [teamInvite.teamInviteError(refused(409, ABOUT_SOMEBODY_ELSE[0]))];
  assert.doesNotMatch(one, /candidate|staff|account|organisation|registered/i);
  for (const code of ABOUT_SOMEBODY_ELSE) {
    const error = refused(409, code);
    assert.equal(teamInvite.teamInviteError(error), one, code);
    assert.ok(employerInvite(error).includes(one), code);
    assert.ok((await collegeInvite(error)).includes(one), code);
  }
});

test("a team invitation refused for any other reason says what that reason is", async () => {
  const directory = refused(502, "account_directory_unavailable");
  for (const error of [directory, refused(429, "rate_limited"), offline]) {
    assert.ok(employerInvite(error).includes(said(error)));
    assert.ok((await collegeInvite(error)).includes(said(error)));
  }
  assert.match(teamInvite.teamInviteError(refused(409, "identity_already_a_member")), /already in your team/);
});

/* The job form */
const jobPage = component("features/employer/jobs/create/components/job-create-page.tsx", shared);

test("a job the server refuses shows the server's own reason", () => {
  const fallback = "Could not publish the job";
  const reason = "Confirm that candidates pay no fee or deposit.";
  const refusal = jobPage.inside("jobRefusal");
  assert.equal(refusal(refused(422, "job_details_invalid", { reason }), fallback), reason);
  assert.equal(
    refusal(refused(422, "job_details_invalid", { reason: "maximum experience is below the minimum" }), fallback),
    "Maximum experience is below the minimum.",
  );
  for (const error of [refused(422, "job_details_invalid"), refused(402, "subscription_required"), offline]) {
    assert.equal(refusal(error, fallback), messages.getApiErrorMessage(error, fallback));
  }
});

const jobSchema = component("features/employer/jobs/create/schemas/job.schema.ts", {
  ...shared,
  "../job-form-values": { passingAnswers: () => [] },
  "../threshold": { THRESHOLD_MIN: 700, THRESHOLD_MAX: 990, API_THRESHOLD_MAX: 990 },
}).exports;
const jobDetails = component("features/jobs/job-details.ts", {
  "./posting": component("features/jobs/posting.ts", {}).exports,
}).exports;
/** What the job form says about one posting, by field. */
const jobProblems = (change = () => {}) => {
  const values = {
    title: "Lab assistant", workMode: "ONSITE", location: "Pune", description: "", skills: [],
    experienceMin: "", experienceMax: "", salaryMin: "", salaryMax: "", minScore: 700,
    details: jobDetails.emptyJobDetails(),
  };
  change(values, values.details);
  return jobSchema.validateJob(values);
};

const asked = (question, options = []) => ({
  question, options, type: options.length ? "SINGLE_CHOICE" : "YES_NO", mandatory: true, knockout: false, accepted_answers: [],
});

test("a screening question about the person is caught here in the same words as on the server", () => {
  const questions = examples("screening_questions.json");
  const problem = (question, options) => jobSchema.screeningQuestionError(asked(question, options));
  const about = /age, gender, marriage, pregnancy or family/;
  for (const question of [...questions.refused_words, ...questions.refused]) assert.match(problem(question) ?? "", about, question);
  for (const [question, options] of questions.refused_answers) assert.match(problem(question, options) ?? "", about, options.join(" / "));
  for (const question of questions.accepted) assert.equal(problem(question), null, question);
  for (const [question, options] of questions.accepted_answers) assert.equal(problem(question, options), null, options.join(" / "));
  // A choice still being written has empty boxes, which are not answers.
  assert.match(problem("Which applies to you?", ["Boys", "Girls", ""]) ?? "", about);
  assert.match(problem("Which shifts can you work?", ["", " "]), /at least two options/);
});

test("a question that may not be asked is marked in red, and not the ones beside it", () => {
  const field = component("features/employer/jobs/create/components/screening-questions-field.tsx", {
    "../schemas/job.schema": jobSchema, "@/features/jobs/job-details": jobDetails,
  });
  const value = [asked("Can you work night shifts?"), asked("Are you married?")];
  const boxes = nodes(drawn(field.render(() => field.exports.ScreeningQuestionsField({
    value, onChange() {}, errors: { "screening.1": jobSchema.screeningQuestionError(value[1]) },
  })))).filter((node) => /^Question \d text$/.test(node.props.ariaLabel ?? ""));
  assert.deepEqual(boxes.map((node) => [node.props.value, node.props.invalid]), [["Can you work night shifts?", false], ["Are you married?", true]]);
});

test("a draft with a question the server refuses is stopped before it is sent, at that question", async () => {
  const saved = [];
  const values = {
    title: "Lab assistant", workMode: "ONSITE", location: "Pune", description: "", skills: [],
    experienceMin: "", experienceMax: "", salaryMin: "", salaryMax: "", minScore: 700, details: jobDetails.emptyJobDetails(),
  };
  let errors = {};
  /** Anything a test does not supply is its own name, as in `component`. */
  const rest = (given) => new Proxy(given, { get: (known, key) => known[key] ?? String(key) });
  const change = (send) => () => [(body) => ({ unwrap: async () => send(body) }), { isLoading: false }];
  const page = component("features/employer/jobs/create/components/job-create-page.tsx", {
    ...shared,
    "../schemas/job.schema": jobSchema,
    "@/lib/format/labels": component("lib/format/labels.ts", {}).exports,
    "../hooks/use-job-create-form": { useJobCreateForm: () => ({ values, errors, setErrors: (next) => { errors = next; } }) },
    "../threshold": { previewThreshold: () => 700, sliderMax: () => 990 },
    "../../job-view-data": { jobViewFromForm() {} },
    "@/features/jobs": rest({ optionsOf: () => [] }),
    "@/lib/hooks/use-debounced-value": { useDebouncedValue: (value) => value },
    "@/components/layout/header-context": { usePageHeader() {} },
    "@/features/employer/components/use-confirm-dialog": { useConfirmDialog: () => ({}) },
    "@/lib/feedback/success-feedback": { showSuccessFeedback() {} },
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/store/employer/settings": { useGetEmployerReferenceQuery: () => ({}), useGetEmployerOrganisationQuery: () => ({}) },
    "@/store/employer/ai-interviews": { useGetInterviewPricesQuery: () => ({}) },
    "@/store/employer/jobs": {
      useCreateEmployerJobMutation: change((body) => { saved.push(body); return { id: "job" }; }),
      useUpdateEmployerJobMutation: change(), usePublishEmployerJobMutation: change(),
      usePauseEmployerJobMutation: change(), useCloseEmployerJobMutation: change(),
      usePreviewEmployerJobThresholdQuery: () => ({}),
    },
    "./posting-fields": rest({ suggestions: () => ({}) }),
    "./composer-tools": rest({ useRecovery: () => ({ clear() {} }) }),
  }, { window: { requestAnimationFrame() {}, setTimeout() {} } });
  const draw = () => drawn(page.render(() => page.exports.JobCreatePage({})));
  const save = async () => {
    nodes(draw()).find((node) => node.type === "button" && words(node).trim() === "Save as draft").props.onClick();
    await tick();
  };
  values.details.screening_questions = [asked("Can you work night shifts?"), asked("Are you married?")];
  await save();
  assert.deepEqual(saved, []);
  assert.deepEqual(Object.keys(errors), ["screening.1"], "only what stops the save, though the job is unfinished");
  assert.match(nodes(draw()).find((node) => node.type === "ScreeningQuestionsField").props.errors["screening.1"], /marriage/);
  assert.match(words(draw()), /The job was not saved\. Change or remove the question in red/);
  // Changed, the unfinished draft is saved as before.
  values.details.screening_questions[1] = asked("Can you travel to Nashik?");
  await save();
  assert.deepEqual(saved.map((body) => body.partial), [true]);
});

test("a job's application link must be a real https address that shows where it goes", () => {
  const problem = (url) => jobProblems((_, details) => {
    Object.assign(details.application, { method: "EXTERNAL", external_url: url });
  })["application.external_url"];
  for (const url of [
    "https://careers.example.com/apply?id=7#form", "https://example.in", " https://jobs.example.com:8443/a ",
    "https://example.com/@team/apply",
  ]) assert.equal(problem(url), undefined, url);
  for (const url of [
    "http://example.com", "javascript:alert(1)", "https://", "https://localhost/apply", "https:///example.com",
    "https://user:pw@example.com/", "https://google.com@example.org/", "https://@example.com/",
    "https://google.com\\@example.org/", "https://example.com/a b", "https://example.com/\u0000",
    `https://example.com/${"a".repeat(500)}`,
  ]) assert.match(problem(url) ?? "", /starting with https/, url);
  assert.match(problem(""), /required/);
});

test("the job form stops at the numbers the server stops at", () => {
  const server_ = server("modules/jobs/details.py");
  assert.match(server_, /openings: .*le=10_000/);
  assert.match(server_, /years: .*le=50\)/);
  assert.match(server_, /Line = .*max_length=500/);
  assert.match(server_, /Lines = .*max_length=30\)/);
  const problems = jobProblems((values, details) => {
    details.basics.openings = 10_001;
    details.posting.experience = "RANGE";
    Object.assign(values, { experienceMin: 51, experienceMax: 60 });
    details.content.responsibilities = Array(31).fill("Record samples");
    details.content.required_qualifications = ["a".repeat(501)];
    details.content.preferred_qualifications = ["a".repeat(501)];
    details.skills.experience = [{ skill: "Excel", years: 99 }];
  });
  assert.match(problems["basics.openings"], /10,000/);
  for (const key of ["experienceMin", "experienceMax", "skills.experience"]) assert.match(problems[key], /50 years/, key);
  for (const key of ["responsibilities", "required_qualifications", "preferred_qualifications"]) {
    assert.match(problems[`content.${key}`], /30 lines.*500 characters/, key);
  }
  const fine = jobProblems((values, details) => {
    details.basics.openings = 10_000;
    details.posting.experience = "RANGE";
    Object.assign(values, { experienceMin: 0, experienceMax: 50 });
    details.content.responsibilities = [...Array(30).fill("a".repeat(500)), " ", ""];
    details.content.required_qualifications = ["B.Sc."];
    details.skills.experience = [{ skill: "Excel", years: 50 }];
  });
  for (const key of ["basics.openings", "experienceMin", "experienceMax", "skills.experience", "content.responsibilities", "content.preferred_qualifications"]) {
    assert.equal(fine[key], undefined, key);
  }
});

test("a job that pays nothing has to say so", () => {
  const pay = (type, max, job = "FULL_TIME") => jobProblems((values, details) => {
    details.basics.job_type = job;
    details.compensation.salary_type = type;
    Object.assign(values, { salaryMin: 0, salaryMax: max });
  }).salaryMax;
  assert.match(pay("RANGE", 0), /choose Incentive only as the salary type/);
  assert.equal(pay("RANGE", 25_000), undefined);
  assert.equal(pay("INCENTIVE_ONLY", 0), undefined);
  assert.equal(pay("STIPEND", 0, "INTERNSHIP"), undefined);
});

test("a job never holds more benefits than the server keeps", () => {
  const fields = component("features/employer/jobs/create/components/posting-fields.tsx", shared);
  const limits = (benefits) => {
    const tree = drawn(fields.render(() => fields.exports.PayExtras({
      p: { candidate_fee: false }, patch() {}, benefits() {},
      values: { salaryMax: "", details: { compensation: { salary_type: "FIXED", period: "MONTHLY" }, content: { benefits } } },
    })));
    const chosen = nodes(tree).filter((node) => node.type === "button" && node.props["aria-pressed"] === false && node.props.disabled);
    return { full: chosen.length > 0, custom: nodes(tree).find((node) => node.type === "TagInput").props.max };
  };
  assert.deepEqual(limits(["PF", "ESI"]), { full: false, custom: 10 });
  const all = nodes(drawn(fields.render(() => fields.exports.PayExtras({
    p: { candidate_fee: false }, patch() {}, benefits() {},
    values: { salaryMax: "", details: { compensation: { salary_type: "FIXED", period: "MONTHLY" }, content: { benefits: [] } } },
  })))).filter((node) => node.type === "button" && node.props["aria-pressed"] === false).map((node) => words(node).replace("+", "").trim())
    .filter((label) => label !== "Yes" && label !== "No");
  assert.equal(limits(all).custom, 30 - all.length, "the whole list and the employer's own come to 30");
  assert.equal(limits([...all.slice(1), ...Array.from({ length: 31 - all.length }, (_, i) => `Own ${i}`)]).full, true);
});

test("the company number box asks for a CIN or an LLPIN, and takes both as people type them", () => {
  const kyb = component("features/employer/onboarding/kyb-form.ts", {
    "@/lib/format/labels": component("lib/format/labels.ts", {}).exports,
  }).exports;
  const field = {
    code: "cin", label: "CIN or LLPIN", type: "TEXT", required: false, max_length: 21,
    pattern: /CIN_OR_LLPIN_PATTERN: Final = \(\s+r"([^"]+)"/.exec(server("core/forms.py"))[1],
  };
  const hint = kyb.validateField(field, "12345");
  assert.match(hint, /21-character CIN.*LLPIN.*AAB-1234/);
  for (const typed of ["U72900KA2020PTC123456", "u72900ka2020ptc123456", "AAB-1234", "aab 1234", "AAB1234"]) {
    assert.equal(kyb.validateField(field, typed), undefined, typed);
  }
  assert.equal(kyb.wireValue(field, " aab-1234 "), "AAB-1234");
});

test("a discount code's numbers stop where the server's do", () => {
  const drawer = component("features/admin/discount-codes/create-code-drawer.tsx", {
    ...shared,
    "@/hooks/use-scroll-lock": { useScrollLock() {} },
    "@/store/hooks": { useAppDispatch: () => () => {} },
    "@/store/api/admin-api": { useCreateAdminDiscountCodeMutation: () => [() => assert.fail("it was sent"), { isLoading: false }] },
    "../shared/form": component("features/admin/shared/form.tsx", {}).exports,
  }, { document: { addEventListener() {}, removeEventListener() {} } });
  const draw = () => drawn(drawer.render(() => drawer.exports.CreateCodeDrawer({ onClose() {} })));
  const change = (id, value) => nodes(draw()).find((node) => node.type === "input" && node.props.id === id).props.onChange({ target: { value } });
  const select = (options, value) => nodes(draw()).find((node) => node.type === "SelectDropdown" && node.props.options.some((o) => o.value === options)).props.onChange(value);
  const problems = () => { nodes(draw()).find((node) => node.type === "form").props.onSubmit(event); return words(draw()); };
  const ids = nodes(draw()).filter((node) => node.type === "input").map((node) => node.props.id);
  select("percent", "amount");
  change(ids[1], "21474836.48");
  change(ids[2], "2147483648");
  const text = problems();
  assert.match(text, /₹2,14,74,836\.47/);
  assert.match(text, /2,14,74,83,647/);
  assert.equal(nodes(draw()).find((node) => node.props?.id === ids[1]).props.value, "21474836.48", "what was typed is still there");
});

/* Pasting a resume */
test("the paste box says how long a resume may be, counts down near the end and keeps the text", async () => {
  assert.equal(limit(server("modules/resume/parser.py"), "MAX_TEXT_CHARS"), 30_000);
  const sent = [];
  const page = form("features/student/onboarding/components/intake-steps.tsx", "PasteStep", { onBack() {}, onCreated() {} }, {
    "@/components/assistant/pinned-bar": { usePinnedBar: () => ({}) },
    "./ui": { fieldClass: "", fieldBorder: () => "", ErrorNote: "ErrorNote", PillButton: "PillButton" },
    "@/store/student": { useSubmitResumeTextMutation: () => [(text) => { sent.push(text); return { unwrap: async () => ({ resumeVersionId: "r1" }) }; }, { isLoading: false }] },
  });
  const box = () => page.find((node) => node.type === "textarea");
  const paste = (length) => { box().props.onChange({ target: { value: "a".repeat(length) } }); return page.text(); };
  assert.match(page.text(), /30,000/);
  assert.match(paste(29_000), /1,000\s+characters left/);
  assert.match(paste(30_001), /1\s+character over/);
  assert.equal(box().props.value.length, 30_001, "nothing is cut off");
  assert.equal(box().props["aria-invalid"], true);
  assert.match(await page.send(), /30,000 characters/);
  assert.deepEqual(sent, []);
  paste(30_000);
  await page.send();
  assert.equal(sent[0].length, 30_000);
});

/* The rest of the employer, college and student forms */
const companyProblems = (...sent) => component("features/employer/settings/components/company-tab.tsx", shared).inside("companyProblems")(...sent);

test("a college profile says why it was not saved, and keeps what was typed", async () => {
  assert.match(server("modules/college/schemas.py"), /[Nn]ame.*min_length=2, max_length=255/);
  const sent = [];
  let typed = "A";
  let answer = async () => {};
  const page = form("features/college/settings/components/college-profile.tsx", "CollegeProfile", {}, {
    "../hooks/use-settings": { useSettings: () => ({
      organisation: {}, isLoadingProfile: false, isSavingProfile: false,
      draftName: typed, setDraftName: (next) => { typed = next; }, draftInstitutionType: "POLYTECHNIC", setDraftInstitutionType() {},
      saveProfile: async () => { sent.push(typed); await answer(); },
    }) },
    "../types": { INSTITUTION_TYPE_OPTIONS: [] },
  });
  const save = async () => { page.find((node) => node.type === "button").props.onClick(); await tick(); return page.text(); };
  const type = (value) => page.field(0).props.onChange({ target: { value } });
  assert.match(await save(), /2 to 255 characters/);
  type("a".repeat(256));
  assert.match(await save(), /2 to 255 characters/);
  assert.equal(page.field(0).props["aria-invalid"], true);
  type("Government Polytechnic www.example.org");
  assert.match(await save(), /without a web or email address/);
  assert.deepEqual(sent, []);
  type("Government Polytechnic, Pune");
  answer = async () => { throw offline; };
  assert.ok((await save()).includes(said(offline)));
  assert.equal(page.field(0).props.value, "Government Polytechnic, Pune");
  answer = async () => {};
  assert.doesNotMatch(await save(), /characters|connection/);
});

test("a college whose stored name the rule would refuse can still change its type", async () => {
  const organisation = { name: "Example College example.in", institutionType: "OTHER" };
  const sent = [];
  const update = (changes) => ({ unwrap: async () => { sent.push(JSON.parse(JSON.stringify(changes))); } });
  const quiet = (given = {}) => new Proxy({}, { get: (_, key) => given[key] ?? (/Query$/.test(String(key)) ? () => ({}) : () => [() => {}, {}]) });
  const settings = component("features/college/settings/hooks/use-settings.ts", {
    "next/navigation": { useSearchParams: () => new URLSearchParams() },
    "@/store/college/settings/settings.api": quiet({
      useGetCollegeOrganisationQuery: () => ({ data: organisation, isLoading: false }),
      useUpdateCollegeOrganisationMutation: () => [update, { isLoading: false }],
    }),
    "@/store/college/billing/billing.api": quiet(),
  });
  const page = form("features/college/settings/components/college-profile.tsx", "CollegeProfile", {}, {
    "../hooks/use-settings": { useSettings: () => settings.render(() => settings.exports.useSettings("profile")) },
    "../types": { INSTITUTION_TYPE_OPTIONS: [] },
  });
  const save = async () => { page.find((node) => node.type === "button").props.onClick(); await tick(); return page.text(); };
  page.find((node) => node.type === "Dropdown").props.onChange("POLYTECHNIC");
  assert.doesNotMatch(await save(), /web or email address/);
  assert.deepEqual(sent, [{ institutionType: "POLYTECHNIC" }], "only what changed");
  page.field(0).props.onChange({ target: { value: "Example Institute example.in" } });
  assert.match(await save(), /without a web or email address/);
  page.field(0).props.onChange({ target: { value: "Example Institute" } });
  await save();
  assert.deepEqual(sent.at(-1), { name: "Example Institute", institutionType: "POLYTECHNIC" });
});

test("an organisation's website stops at the length the server keeps", () => {
  assert.match(server("modules/employer/schemas.py"), /website: Annotated\[str \| None, Field\(default=None, max_length=255\)\]/);
  const problem = (website) => companyProblems({ website, tradeName: "" }, null).website;
  const long = (length) => "https://acme.in/".padEnd(length, "a");
  assert.equal(problem(""), undefined, "it is optional");
  assert.equal(problem(long(255)), undefined);
  assert.match(problem(long(256)), /255 characters/);
  assert.match(problem("http://acme.in"), /https:\/\//);
});

test("an organisation's name holds no web or email address, as the server says", async () => {
  const names = examples("organisation_names.json");
  for (const name of names.refused) assert.equal(links.holdsAnAddress(name), true, name);
  for (const name of names.accepted) assert.equal(links.holdsAnAddress(name), false, name);
  // Signing up, as an employer and as a college.
  const validate = component("features/employer/onboarding/components/organisation-step.tsx", shared).inside("validate");
  const organisation = { businessType: "MNC", industry: "IT" };
  assert.match(validate({ ...organisation, legalName: "Acme www.example.test" }).legalName, /without a web or email address/);
  assert.equal(validate({ ...organisation, legalName: "Acme Hiring Pvt. Ltd." }).legalName, undefined);
  const college = form("features/college/onboarding/components/institution-step.tsx", "InstitutionStep", { onCreated: async () => {} }, {
    "@/store/college/settings/settings.api": { useCreateCollegeOrganisationMutation: () => [() => assert.fail("it was sent"), { isLoading: false }] },
    "@/features/employer/onboarding/components/kyb-field": { FieldError: "FieldError", renderFieldLabel: (label) => label, inputBorder: () => "" },
    "../institution-types": { INSTITUTION_TYPES: [] },
  });
  college.field(0).props.onChange({ target: { value: "Example College info@example.test" } });
  await college.send();
  assert.match(college.find((node) => node.type === "FieldError" && node.props.id === "college-name-error").props.message, /without a web or email address/);
  // Staff making the account for them are told at the name, before it is sent.
  for (const [segment, label] of [["employers", "Legal name"], ["institutions", "Institution name"]]) {
    const staff = form("features/admin/users/components/create-user-drawer.tsx", "CreateUserDrawer", { segment, mode: "create", onClose() {} }, {
      "../../shared/form": { ...component("features/admin/shared/form.tsx", {}).exports, FormField: "FormField" },
      "@/store/api/admin-api": new Proxy({}, { get: (_, key) => (/Query$/.test(String(key)) ? () => ({}) : () => [() => assert.fail("it was sent"), {}]) }),
      "@/store/employer/settings/settings.api": { useGetEmployerReferenceQuery: () => ({}) },
      "@/store/hooks": { useAppDispatch: () => () => {} },
      "@/hooks/use-scroll-lock": { useScrollLock() {} },
      "@/features/college/onboarding/institution-types": { INSTITUTION_TYPES: [] },
      "@/features/student/onboarding/constants": { INDIAN_STATES: [] },
    });
    const box = () => staff.find((node) => node.props.label === label);
    nodes(box()).find((node) => node.type === "input").props.onChange({ target: { value: "Acme www.example.test" } });
    await staff.send();
    assert.match(box().props.error ?? "", /without a web or email address/, segment);
  }
  // A brand name saved before the rule stands until somebody changes it.
  const old = { website: "", tradeName: "Acme www.example.test" };
  assert.equal(companyProblems(old, old).tradeName, undefined);
  assert.match(companyProblems(old, { ...old, tradeName: "Acme" }).tradeName, /without a web or email address/);
});

test("the largest team managed is asked in the profile and never at sign-up", async () => {
  const saved = [];
  let details = { work_status: "FRESHER" };
  const rules = (visible_when) => ({ required_when: "NEVER", visible_when, education_max_years: 7 });
  const answered = (data) => ({ data, currentData: data, isLoading: false, refetch() {} });
  const nothing = () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }];
  const api = component("features/student/profile/career-api.ts", { "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({}) } } }).exports;
  const open = (props) => {
    const page = component("features/student/profile/career-form.tsx", {
      ...shared,
      "@/store/student": { useGetStudentProfileQuery: () => answered({ fullName: "Kavya Nair" }), useUpdateStudentNameMutation: nothing },
      "@/store/hooks": { useAppSelector: () => undefined },
      "@/features/student/onboarding/components/ui": { Field: "Field", PillButton: "PillButton", fieldBorder: () => "", fieldClass: "" },
      "./career-api": {
        ...api,
        useGetCareerFieldsQuery: () => answered([
          { key: "work_status", type: "select", label: "Work status", section: "employment", options: [], rules: rules("ALWAYS") },
          { key: "team_size_managed", type: "number", label: "Largest team managed", section: "employment", options: [], rules: rules("PROFILE") },
        ]),
        useGetCareerProfileQuery: () => answered({ details }), useGetCareerIdentityQuery: () => answered({}),
        useSaveCareerProfileMutation: () => [(body) => { saved.push(body.details.team_size_managed); return { unwrap: async () => ({}) }; }, { isLoading: false }],
        usePrefillCareerProfileMutation: nothing, usePreviewSignupResumeMutation: nothing, useIntakeCareerResumeMutation: nothing,
      },
      "./conversation-validation": component("features/student/profile/conversation-validation.ts", { "../salary": { isProfileSalary: () => false } }).exports,
      "@/lib/ui/focus-form-error": { focusFormError() {} },
      "./education-field": { useEducationAutoNA: () => false }, "./education-state": { isEducationKey: () => false, educationErrors: () => ({}) },
      "./taxonomy-state": { isTaxonomyKey: () => false, taxonomyErrors: () => ({}) },
      "../salary": { isProfileSalary: () => false, profileFieldLabel: (_, label) => label },
    });
    const draw = () => nodes(page.render(() => page.exports.CareerForm({ onDone() {}, onBack() {}, initialSection: 1, ...props })));
    draw();
    return { draw, box: () => draw().find((node) => node.type === "Field" && node.props.id === "career-team_size_managed") };
  };
  assert.equal(open({}).box(), undefined, "sign-up");
  const profile = open({ editing: true, editSection: "employment" });
  assert.equal(profile.box().props.label, "Largest team managed", "a fresher can have led people too");
  for (const [typed, why] of [[100_001, /from 0 to 100000/], [-1, /whole number/], [2.5, /whole number/]]) {
    details = { work_status: "FRESHER", team_size_managed: typed };
    const page = open({ editing: true, editSection: "employment" });
    page.draw().find((node) => node.type === "form").props.onSubmit(event);
    await tick();
    assert.match(page.box().props.error ?? "", why, String(typed));
  }
  assert.deepEqual(saved, []);
  details = { work_status: "FRESHER", team_size_managed: 12 };
  open({ editing: true, editSection: "employment" }).draw().find((node) => node.type === "form").props.onSubmit(event);
  await tick();
  assert.deepEqual(saved, [12]);
  assert.match(server("modules/candidate/career.py"), /team_size_managed: .*ge=0, le=100_000/);
});

test("languages are read from the resume, and changed there", () => {
  const open = (professional) => {
    const page = component("features/student/profile/career-overview.tsx", {
      ...shared,
      "./career-api": {
        ...component("features/student/profile/career-api.ts", { "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({}) } } }).exports,
        useGetCareerProfileQuery: () => ({ data: { details: {}, professional } }),
        useGetCareerIdentityQuery: () => ({}), useGetCareerFieldsQuery: () => ({ data: [] }),
      },
      "./profile-display": { profileValueText: String },
      "../salary": component("features/student/salary.ts", {}).exports,
      "@/store/api/profile-image-api": { useGetProfileImageQuery: () => ({}) },
    }, { document: { querySelector: () => null } });
    const tree = drawn(page.render(() => page.exports.CareerOverview({ fullName: "Kavya Nair", email: "" })));
    return { text: words(tree), links: nodes(tree).filter((node) => node.type === "Link" || node.type === "default").map((node) => node.props.href).filter(Boolean) };
  };
  const known = open({ languages: [{ name: "Hindi", proficiency: "Native" }, { name: "English" }], projects: [] });
  assert.match(known.text, /Hindi, Native · English/);
  assert.doesNotMatch(known.text, /projects|kept on your resume/);
  for (const professional of [null, { languages: [], projects: [{ name: "Sales dashboard" }] }]) {
    const page = open(professional);
    assert.match(page.text, /Your languages are kept on your resume/);
    assert.ok(page.links.includes("/student/profile/resume/edit?from=resume-details&section=languages"), page.links.join());
  }
  assert.doesNotMatch(known.text, /leadership/);
});

test("editing a profile says which limit an answer is over, beside it", async () => {
  const saved = [];
  let details = {};
  const field = (key, type) => ({ key, type, label: key, section: "employment", options: [] });
  const answered = (data) => ({ data, currentData: data, isLoading: false, refetch() {} });
  const nothing = () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }];
  const edit = async (next) => {
    details = next;
    const page = component("features/student/profile/career-form.tsx", {
      ...shared,
      "@/store/student": { useGetStudentProfileQuery: () => answered({ fullName: "Kavya Nair" }), useUpdateStudentNameMutation: nothing },
      "@/store/hooks": { useAppSelector: () => undefined },
      "@/features/student/onboarding/components/ui": { Field: "Field", PillButton: "PillButton", fieldBorder: () => "", fieldClass: "" },
      "./career-api": {
        useGetCareerFieldsQuery: () => answered([field("job_title", "text"), field("key_skills", "list"), field("current_city", "text")]),
        useGetCareerProfileQuery: () => answered({ details }), useGetCareerIdentityQuery: () => answered({}),
        visibleCareerField: () => true, careerFieldRequired: () => false, careerDetailsForSave: (value) => value,
        incompleteCareerFields: () => [],
        useSaveCareerProfileMutation: () => [(body) => { saved.push(body.details); return { unwrap: async () => ({}) }; }, { isLoading: false }],
        usePrefillCareerProfileMutation: nothing, usePreviewSignupResumeMutation: nothing, useIntakeCareerResumeMutation: nothing,
      },
      "./conversation-validation": component("features/student/profile/conversation-validation.ts", { "../salary": { isProfileSalary: () => false } }).exports,
      "@/lib/ui/focus-form-error": { focusFormError() {} },
      "./education-field": { useEducationAutoNA: () => false }, "./education-state": { isEducationKey: () => false, educationErrors: () => ({}) },
      "./taxonomy-state": { isTaxonomyKey: () => false, taxonomyErrors: () => ({}) },
      "../salary": { isProfileSalary: () => false, profileFieldLabel: (_, label) => label },
    });
    const draw = () => nodes(page.render(() => page.exports.CareerForm({ editing: true, editSection: "employment", initialSection: 1, onDone() {}, onBack() {} })));
    draw().find((node) => node.type === "form").props.onSubmit(event);
    await tick();
    return (key) => draw().find((node) => node.type === "Field" && node.props.id === `career-${key}`).props.error;
  };
  // Typed with semicolons, a whole list is one skill.
  const skills = await edit({ job_title: "Cook", key_skills: ["Tandoor; Baking; ".repeat(6).trim()], current_city: "" });
  assert.match(skills("key_skills"), /comma-separated.*80 characters/);
  const title = await edit({ job_title: "a".repeat(301), key_skills: [], current_city: "" });
  assert.match(title("job_title"), /300 characters/);
  assert.deepEqual(saved, []);
  // An old answer the server still takes never stops an edit beside it.
  await edit({ job_title: "-", key_skills: ["Tandoor"], current_city: "Pune / Mumbai" });
  assert.equal(saved.length, 1);
});

test("the study years offered and typed are the ones the server takes", () => {
  const oldest = Number(/starting_year: .*ge=(\d+)/.exec(server("modules/candidate/career.py"))[1]);
  assert.equal(oldest, 1950);
  const chat = component("features/student/profile/conversation-validation.ts", { "../salary": { isProfileSalary: () => false } }).exports;
  const field = (key) => ({ key, type: "number", label: key, section: "education", options: [] });
  const answered = (data) => ({ data, currentData: data, isLoading: false, refetch() {} });
  const nothing = () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }];
  const page = component("features/student/profile/career-form.tsx", {
    ...shared,
    "@/store/student": { useGetStudentProfileQuery: () => answered({ fullName: "Kavya Nair" }), useUpdateStudentNameMutation: nothing },
    "@/store/hooks": { useAppSelector: () => undefined },
    "@/features/student/onboarding/components/ui": { Field: "Field", PillButton: "PillButton", fieldBorder: () => "", fieldClass: "" },
    "./career-api": {
      useGetCareerFieldsQuery: () => answered([field("starting_year"), field("passing_year")]),
      useGetCareerProfileQuery: () => answered({ details: {} }), useGetCareerIdentityQuery: () => answered({}),
      visibleCareerField: () => true, careerFieldRequired: () => false, careerDetailsForSave: (value) => value,
      incompleteCareerFields: () => [], useSaveCareerProfileMutation: nothing,
      usePrefillCareerProfileMutation: nothing, usePreviewSignupResumeMutation: nothing, useIntakeCareerResumeMutation: nothing,
    },
    "./conversation-validation": chat,
    "./education-field": { useEducationAutoNA: () => false }, "./education-state": { isEducationKey: () => false, educationErrors: () => ({}) },
    "./taxonomy-state": { isTaxonomyKey: () => false, taxonomyErrors: () => ({}) },
    "../salary": { isProfileSalary: () => false, profileFieldLabel: (_, label) => label },
  });
  const draw = () => nodes(page.render(() => page.exports.CareerForm({ editing: true, editSection: "education", initialSection: 2, onDone() {}, onBack() {} })));
  draw();
  for (const key of ["starting_year", "passing_year"]) {
    const years = draw().find((node) => node.type === "AppSelect" && node.props.id === `career-${key}`)
      .props.options.map((option) => Number(option.value)).filter(Boolean);
    assert.equal(Math.min(...years), oldest, `${key} in the list`);
    assert.match(chat.parseConversationAnswer(field(key), String(oldest - 1), true, {}).error, new RegExp(`from ${oldest} to`), `${key} in the chat`);
    assert.equal(chat.parseConversationAnswer(field(key), String(oldest), true, {}).value, oldest);
  }
});

test("a long list of skills pasted into the resume builder is all added", () => {
  const added = [];
  const page = component("features/student/onboarding/components/resume-builder-step.tsx", {
    "@/lib/format/labels": component("lib/format/labels.ts", {}).exports,
    "@/store/student": { useGetBuilderSkillsQuery: () => ({}) },
    "@/lib/hooks/use-debounced-value": { useDebouncedValue: (value) => value },
    "@/lib/feedback/success-feedback": { showErrorFeedback() {}, showSuccessFeedback() {} },
    "@/lib/resume/editor-contract.json": { default: {} },
  });
  const draw = () => page.render(() => page.inside("BadgeListField")({
    label: "Skills", singular: "skill", value: [], onChange: (value) => added.push(value), maxItems: 150, maxLength: 300,
  }));
  /** What a browser does with a box: it cuts what is pasted to `maxLength`. */
  const paste = (text) => {
    const box = nodes(draw()).find((node) => node.type === "input");
    box.props.onChange({ target: { value: text.slice(0, box.props.maxLength ?? text.length) } });
    nodes(draw()).find((node) => node.type === "input").props.onKeyDown({ key: "Enter", preventDefault() {} });
    return words(draw());
  };
  const skills = Array.from({ length: 60 }, (_, i) => `Skill number ${i}`);
  paste(skills.join(", "));
  assert.equal(JSON.stringify(added.pop()), JSON.stringify(skills));
  // One that is too long is refused with the reason, never cut.
  assert.match(paste("a".repeat(301)), /under 300 characters/);
  assert.deepEqual(added, []);
});

test("a colleague who could not be removed stays in the list, with the reason", async () => {
  const user = { userId: "u1", email: "asha@example.org", displayName: "Asha", initials: "A", role: "COLLEGE_ADMIN", roleLabel: "Admin" };
  let answer = async () => { throw refused(409, "identity_last_owner"); };
  const page = form("features/college/settings/components/college-users.tsx", "CollegeUsers", {}, {
    "../hooks/use-settings": { useSettings: () => ({ users: [user], removeUser: () => answer() }) },
  });
  const remove = async () => {
    page.find((node) => node.type === "DataTable").props.columns.find((column) => column.id === "actions").cell(user).props.onClick();
    await tick();
    return page.text();
  };
  // The screen's own word, and the one thing that can be done about it here.
  assert.match(await remove(), /needs at least one admin. Add another admin first/);
  answer = async () => { throw offline; };
  assert.ok((await remove()).includes(said(offline)));
  answer = async () => {};
  assert.equal((await remove()).trim(), "", "the old reason goes once it works");
});

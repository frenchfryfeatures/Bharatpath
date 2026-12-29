// The student's own resume page: the resume read back, and a new one compared
// with their profile before it is saved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodes, words } from "./support/component.mjs";
import { LEVELS, RESUME } from "./support/career.mjs";
import { hook, settled } from "./support/hook.mjs";
import { html, lines, loader } from "./support/html.mjs";

const messages = { "@/assets/bharatpath-icon.png": "" };
const answered = (data, more = {}) => ({ data, currentData: data, isLoading: false, isFetching: false, isError: false, refetch: async () => {}, ...more });
const done = (work = async () => ({})) => () => [(body) => ({ unwrap: () => work(body) }), { isLoading: false }];
const EMPTY = { ...RESUME, full_name: "", headline: "", location: "", summary: "", contacts: { ...RESUME.contacts, email: "" }, experience: [], education: [], projects: [], skills: [], certifications: [], languages: [] };
const PARTS = ["Basics", "Summary", "Experience", "Internships", "Projects", "Education", "Skills", "Certifications", "Languages", "Achievements", "Interests"];

/** The resume read back. */
function details(version, props = {}) {
  const { StructuredResumeReview } = loader({
    ...messages, "@/components/assistant/pinned-bar": { usePinnedBar: () => ({ current: null }) },
    "@/store/student": { useConfirmResumeVersionMutation: done(), useRenderResumeDocumentMutation: done(), usePreviewResumeDocumentMutation: done() },
  })("features/student/onboarding/components/structured-resume-review.tsx");
  return html(StructuredResumeReview, {
    version: { resumeVersionId: "1", confirmed: true, scoreRetryable: false, ...version }, confirmLabel: "Update Bharatpath Score", onConfirmed() {}, onRefreshScoringWindow() {}, ...props,
  });
}
const headings = (page) => [...page.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map(([, title]) => title);

test("every part of a resume is shown in the app's order, and an empty one says so", () => {
  const full = details({ structuredResume: RESUME, studyLevels: LEVELS });
  assert.deepEqual(headings(full), PARTS);
  const text = lines(full);
  assert.ok(text.indexOf("Your details") === 0 && text.indexOf("Internships") < text.findIndex((line) => /Marketing intern/.test(line)));
  assert.ok(text.includes("Marathi · Native"));
  // LinkedIn, GitHub, Website and Phone, and the two lists with nothing in them.
  assert.equal(text.filter((line) => line === "Not added yet").length, 6);

  const empty = details({ structuredResume: EMPTY });
  assert.deepEqual(headings(empty), PARTS);
  assert.equal(lines(empty).filter((line) => line === "Not added yet").length, 18, "eight basics and ten parts");
});

test("the score can be updated only from the resume they have, and only when it may be", () => {
  const window = { remaining: 7, resetsAt: null, intervalDays: 15, canConfirmNow: true };
  const unscored = { structuredResume: RESUME, confirmed: false };
  assert.match(details(unscored, { scoringWindow: window }), /Update Bharatpath Score/);
  assert.match(details(unscored, { scoringWindow: { ...window, canConfirmNow: false } }), /disabled=""[^>]*>[^<]*(<[^>]*>)*Bharatpath Score update unavailable/);
  assert.doesNotMatch(details(unscored, { scoringWindow: window, hideScoreAction: true }), /Score|score updates|data-pinned-bar/);
  assert.match(details({ structuredResume: RESUME }, { scoringWindow: window }), /7 of 10 score updates remaining/);
});

/** The whole page, run by hand. */
async function open({ versions = [{ resumeVersionId: "1", current: true, source: "UPLOAD" }], review, fields = [], details: saved = {}, draft } = {}) {
  const world = { went: [], toasts: [], saved: [], guard: null };
  const run = hook((load) => load("features/student/profile/resume-details.tsx").ResumeDetails, {
    ...messages,
    "next/navigation": { useRouter: () => ({ push: (href) => world.went.push(href) }), usePathname: () => "" },
    "next/link": { default: "a", __esModule: true },
    "@/features/student/shell": { StudentPage: "main" }, "@/features/student/components": { StudentErrorState: "error" },
    "@/features/student/onboarding/components/intake-steps": { PasteStep: function PasteStep() {}, resumeFileProblem: () => "That file cannot be read." },
    "@/features/student/onboarding/components/parsing-step": { ParsingStep: function ParsingStep() {} },
    "@/features/student/onboarding/components/review-step": { ReviewStep: function ReviewStep() {} },
    "@/features/student/onboarding/components/resume-draft-changes": { useComparedResume: () => ({}) },
    "@/lib/feedback/success-feedback": { showErrorFeedback: (said) => world.toasts.push(said), showSuccessFeedback: (said) => world.toasts.push(said) },
    "@/hooks/use-leave-guard": { useLeaveGuard: (active, { onLeave }) => (world.guard = {
      active, asked: Boolean(world.guard?.asked), ask(href) { world.guard.asked = true; world.to = href; }, stay() { world.guard.asked = false; }, go() { world.guard.asked = false; onLeave(); },
    }) },
    "@/store/student": {
      useGetResumeVersionsQuery: () => answered(versions), useGetBuilderDraftQuery: () => answered(draft), useGetBuilderTemplatesQuery: () => answered(),
      useCompleteResumeUploadMutation: done(), useCreateResumeUploadMutation: done(), useRenderResumeDocumentMutation: done(), useUploadResumeFileMutation: done(),
    },
    "./career-api": {
      ...loader({ ...messages, "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({}), enhanceEndpoints: () => ({ injectEndpoints: () => ({}) }) } } })("features/student/profile/career-api.ts"),
      useGetResumeImportQuery: () => review ?? answered(), useGetCareerProfileQuery: () => answered(), useLazyGetProfileResumeDocumentQuery: () => [() => {}, {}],
      useGetCareerFieldsQuery: (_, { skip }) => answered(skip ? undefined : fields),
      useSavePrimaryResumeMutation: done(async (body) => { world.saved.push(body); return { details: saved }; }),
    },
  });
  world.draw = () => nodes(run.render());
  world.words = () => words(run.render()).replace(/\s+/g, " ");
  world.find = (match) => world.draw().find(match);
  world.press = async (name) => {
    const button = world.find((node) => node.type === "button" && words(node).trim() === name);
    assert.ok(button, `no ${name}`);
    button.props.onClick();
    await settled();
  };
  /** A new file was read, and waits to be saved. */
  world.upload = () => {
    world.find((node) => node.type === "input").props.onChange({ target: { files: [{ name: "new.pdf", size: 1 }] } });
    world.find((node) => node.type?.name === "ParsingStep").props.onReview("2");
    world.draw();
  };
  return world;
}

test("someone with no resume is asked for one", async () => {
  const page = await open({ versions: [] });
  assert.match(page.words(), /No resume found on your profile yet\./);
  await page.press("Upload a Resume");
  assert.deepEqual(page.went, ["/signup/student?step=resume"]);
});

test("an uploaded resume can use a template, and a built one is edited", async () => {
  assert.match((await open()).words(), /Use a template/);
  assert.match((await open({ versions: [{ resumeVersionId: "1", current: true, source: "BUILDER" }] })).words(), /Edit resume/);
});

test("a new resume says what it changes on the profile, each job on its own lines", async () => {
  const jobs = RESUME.experience;
  const page = await open({ review: answered({ readable: true, revision: "p1", changes: { experience: { before: [jobs[1]], after: jobs.slice(0, 2) }, notice_period: { before: "", after: "30 days" } } }) });
  assert.doesNotMatch(page.words(), /Changes to your profile/);
  page.upload();
  const text = page.words();
  assert.match(text, /Saving applies these changes\. Missing details and account contacts stay as they are\./);
  assert.match(text, /Jobs and internships/);
  assert.match(text, /Notice period/);
  assert.match(text, /Before · None/);
  assert.match(text, /Your new resume will be used for future applications\. Previously submitted applications will remain unchanged\./);
  const after = page.draw().filter((node) => node.type === "p" && /^After/.test(words(node).trim())).map(words);
  assert.match(after[0], /Sales executive · Reliance Retail[^]*\nStore assistant · Big Bazaar/);
  assert.doesNotMatch(text, /update profile/);
});

test("the comparison says when it is waiting, failed, unreadable or empty", async () => {
  const said = async (review) => { const page = await open({ review }); page.upload(); return page.words(); };
  assert.match(await said(answered()), /Comparing details…/);
  assert.match(await said(answered(undefined, { isError: true })), /Couldn’t compare\. Try again/);
  assert.match(await said(answered({ readable: false, changes: {} })), /We couldn’t read this file\. Saving will only replace your resume\./);
  assert.match(await said(answered({ readable: true, changes: {} })), /No profile changes\./);
});

test("leaving a new resume unsaved asks first", async () => {
  const page = await open({ review: answered({ readable: true, revision: "p1", changes: {} }) });
  assert.equal((page.draw(), page.guard.active), false);
  page.upload();
  assert.equal(page.guard.active, true);
  const ask = () => page.find((node) => node.props.title === "Not on your profile yet").props;
  await page.press("Cancel");
  assert.deepEqual([ask().open, ask().cancelLabel, ask().confirmLabel, ask().description], [true, "Stay", "Leave", 'Your previous resume stays in use until you choose "Save resume".']);
  ask().onClose();
  assert.match(page.words(), /Changes to your profile/);
  await page.press("Use a template");
  assert.deepEqual([page.went, page.to], [[], "/student/profile/resume/edit?from=resume-details"]);
  ask().onConfirm();
  assert.doesNotMatch(page.words(), /Changes to your profile/);
});

test("after saving, only an answer that is still missing is asked for", async () => {
  const review = answered({ readable: true, revision: "p1", changes: {} });
  const field = (key, section) => ({ key, section, label: key, type: "text", required: true, options: [] });
  const save = async (options) => {
    const page = await open({ review, ...options });
    page.upload();
    await page.press("Save resume");
    assert.deepEqual([page.saved, page.toasts], [[{ id: "2", revision: "p1" }], ["Primary resume saved."]]);
    page.draw();
    return page;
  };
  const fields = [field("current_city", "basic"), field("notice_period", "employment")];
  const lacking = await save({ fields, details: { currently_employed: "YES" } });
  assert.match(lacking.words(), /Your new resume is saved\. A few answers about it are still missing\. Add them/);
  assert.equal(lacking.find((node) => node.type === "a" && /Add them/.test(words(node))).props.href, "/student/profile?field=notice_period");
  assert.doesNotMatch((await save({ fields, details: { currently_employed: "YES", notice_period: "30_DAYS" } })).words(), /still missing/);
  assert.doesNotMatch((await open({ fields })).words(), /still missing/, "never before a save");
});

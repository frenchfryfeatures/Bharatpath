// What a person is typing or recording survives a refresh that fails (launch
// test, flag 49, 2026-12-23). The website asks the server again on every return
// to a tab and every reconnect. One dropped connection used to replace the whole
// student portal, a live interview, the job form and the company verification
// form with an error, and the typing went with them.
import fs from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { component, nodes, tick, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const { blocksOnboarding } = component("features/student/onboarding/onboarding-status.ts", {}).exports;
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const GONE = { status: 404, data: { code: "not_found" } };
/** The same lost connection, for an item the page has only just been asked for: `data` is still the last one's. */
const LOST_ANOTHER = { ...LOST };

const answered = (data, error) => ({
  data, currentData: error === LOST_ANOTHER ? undefined : data, error, isError: Boolean(error), isLoading: false, isFetching: false, refetch() {},
});
/** Query hooks answer with what the test gives them, mutations do nothing, and the rest are names. */
const store = (queries) => new Proxy({}, { get(_, key) {
  if (/^use\w*Query$/.test(key)) return () => queries[key] ?? answered(undefined);
  if (/^use\w*Mutation$/.test(key)) return () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }];
  return key;
} });
const router = { useRouter: () => ({ replace() {}, push() {} }), useParams: () => ({ id: "1", sessionId: "1" }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() };

const monogram = { "@/features/student/formatters": { employerMonogram: () => "ST" } };
const dates = { "@/features/student/formatters": { formatDate: String, formatDateTime: String } };

const thread = { id: "1", state: "OPEN", topic: "OTHER", subject: "Plan", messages: [], priority: "NORMAL", history: [], live_integrity_signals: {} };
const field = { code: "city", label: "City", type: "TEXT" };
const session = { state: "IN_PROGRESS", questions_total: 5, questions: [{ index: 0, prompt: "Why this role?", kind: "OPENING" }], answers: [{ question_index: 0, upload_state: "PENDING" }] };

/** The staff course pages: the list, and one course opened from it. */
const courses = (error) => ({
  "@/store/api/admin-api": store({ useGetAdminCoursesQuery: answered([{ code: "c1", title: "Tally basics", modules: [], assessments: [], published: false }], error) }),
  "@/features/admin/shared/layout": { useAdminHeader() {}, useTabParam: () => ["content", () => {}] },
  "@/features/admin/shared/use-staff": { useMayAct: () => true },
});

/** Every page a person types or records on, and the lists a student reads: where it is, what it asks for, how it is drawn, and what must still be there. */
const PAGES = {
  "the whole student portal": {
    file: "features/student/shell/student-onboarding-gate.tsx",
    modules: (error) => ({
      "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { role: "STUDENT", backendRole: "CANDIDATE" }, isResolving: false }) },
      "@/features/student/profile/career-api": store({ useGetCareerProfileQuery: answered({}, error) }),
      "@/features/student/onboarding/onboarding-status": { isStudentOnboardingComplete: () => true, blocksOnboarding },
      "@/store/student": store({ useGetStudentProfileQuery: answered({}, error), useGetResumeVersionsQuery: answered([], error) }),
    }),
    draw: (page) => page.exports.StudentOnboardingGate({ children: "the page they were on" }),
    kept: (tree) => /the page they were on/.test(words(tree)),
  },
  "a live interview": {
    byItem: true,
    file: "app/(portal)/student/interview/[sessionId]/page.tsx",
    modules: (error) => {
      const recording = component("features/student/interview/use-interview-recording.ts", {
        "@/lib/api/error-message": messages,
        "@/store/student/learning.api": store({ useGetInterviewSessionQuery: answered(session, error) }),
        "./use-leave-guard": { useLeaveGuard: () => ({}) },
      });
      return {
        "@/features/student/interview/use-interview-recording": { ...recording.exports, useInterviewRecording: (id) => recording.render(() => recording.exports.useInterviewRecording(id)) },
        "@/features/student/interview/use-photo-server": { usePhotoServer: () => ({}) },
      };
    },
    draw: (page) => page.inside("InterviewSession")({ id: "1" }),
    kept: (tree) => /Question 1\s+of 5/.test(words(tree).replace(/\s+/g, " ")),
  },
  "a video interview being set up": {
    file: "features/student/interview/video-setup.tsx",
    globals: { setTimeout: (run) => run(), clearTimeout() {} },
    modules: (error) => ({
      "@/store/student": store({ useGetInterviewOfferQuery: answered({ currency: "INR", video: { priceMinor: 49900 }, agreements: {}, videoSessionsAvailable: 0 }, error) }),
      "@/store/student/learning.api": store({}),
      "@/features/student/addons/interview-device-probes": { interviewDeviceScope: () => "this browser" },
      "./use-agreements": { useAgree: () => [async () => {}, false] },
      "@/lib/format/money": component("lib/format/money.ts", {}).exports,
    }),
    draw: (page) => { page.render(() => page.exports.VideoSetup({})); return page.exports.VideoSetup({}); },
    kept: (tree) => /Get your room ready/.test(words(tree)) && !nodes(tree).some((node) => node.type === "StudentErrorState"),
    gone: "StudentErrorState",
  },
  "a student's interview with an employer": {
    byItem: true,
    file: "features/student/ai-interviews/interview-page.tsx",
    modules: (error) => ({
      "@/store/student/ai-interviews.api": store({ useGetMyAiInterviewQuery: answered({ id: "1", kind: "AUDIO", offered_kind: "AUDIO", consents: [], instructions: [], questions: [], job_title: "Accounts executive" }, error) }),
      ...monogram, "./interview-words": { company: () => "Sharma Traders", standing: () => ({ next: "answer", title: "", body: "" }), facts: () => [] },
    }),
    draw: (page) => page.exports.AiInterviewPage({ id: "1" }),
    kept: (tree) => /Sharma Traders invites you/.test(words(tree)),
    gone: "StudentErrorState",
  },
  "a student's invitations from employers": {
    file: "features/student/ai-interviews/my-interviews.tsx",
    modules: (error) => ({
      "@/store/student/ai-interviews.api": store({ useGetMyAiInterviewsQuery: answered([{ id: "1", job_title: "Accounts executive" }], error) }),
      ...monogram, "./interview-words": { company: () => "Sharma Traders", standing: () => ({ next: null, title: "", body: "" }) },
    }),
    draw: (page) => page.exports.MyAiInterviews(),
    kept: (tree) => /Accounts executive/.test(words(tree)),
    gone: "StudentErrorState",
  },
  "a job being edited": {
    byItem: true,
    file: "features/employer/jobs/edit/components/job-edit-page.tsx",
    modules: (error) => ({
      "@/store/employer/jobs": store({ useGetEmployerJobQuery: answered({ status: "DRAFT" }, error) }),
      "@/features/employer/jobs/create/job-form-values": { mapApiJobToFormValues: () => ({}) },
    }),
    draw: (page) => page.exports.JobEditPage({ jobId: "1" }),
    kept: (tree) => nodes(tree).some((node) => node.type === "JobCreatePage"),
    gone: "EmployerErrorState",
  },
  "a job being copied": {
    byItem: true,
    file: "features/employer/jobs/create/components/job-duplicate-page.tsx",
    modules: (error) => ({
      "@/store/employer/jobs": store({ useGetEmployerJobQuery: answered({ status: "DRAFT" }, error) }),
      "../job-form-values": { mapApiJobToFormValues: () => ({}) },
    }),
    draw: (page) => page.exports.JobDuplicatePage({ sourceJobId: "1" }),
    kept: (tree) => nodes(tree).some((node) => node.type === "JobCreatePage"),
  },
  "an employer's verification form": {
    file: "features/employer/onboarding/components/kyb-wizard.tsx",
    modules: (error) => ({
      "@/store/employer/kyb": store({ useGetEmployerKybFormQuery: answered({ sections: [] }, error), useGetEmployerKybQuery: answered({ state: "DRAFT" }, error) }),
      "@/store/employer/settings": store({ useGetEmployerOrganisationQuery: answered({}, error) }),
    }),
    draw: (page) => page.exports.KybWizard({ leadingSteps: [], email: null, onSignOut() {} }),
    kept: (tree, page) => nodes(tree).some((node) => node.type === page.inside("KybFlow")),
  },
  "a college's sign-up form": {
    file: "features/college/onboarding/components/details-wizard.tsx",
    modules: (error) => ({
      "@/store/college/settings/settings.api": store({ useGetCollegeOnboardingQuery: answered({ form: { code: "c", version: "1", sections: [{ code: "s", title: "About", fields: [field] }] }, answers: {}, options: {}, submittedAt: null }, error) }),
    }),
    draw: (page) => page.exports.CollegeDetailsWizard({ leadingSteps: [], email: null, onSignOut() {} }),
    kept: (tree) => nodes(tree).some((node) => node.type === "KybSectionFields"),
  },
  "job preferences": {
    file: "features/student/profile/job-preferences.tsx",
    modules: (error) => ({
      "./career-api": store({ useGetJobPreferencesQuery: answered({ profile_completed: true, updated_at: "1" }, error), useGetJobPreferenceOptionsQuery: answered({}, error) }),
    }),
    draw: (page) => page.exports.JobPreferencesForm({}),
    kept: (tree, page) => nodes(tree).some((node) => node.type === page.inside("PreferencesEditor")),
  },
  "a resume being reviewed": {
    byItem: true,
    file: "features/student/onboarding/components/review-step.tsx",
    modules: (error) => ({
      "@/store/student": store({ useGetResumeVersionQuery: answered({ resumeVersionId: "1", source: "UPLOAD", structuredStatus: "READY", structuredResume: {}, parsed: {} }, error), useGetResumeScoringWindowQuery: answered({}) }),
    }),
    draw: (page) => page.exports.ReviewStep({ resumeVersionId: "1", onConfirmed() {}, onReplaced() {} }),
    kept: (tree) => nodes(tree).some((node) => node.type === "StructuredResumeReview"),
    gone: "ErrorNote",
  },
  "a message to support": {
    byItem: true,
    file: "features/student/support/support-page.tsx",
    modules: (error) => ({ "@/store/student/support.api": store({ useGetSupportThreadQuery: answered(thread, error) }) }),
    draw: (page) => page.inside("Conversation")({ id: "1", onBack() {} }),
    kept: (tree) => nodes(tree).some((node) => node.type === "textarea"),
    gone: "StudentErrorState",
  },
  "a reply from staff": {
    byItem: true,
    file: "features/admin/support/admin-support-page.tsx",
    modules: (error) => ({
      "@/store/api/admin-support-api": store({ useGetStaffSupportThreadQuery: answered(thread, error), useGetSupportAgentsQuery: answered([]) }),
      "@/features/admin/shared/use-staff": { useMayAct: () => true },
      "@/lib/auth/staff-access": { canSeeQueueTab: () => true },
      "@/store/hooks": { useAppSelector: () => undefined },
    }),
    draw: (page) => page.inside("ThreadPanel")({ id: "1", onClose() {} }),
    kept: (tree) => nodes(tree).some((node) => node.type === "textarea"),
    gone: "ErrorState",
  },
  "a listing staff are editing": {
    byItem: true,
    file: "features/admin/external-jobs/listing-form.tsx",
    modules: (error) => ({ "./listings-api": { listingsApi: store({ useSourceListingQuery: answered({ id: "1" }, error) }) } }),
    draw: (page) => page.exports.ListingForm({ sourceId: "1", listingId: "1", onClose() {}, onSaved() {} }),
    kept: (tree, page) => nodes(tree).some((node) => node.type === page.inside("ListingFormBody")),
    gone: "ErrorState",
  },
  "an application being written": {
    byItem: true,
    file: "features/student/jobs/job-detail.tsx",
    modules: (error) => ({
      "@/store/student": store({
        useGetStudentJobQuery: answered({ id: "1", title: "Billing Executive", eligibility: "ELIGIBLE", details: { application: {} } }, error),
        useGetStudentScoreQuery: answered({ status: "READY" }),
        useGetStudentApplicationsQuery: answered({ items: [] }),
        useGetResumeVersionsQuery: answered([]),
      }),
      "@/features/student/score/missing-score": { scoreForJob: () => ({}) },
      "@/features/student/formatters": { formatSalary: () => "" },
    }),
    draw: (page) => page.exports.JobDetail(),
    kept: (tree) => nodes(tree).some((node) => node.type === "Modal"),
    gone: "StudentErrorState",
  },
  "a new course being named": {
    file: "features/admin/courses/courses-page.tsx",
    modules: courses,
    draw: (page) => page.exports.CoursesPage(),
    kept: (tree, page) => nodes(tree).some((node) => node.type === page.inside("CourseCard")),
    gone: "ErrorState",
  },
  "a course being built": {
    file: "features/admin/courses/course-workspace.tsx",
    modules: (error) => ({
      ...courses(error),
      "next/navigation": { ...router, useParams: () => ({ code: "c1" }) },
      "./course-card": component("features/admin/courses/course-card.ts", {}).exports,
    }),
    draw: (page) => page.exports.CourseWorkspace(),
    kept: (tree) => nodes(tree).some((node) => node.type === "CourseContent"),
    gone: "ErrorState",
  },
  "how a course's learners are doing": {
    byItem: true,
    file: "features/admin/courses/course-analytics.tsx",
    modules: (error) => ({
      "@/store/api/admin-api": store({ useGetAdminCourseAnalyticsQuery: answered({ learners: { enrolled: 3 } }, error) }),
    }),
    draw: (page) => page.exports.CourseAnalyticsTab({ course: { code: "c1" } }),
    kept: (tree, page) => nodes(tree).some((node) => node.type === page.inside("Learners")),
    gone: "ErrorState",
  },
  "an account staff are filling in": {
    file: "features/admin/users/components/create-user-drawer.tsx",
    modules: (error) => ({
      "@/store/api/admin-api": store({ useGetAdminAccountFormsQuery: answered({ employer: { sections: [{ code: "s", title: "Company", fields: [field] }], options: {} } }, error) }),
      "@/store/employer/settings/settings.api": store({}),
      "@/features/employer/onboarding/kyb-form": { validateField: () => undefined },
      "../../shared/form": { validateEmail: () => undefined, validateName: () => undefined, validateOptionalText: () => undefined, hasErrors: () => false, inputClass: () => "", a11y: () => ({}), FormField: "FormField" },
      "@/lib/https-link": { holdsAnAddress: () => false },
      "@/hooks/use-scroll-lock": { useScrollLock() {} },
      "@/store/hooks": { useAppDispatch: () => () => {} },
      "@/features/student/onboarding/constants": { INDIAN_STATES: [] },
      "@/features/college/onboarding/institution-types": { INSTITUTION_TYPES: [] },
    }),
    draw: (page) => page.exports.CreateUserDrawer({ segment: "employers", mode: "create", onClose() {} }),
    kept: (tree, page) => {
      const fields = nodes(tree).find((node) => node.type === page.inside("AdminPrefillFields"));
      return nodes(fields.type(fields.props)).some((node) => node.type === "KybFieldInput");
    },
  },
  "a college's onboarding answers": {
    file: "features/college/settings/components/college-onboarding.tsx",
    modules: (error) => ({
      "../hooks/use-onboarding": component("features/college/settings/hooks/use-onboarding.ts", {
        "@/lib/api/error-message": messages,
        "@/store/college/settings/settings.api": store({
          useGetCollegeOnboardingQuery: answered({ form: { sections: [{ code: "s", title: "About the college", fields: [] }] }, answers: {}, options: {}, submittedAt: null }, error),
        }),
      }).exports,
    }),
    draw: (page) => page.exports.CollegeOnboarding(),
    kept: (tree) => /About the college/.test(words(tree)),
  },
  "the long profile form": {
    file: "features/student/profile/career-form.tsx",
    modules: (error) => ({
      "@/store/student": store({ useGetStudentProfileQuery: answered({ fullName: "Kavya Nair" }), useUpdateStudentNameMutation: undefined }),
      "@/store/hooks": { useAppSelector: () => undefined },
      "./career-api": store({ useGetCareerFieldsQuery: answered([], error), useGetCareerProfileQuery: answered({ details: {} }, error), useGetCareerIdentityQuery: answered({}) }),
      "./education-field": { useEducationAutoNA: () => false }, "./education-state": { isEducationKey: () => false }, "./taxonomy-state": { isTaxonomyKey: () => false },
      "@/features/student/onboarding/components/ui": { fieldBorder: () => "", fieldClass: "" },
    }),
    draw: (page) => page.exports.CareerForm({ onDone() {}, onBack() {} }),
    kept: (tree) => nodes(tree).some((node) => node.type === "form"),
  },
  "languages and leadership": {
    file: "features/student/profile/work-details.tsx",
    modules: (error) => ({ "./career-api": store({ useGetWorkProfileQuery: answered({ languages_spoken: ["Hindi"] }, error) }), "./profile-display": { profileValueText: String } }),
    draw: (page) => page.exports.WorkDetails(),
    kept: (tree) => /Hindi/.test(words(tree)),
  },
  "the page around the resume builder": {
    file: "features/student/profile/resume-builder-editor.tsx",
    modules: (error) => ({
      "@/store/student": store({ useGetBuilderDraftQuery: answered({ template_key: "classic" }, error), useGetResumeVersionsQuery: answered([]) }),
      "@/features/student/onboarding/components/resume-draft-changes": { useComparedResume: () => ({}) },
      "@/lib/feedback/success-feedback": { showErrorFeedback() {} },
    }),
    draw: (page) => page.exports.ResumeBuilderEditor({}),
    kept: (tree) => nodes(tree).some((node) => node.type === "ResumeBuilderStep"),
  },
  "a saved version": {
    byItem: true,
    file: "features/student/profile/resume-history.tsx",
    modules: (error) => ({ "./resume-history-api": store({ useSavedPreviewQuery: answered({ sections: [] }, error) }) }),
    draw: (page) => page.inside("Document")({ item: { id: "1" } }),
    kept: (tree) => !nodes(tree).some((node) => node.type === "button"),
  },
  "a student's messages to support": {
    file: "features/student/support/support-page.tsx",
    modules: (error) => ({ "@/store/student/support.api": store({ useGetSupportThreadsQuery: answered({ items: [thread] }, error) }), ...dates }),
    draw: (page) => page.exports.StudentSupportPage(),
    kept: (tree) => /Plan/.test(words(tree)),
    gone: "StudentErrorState",
  },
  "a student's streak and its points": {
    file: "features/student/streak/student-streak-page.tsx",
    modules: (error) => ({
      "@/store/student": store({ useGetStudentStreakSessionQuery: answered({ currentStreak: 4 }, error), useGetStudentStreakPointsQuery: answered([{ kind: "MILESTONE_AWARD" }], error) }),
    }),
    draw: (page) => page.exports.StudentStreakPage(),
    kept: (tree, page) => {
      const points = nodes(tree).find((node) => node.type === page.inside("PointsActivity"));
      return Boolean(points) && nodes(points.type(points.props)).some((node) => node.type === page.inside("PointActivityRow"));
    },
    gone: "StudentErrorState",
  },
  "a student's colleges and invitations": {
    file: "features/student/college/college-page.tsx",
    modules: (error) => ({
      "@/store/student": store({
        useGetStudentCollegeLinksQuery: answered([{ collegeId: "1", collegeName: "Asha College", scope: "ROSTER", grantedAt: "2026-12-12" }], error),
        useGetCollegeInvitationsQuery: answered([{ id: "1", collegeName: "Nila College", sentAt: "2026-12-12", expiresAt: "2026-12-26" }], error),
      }),
    }),
    draw: (page) => page.exports.CollegePage(),
    kept: (tree) => /Asha College/.test(words(tree)) && /Nila College/.test(words(tree)),
    gone: "StudentErrorState",
  },
  "a student's data requests": {
    file: "features/student/privacy/data-rights.tsx",
    modules: (error) => ({
      "@/store/api/privacy-api": store({ useGetPrivacyRequestsQuery: answered({ items: [{ id: "1", type: "EXPORT", state: "RECEIVED" }] }, error) }),
      "@/lib/hooks/use-scroll-to-hash": { useScrollToHash() {} }, ...dates,
    }),
    draw: (page) => page.exports.DataRights(),
    kept: (tree) => /Data export/.test(words(tree)),
    gone: "StudentErrorState",
  },
  "who viewed a student's profile": {
    file: "features/student/privacy/who-saw-me.tsx",
    modules: (error) => ({ "@/store/student": store({ useGetStudentProfileViewsQuery: answered({ items: [{ employerName: "Asha Textiles" }] }, error) }), ...dates }),
    draw: (page) => page.exports.WhoSawMe(),
    kept: (tree) => /Asha Textiles/.test(words(tree)),
    gone: "StudentErrorState",
  },
};

function drawn({ file, modules, draw, globals }, error) {
  const page = component(file, { "next/navigation": router, "@/lib/api/error-message": messages, ...modules(error) }, globals);
  return [page.render(() => draw(page, error)), page];
}

for (const [what, page] of Object.entries(PAGES)) {
  test(`${what} stays when a refresh cannot reach the server`, () => {
    assert.ok(page.kept(...drawn(page)), "drawn at all");
    assert.ok(page.kept(...drawn(page, LOST)), "replaced by an error");
  });
}

for (const [what, page] of Object.entries(PAGES).filter(([, { byItem }]) => byItem)) {
  test(`${what} is never the last one's under a new one's name`, () => {
    assert.equal(page.kept(...drawn(page, LOST_ANOTHER)), false);
  });
}

for (const [what, page] of Object.entries(PAGES).filter(([, { gone }]) => gone)) {
  test(`${what} still gives way when the server says it is gone`, () => {
    const [tree, inside] = drawn(page, GONE);
    assert.equal(page.kept(tree, inside), false);
    assert.ok(nodes(tree).some((node) => node.type === page.gone));
  });
}

test("a resume being built stays when a refresh cannot reach the server, and says why when it never came", async () => {
  let answer;
  const built = { contacts: { phone: "" }, experience: [], education: [], projects: [], certifications: [], languages: [], skills: [], other_sections: [], achievements: [], interests: [] };
  const builder = () => {
    const page = component("features/student/onboarding/components/resume-builder-step.tsx", {
      "@/lib/api/error-message": messages,
      "@/store/student": {
        useGetBuilderDraftQuery: () => answer, useGetBuilderTemplatesQuery: () => answered({ templates: [] }), useGetBuilderSkillsQuery: () => answered([]), DEFAULT_BUILDER_STYLE: {},
        ...Object.fromEntries(["useDownloadBuilderMutation", "useKeepBuilderDraftMutation", "usePreviewBuilderMutation", "usePushBuilderMutation", "useResetBuilderDraftMutation", "useSaveBuilderDraftMutation"]
          .map((name) => [name, () => [() => ({ unwrap: async () => ({ pages: [] }) }), { isLoading: false }]])) },
      "@/lib/hooks/use-debounced-value": { useDebouncedValue: (value) => value },
      "@/lib/phone/indian-mobile": { hasPhoneMask: () => false, indianMobileError: () => "" },
      "./resume-review-validation": { validateReviewedResume: () => [] },
      "@/lib/feedback/success-feedback": { showErrorFeedback() {}, showSuccessFeedback() {} },
      "@/lib/resume/editor-contract.json": { default: {} },
    }, { queueMicrotask });
    return async () => {
      const draw = () => page.render(() => page.exports.ResumeBuilderStep({ onBack() {}, onSubmitted() {} }));
      draw(); await tick();
      return words(draw());
    };
  };
  const draft = { content: built, template_key: "classic", saved: true, style: {}, updated_at: "1" };
  answer = answered(draft);
  const open = builder();
  assert.match(await open(), /Save draft/);
  answer = answered(draft, LOST);
  assert.match(await open(), /Save draft/);
  answer = answered(undefined, LOST);
  assert.match(await builder()(), /could not be loaded/i);
});

/** Parts that may give way to an error, and why nothing is lost with them. */
const MAY_GIVE_WAY = {
  "features/student/jobs/job-filters-drawer.tsx skillOptions.isError": "skills to pick from, which can still be typed",
  "features/student/onboarding/components/resume-builder-step.tsx previewState.isError": "a line under the preview, which stays",
  "features/student/board/application-board.tsx isError": "a line under the list, which stays",
  "features/student/profile/resume-details.tsx review.isError": "only 'Comparing details' is behind it",
  "features/employer/jobs/create/components/job-create-page.tsx reachError": "an estimate beside one field",
  "features/admin/courses/assessment-editor.tsx error": "only the loading picture is behind it",
  "features/admin/external-jobs/external-jobs-page.tsx run.error": "a finished run's own result, not a failed read",
  "features/admin/courses/course-analytics.tsx error": "figures only staff read",
  "features/admin/courses/course-funnel.tsx error": "figures only staff read",
  "features/admin/insights/page.tsx volumes.isError": "figures only staff read",
};

/** Every `condition ? <...> : ...` a page draws, with the conditions before it in the same choice, and every `!error && <...>`. */
function choices(file, source) {
  const found = [];
  const plain = (node) => ts.isParenthesizedExpression(node) ? plain(node.expression) : node;
  const markup = (node) => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);
  const text = (node) => node.getText().replace(/\s+/g, " ");
  const visit = (outer, before = []) => {
    const node = plain(outer);
    if (ts.isBinaryExpression(node) && markup(plain(node.right)) && /![\w?.]*[eE]rror\b/.test(text(node.left))) found.push({ index: node.getStart(), condition: text(node.left), before });
    if (!ts.isConditionalExpression(node)) return ts.forEachChild(node, (child) => visit(child));
    const [first, second] = [plain(node.whenTrue), plain(node.whenFalse)];
    const condition = text(node.condition);
    if ([first, second].some(markup) && !/^(?:null|undefined|false)$/.test(text(second))) found.push({ index: node.getStart(), condition, before });
    visit(first);
    visit(second, [...before, condition]);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return found;
}

// The rule for every other page, read off the code: one that already has its
// data does not give way to an error unless it asked what the error was.
// Staff figures are read, never typed on, so they are left out.
test("no page is swapped for an error without asking whether the server said no", () => {
  const files = ["app", "components", "features"].flatMap((folder) =>
    fs.readdirSync(new URL(`../${folder}`, import.meta.url), { recursive: true }).map((name) => `${folder}/${name.replaceAll("\\", "/")}`),
  ).filter((name) => name.endsWith(".tsx") && !name.startsWith("features/admin/analytics/"));
  assert.ok(files.length > 300, "found the pages");
  const asksWhy = (asked) => /givesWay|isSubscriptionRequired|getApiErrorStatus|getApiErrorCode|status === 404/.test(asked);
  const swapped = [];
  for (const file of files) {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    // A page may name the answer first: `const loadFailed = draft.isError`, `const gone = givesWay(draft)`, `const { isError: failed } = useDraft()`.
    const named = new Map(Array.from(source.matchAll(/const (\w+) =((?:(?!=>)[^;])*?[^!\w]\w+\.(?:isError|error)\b[^;]*| givesWay\([^;]*);/g), ([, name, how]) => [name, how]));
    for (const [, parts, hook] of source.matchAll(/const \{([^}]*)\}\s*=\s*(use\w+)\(/g))
      for (const [, how, name = how] of parts.matchAll(/\b(isError|error)\b(?::\s*(\w+))?/g)) named.set(name, `${hook}.${how}`);
    const spelledOut = (condition) => condition.replace(/(?<![.\w])\w+\b/g, (name) => named.get(name) ?? name);
    const found = (index, asked) => swapped.push(`${file}:${source.slice(0, index).split("\n").length}  ${asked.replace(/\s+/g, " ").trim()}`);
    for (const { index, 1: condition } of source.matchAll(/if \(([^{;]{0,400}?)\)\s*(?:\{\s*)?return\s*\(?\s*</g)) {
      const asked = spelledOut(condition);
      if (/\b(?:isError|\w*[eE]rror)\b/.test(asked) && !asksWhy(asked)) found(index, asked);
    }
    // Inside the page it may also ask whether there is anything to keep: `x.error && !x.data ? ...`, `x.data ? ... : x.error ? ...`.
    for (const { index, condition, before } of choices(file, source)) {
      const asked = spelledOut(condition);
      const lost = asked.split("||").some((part) => /\.(?:isError|error)\b/.test(part) && !asksWhy(part) && !/!(?:[\w?.]+\.)?(?:data|length)\b|\.length === 0/.test(part));
      const shownFirst = before.some((earlier) => /^[\w?.]*\b(?:data|length)$/.test(earlier));
      if (lost && !shownFirst && !(`${file} ${condition}` in MAY_GIVE_WAY)) found(index, asked);
    }
  }
  assert.deepEqual(swapped, []);
});

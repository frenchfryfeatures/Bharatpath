// Small things a first visitor or a new member of staff would notice (launch
// test, 2026-12-22). Each was seen on screen before it was fixed.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { component, nodes, tick, words } from "./support/component.mjs";

test("each heading in the staff menu appears once", () => {
  const { adminNavigation } = component("config/navigation.ts", {}).exports;
  const headings = Array.from(adminNavigation, (item) => item.group).filter((group, i, all) => group !== all[i - 1]);
  assert.deepEqual(headings, [...new Set(headings)]);
});

test("no page says BharatPath twice in its title", () => {
  // app/layout.tsx adds " · BharatPath" to every title.
  for (const who of ["student", "employer", "college"]) {
    const { metadata } = component(`app/(portal)/signup/${who}/page.tsx`, {}).exports;
    assert.doesNotMatch(metadata.title, /BharatPath/, who);
  }
});

test("a college is not told to wait for a review it never gets", () => {
  // Only an employer's details are reviewed (kyb.require_approval).
  const wizard = fs.readFileSync(new URL("../features/college/onboarding/components/details-wizard.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(wizard, /will review your details|being reviewed|under review/i);
});

function people({ section, tab = "", rows = [], error }) {
  const list = { segment: section === "organisations" ? "employers" : "candidates", filteredUsers: rows, isLoading: false, error, renderFilterControls: () => null };
  const page = component("features/admin/users/components/users-page.tsx", {
    "next/navigation": { useRouter: () => ({ replace() {} }), useSearchParams: () => new URLSearchParams(tab) },
    "@/store/hooks": { useAppDispatch: () => () => {} },
    "@/store/admin/users/slice": { setUserSegment: () => ({}) },
    "@/features/admin/shared/use-staff": { useStaff: () => ({}), useMayAct: () => false },
    "@/features/admin/shared/layout": { AdminTabs: "AdminTabs", useAdminHeader() {} },
    "@/lib/auth/staff-access": { canSeeLeads: () => true, holds: () => true },
    "../hooks/use-users": { useUsers: () => list },
    "../hooks/use-leads": { useLeads: () => ({ rows, isLoading: false, error, pagination: {}, renderFilterControls: () => null }) },
    "./leads-tab": { LeadsTab: "LeadsTab", LEAD_TABS: [] },
  });
  return nodes(page.render(() => page.exports.UsersPage({ section }))).map((node) => node.type);
}

test("a list staff may not open says so, and never that it is empty", () => {
  const lists = ["LeadsTab", "CandidatesTab", "EmployersTab", "InstitutionsTab"];
  const refused = { status: 403 };
  for (const where of [{ section: "candidates", tab: "tab=paid" }, { section: "candidates" }, { section: "organisations" }]) {
    const shown = people({ ...where, error: refused });
    assert.ok(shown.includes("ErrorState"), JSON.stringify(where));
    assert.ok(!shown.some((type) => lists.includes(type)), `${JSON.stringify(where)} also drew an empty list`);
    assert.ok(people(where).some((type) => lists.includes(type)), "an empty list that loaded is still drawn");
    assert.ok(people({ ...where, rows: [{}], error: refused }).some((type) => lists.includes(type)), "rows already loaded stay on screen");
  }
});

test("a count of students cannot be negative", () => {
  const form = component("features/employer/onboarding/kyb-form.ts", {}).exports;
  const field = { code: "students_per_year", type: "NUMBER", label: "Students", required: true, max_length: null };
  assert.equal(form.validateField(field, "-5"), "Enter 0 or more.");
  assert.equal(form.validateField(field, "120"), undefined);
});

test("a question carries no note to ourselves", () => {
  const { conversationQuestion } = component("features/student/profile/conversation-questions.ts", {}).exports;
  for (const key of ["starting_year", "employment_start"]) {
    assert.doesNotMatch(conversationQuestion({ key, label: key }), /till current/, key);
  }
});

test("nobody is offered a made-up CV as their own", () => {
  // One click put an invented person's work history into a real, scored profile.
  const page = component("features/student/onboarding/components/intake-steps.tsx", {
    "./ui": new Proxy({}, { get: (_, key) => (key === "fieldBorder" ? () => "" : String(key)) }),
    "@/store/student": { useSubmitResumeTextMutation: () => [async () => ({}), { isLoading: false }] },
    "@/components/assistant/pinned-bar": { usePinnedBar: () => ({ current: null }) },
  });
  const shown = JSON.stringify(page.render(() => page.exports.PasteStep({ onBack() {}, onCreated() {} })));
  assert.match(shown, /Paste your CV/);
  assert.doesNotMatch(shown, /sample/i);
});

test("payments that are off are said in plain words", () => {
  const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } });
  const said = messages.exports.getApiErrorMessage({ status: 503, data: { code: "payments_unavailable" } });
  assert.match(said, /payments are unavailable right now.*nothing was charged/i);
});

test("an employer over the profile limit is told when to come back", () => {
  // It said "wait a moment" for a limit that lasts up to an hour, or a day.
  const { getApiErrorMessage } = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
  const said = (window) => getApiErrorMessage({ status: 429, data: { code: "view_cap_reached", params: { window } } });
  assert.match(said("HOURLY"), /profiles.*hour/i);
  assert.match(said("DAILY"), /profiles.*tomorrow/i);
  for (const window of ["HOURLY", "DAILY"]) assert.doesNotMatch(said(window), /a moment/i);
});

test("the logo can be seen on the dark side of the sign-in page", () => {
  // The mark is navy, and so is the panel.
  const page = component("components/auth/auth-page-shell.tsx", {});
  const tree = page.render(() => page.exports.AuthPageShell({ title: "Sign in" }));
  const panel = nodes(tree).find((node) => node.type === "section" && /bg-\[#101a2c\]/.test(node.props.className));
  const behind = nodes(panel).filter((node) => nodes(node).some((inner) => inner.type === "BrandIcon"));
  assert.ok(behind.some((node) => /\bbg-white\b/.test(node.props.className ?? "")), "nothing light behind it");
});

test("one of a thing is not written as several", () => {
  const { countOf } = component("lib/format/labels.ts", {}).exports;
  assert.equal(countOf(1, "lesson"), "1 lesson");
  assert.equal(countOf(2, "lesson"), "2 lessons");
  assert.equal(countOf(0, "session"), "0 sessions");
  assert.equal(countOf(1200, "application"), "1,200 applications");
  const fixed = /\{[^{}]*\}\s+(lessons|sessions|applications|candidates)\b/i;
  for (const file of ["app/(portal)/student/courses/[courseId]/page.tsx", "features/student/home/student-home.tsx", "features/student/addons/interview-intro.tsx",
    "features/college/analytics/components/analytics-dashboard.tsx", "features/employer/candidates/candidates-page.tsx"]) {
    assert.doesNotMatch(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), fixed, file);
  }
});

test("the band on the home card is never broken across two lines", () => {
  const home = fs.readFileSync(new URL("../features/student/home/student-home.tsx", import.meta.url), "utf8");
  const [, label] = home.match(/<span className="([^"]*)">\s*\{bandLabel\(score\.data\.band\)\}/);
  assert.match(label, /whitespace-nowrap/);
});

test("the builder's hints use the right article", () => {
  const { withArticle } = component("lib/format/labels.ts", {}).exports;
  assert.equal(withArticle("achievement"), "an achievement");
  assert.equal(withArticle("interest"), "an interest");
  assert.equal(withArticle("skill"), "a skill");
  const builder = fs.readFileSync(new URL("../features/student/onboarding/components/resume-builder-step.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(builder, /\ba \$\{singular\}/);
});

test("a wide staff table scrolls inside its own box on a phone", () => {
  // A hidden "Actions" label sat outside the box and stretched the whole page.
  const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  assert.match(read("components/ui/table.tsx"), /className="relative overflow-x-auto bp-scrollbar"/);
  for (const list of ["job-taxonomy", "education-taxonomy"]) {
    // Names were squeezed to three letters a line.
    assert.match(read(`features/admin/${list}/page.tsx`), /id: "name", header: "Name", cellClassName: "min-w-48"/, list);
  }
});

test("the authenticator setting never shows Amazon's own wording", async () => {
  // Seen on screen: "User needs to be authenticated to call this API."
  const show = async (failure) => {
    const page = component("components/auth/mfa-settings-control.tsx", {
      "aws-amplify/auth": { fetchMFAPreference: () => Promise.reject(Object.assign(new Error(failure.message), failure)) },
      "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: null }) },
      "@/lib/auth/cognito": { configureAmplify() {} },
    });
    const draw = () => page.render(() => page.exports.MfaSettingsControl());
    draw(); await tick();
    return words(draw());
  };
  assert.match(await show({ name: "UserUnAuthenticatedException", message: "User needs to be authenticated to call this API." }), /sign in again/i);
  assert.match(await show({ name: "TooManyRequestsException", message: "Rate exceeded" }), /too many attempts/i);
  for (const failure of [{ name: "UserUnAuthenticatedException", message: "User needs to be authenticated to call this API." }, { name: "Unknown", message: "An unknown error has occurred." }]) {
    assert.doesNotMatch(await show(failure), /this API|unknown error/i);
  }
  assert.doesNotMatch(fs.readFileSync(new URL("../components/auth/mfa-settings-control.tsx", import.meta.url), "utf8"), /"[^"]*Cognito (still|did)[^"]*"/);
});

test("an employer's review step reads properly", () => {
  // It said "Pune · null openings", "1 openings" and "Closes 2026-12-31".
  const posting = component("features/jobs/posting.ts", {}).exports;
  const jobDetails = component("features/jobs/job-details.ts", { "./posting": posting }).exports;
  const tools = component("features/employer/jobs/create/components/composer-tools.tsx", {
    "@/lib/format/labels": component("lib/format/labels.ts", {}).exports,
    "@/features/jobs/job-details": jobDetails,
    "../../job-view-data": { jobViewFromForm: () => ({}) },
  }).exports;
  const review = (openings, deadline) => {
    const details = jobDetails.emptyJobDetails();
    details.basics.openings = openings;
    details.application.deadline = deadline;
    return words(tools.Review({ values: { title: "Data Analyst", location: "Pune", skills: ["SQL"], details }, employer: "Deccan", go() {} }));
  };
  assert.match(review(1, "2026-12-31"), /Pune · 1 opening\b(?!s)/);
  assert.match(review(4, null), /Pune · 4 openings/);
  assert.match(review(1, "2026-12-31"), /Closes 31 Dec 2026/);
  assert.doesNotMatch(review(null, null), /null/);
});

function careerForm(props = {}, saved = {}) {
  const query = (more) => () => ({ isLoading: false, isError: false, refetch() {}, ...more });
  const mutation = () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }];
  const never = () => false;
  const page = component("features/student/profile/career-form.tsx", {
    "@/store/student": { useGetStudentProfileQuery: query({ data: { fullName: "" } }), useUpdateStudentNameMutation: mutation },
    "@/store/hooks": { useAppSelector: () => undefined },
    "@/lib/api/error-message": component("lib/api/error-message.ts", { "./errors": { ApiError: Error } }).exports,
    "./career-api": { useGetCareerFieldsQuery: query({ data: [] }), useGetCareerIdentityQuery: query({}), useGetCareerProfileQuery: query({ data: { details: {} }, ...saved }),
      usePrefillCareerProfileMutation: mutation, useSaveCareerProfileMutation: mutation, usePreviewSignupResumeMutation: mutation, useIntakeCareerResumeMutation: mutation },
    "./education-field": { useEducationAutoNA: never }, "./education-state": { isEducationKey: never }, "./taxonomy-state": { isTaxonomyKey: never },
    "@/features/student/onboarding/components/ui": { fieldBorder: () => "", fieldClass: "" },
  });
  return JSON.stringify(page.render(() => page.exports.CareerForm({ onDone() {}, onBack() {}, ...props })));
}

test("a student with no resume is not told we read one", () => {
  assert.doesNotMatch(careerForm(), /read from your resume/i);
  assert.match(careerForm({ resumeVersionId: "version" }), /filled what we could read from your resume/i);
  assert.match(careerForm({}, { data: { details: {}, resume_version_id: "version" } }), /filled what we could read from your resume/i);
});

test("a profile that will not load says so in plain words", () => {
  const shown = careerForm({}, { data: undefined, isError: true, error: { status: 500 } });
  assert.match(shown, /could not be loaded/);
  assert.doesNotMatch(shown, /backend/i);
});

test("a student who still needs a CV comes back to that step, not to step 1", async () => {
  const opens = async (completed) => {
    const query = (value) => () => [() => ({ unwrap: async () => value })];
    const nothing = () => [() => ({ unwrap: async () => ({}) }), {}];
    const career = { completed, details: {}, resume_version_id: null };
    const page = component("features/student/onboarding/components/student-signup.tsx", {
      "@/lib/auth/referral": { captureInvite() {} },
      "next/navigation": { useRouter: () => ({ replace() {}, push() {} }) },
      "@/config/portal": { PORTAL_TYPES: {} },
      "@/features/auth/services/auth.service": { authService: { me: async () => ({ backendRole: "CANDIDATE", user: {} }) } },
      "@/store/common/slices/auth.slice": { setUser() {} }, "@/store/common/slices/tenant.slice": { setTenant() {} },
      "@/store/hooks": { useAppDispatch: () => () => {} },
      "@/store/student": { studentApi: { endpoints: { getStudentProfile: { useLazyQuery: query({ fullName: "Kavya Nair" }) }, updateStudentName: { useMutation: nothing } } },
        useLazyGetResumeVersionsQuery: query([]), useCompleteResumeUploadMutation: nothing, useLinkStudentCollegeByReferralMutation: nothing },
      "./account-draft": { readAccountDraft: () => ({}) }, "../use-student-access": { useStudentHasAccess: () => ({ hasAccess: false }) },
      "@/features/student/profile/career-api": { useGetCareerProfileQuery: () => ({}), useLazyGetCareerProfileQuery: query(career), useSaveCareerProfileMutation: nothing, useIntakeCareerResumeMutation: nothing },
      "../onboarding-status": component("features/student/onboarding/onboarding-status.ts", {}).exports,
    });
    const draw = () => page.render(() => page.exports.StudentSignup());
    draw(); await tick();
    return nodes(draw()).map((node) => node.type);
  };
  assert.ok((await opens(true)).includes("ResumeRequiredStep"));
  assert.ok((await opens(false)).includes("CareerForm"));
});

test("the staff home says so when nothing is waiting", () => {
  const box = (items) => {
    const page = component("features/admin/dashboard/components/oldest-items.tsx", {
      "@/features/admin/shared/use-staff": { useStaff: () => null }, "@/lib/auth/staff-access": { canSeeAdminPath: () => true },
    });
    return words(page.render(() => page.exports.OldestItems({ items })));
  };
  assert.match(box([]), /Nothing is waiting/);
  assert.doesNotMatch(box([{ id: "1", type: "KYB", name: "Acme", meta: "", risk: "Low", waiting: "2d", href: "/" }]), /Nothing is waiting/);
});

test("a student is not told about our interview storage", () => {
  for (const file of ["features/student/addons/interview-device-check.tsx", "app/(portal)/student/interview/[sessionId]/page.tsx"]) {
    assert.doesNotMatch(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), /["'`][^"'`\n]*interview storage/i, file);
  }
});

test("the count above the applications says how many, and no more", () => {
  const line = (props) => {
    const page = component("features/employer/applications/components/application-filter.tsx", {});
    return words(page.render(() => page.exports.ApplicationFilter({ value: "all", total: 0, loadedTotal: 3, hasNextPage: false, options: [], search: "", ...props }))).trim();
  };
  assert.equal(line({}), "3 applications");
  assert.equal(line({ loadedTotal: 1 }), "1 application");
  assert.equal(line({ value: "job", total: 2, stageLabel: "shortlisted" }), "2 shortlisted applications for this job");
  assert.match(line({ loadedTotal: 25, hasNextPage: true }), /^25 applications so far/);
});

test("the applications page counts nothing until the list has arrived", () => {
  // It said "0 applications" beside "All 4" for as long as the list took.
  const counted = (isLoading) => {
    const page = component("features/employer/applications/components/applications-page-content.tsx", {
      "../hooks/use-applications-page": { useApplicationsPage: () => ({ applications: [], loadedApplicationCount: 0, jobFilter: "all", stageFilter: "all", jobOptions: [], isLoading }) },
      "../view-preference": { useApplicationsView: () => ["grid", () => {}] },
      "@/components/layout/header-context": { usePageHeader() {} },
      "../data": { APPLICATION_COLUMNS: [], matchesColumn: () => true },
      "@/features/employer/components/use-confirm-dialog": { useConfirmDialog: () => ({ confirm() {}, dialog: null }) },
    });
    return nodes(page.render(() => page.exports.ApplicationsPageContent())).find((node) => node.type === "ApplicationFilter").props.showStatus;
  };
  assert.equal(counted(true), false);
  assert.equal(counted(false), true);
});

test("an application whose messages cannot be read says so, and one that never came can be tried again", () => {
  const lost = { data: undefined, currentData: undefined, isError: true, error: { status: "FETCH_ERROR" }, refetch: "again" };
  const item = { id: "a1", stage: "VIEWED", hireConfirmation: "NONE", jobTitle: "Billing Executive", employerName: "Sharma Traders", history: [] };
  const drawn = (application, messages) => {
    const page = component("features/student/board/application-detail.tsx", {
      "next/navigation": { useParams: () => ({ id: "a1" }) },
      "@/features/student/formatters": { employerMonogram: () => "ST", formatDateTime: () => "", formatSalary: () => "" },
      "./board-filters": { statusFor: () => ({ key: "VIEWED" }), boardDate: () => "", eventTitle: () => "", meetingAvailable: () => false },
      "@/lib/api/error-message": component("lib/api/error-message.ts", { "./errors": { ApiError: Error } }).exports,
      "@/store/student": {
        useGetStudentApplicationQuery: () => application, useGetStudentJobQuery: () => ({}), useRenderResumeDocumentMutation: () => [() => {}, {}],
        useConfirmStudentHireMutation: () => [() => {}, {}], useDisputeStudentHireMutation: () => [() => {}, {}], useWithdrawStudentApplicationMutation: () => [() => {}, {}],
      },
      "@/store/student/learning.api": { useGetApplicationMessagesQuery: () => messages },
    }, { setInterval() {}, clearInterval() {} });
    return nodes(page.render(() => page.exports.ApplicationDetail())).find((node) => node.type === "StudentErrorState");
  };
  const answered = (data) => ({ data, currentData: data });
  const note = drawn(answered(item), lost);
  assert.match(note?.props.message ?? "", /messages from the employer could not be loaded/i);
  assert.equal(note.props.onRetry, "again");
  assert.equal(drawn(answered(item), answered([])), undefined, "no messages is not a fault");
  assert.equal(drawn(lost, answered([]))?.props.onRetry, "again");
});

test("a job form that is locked says why before the locked fields, not after them", () => {
  const form = fs.readFileSync(new URL("../features/employer/jobs/create/components/job-create-page.tsx", import.meta.url), "utf8");
  const [note] = form.split("<fieldset disabled={disabled}");
  assert.match(note, /This job is live/);
  assert.match(note, /This job is permanently closed/);
  assert.match(note.slice(note.indexOf("This job is live")), /onClick=\{askPause\}/, "and the way to unlock it is beside it");
});

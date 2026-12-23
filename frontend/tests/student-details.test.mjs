// What a student is asked, told and allowed to keep while filling in their
// details: the guided chat, the photo window, the sign-up form, the resume
// builder and the resume pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, tick, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const GONE = { status: 404, data: { code: "not_found" } };
const answered = (data, error) => ({ data, currentData: data, error, isError: Boolean(error), isLoading: false, isFetching: false, refetch() {} });
const nothing = () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }];

test("a student who is not working is asked about their previous company", () => {
  const form = component("features/student/profile/career-form.tsx", {
    "@/lib/api/error-message": messages,
    "@/store/student": { useGetStudentProfileQuery: () => answered({ fullName: "Kavya Nair" }), useUpdateStudentNameMutation: nothing },
    "@/store/hooks": { useAppSelector: () => undefined },
    "@/features/student/onboarding/components/ui": { fieldBorder: () => "", fieldClass: "" },
    "./career-api": {
      useGetCareerFieldsQuery: () => answered([{ key: "company_name", label: "Company", section: "employment", type: "text", options: [] }]),
      useGetCareerProfileQuery: () => answered({ details: { work_status: "EXPERIENCED", currently_employed: "NO", company_name: "" } }),
      useGetCareerIdentityQuery: () => answered({}), visibleCareerField: () => true, careerFieldRequired: () => true,
      usePrefillCareerProfileMutation: nothing, useSaveCareerProfileMutation: nothing, usePreviewSignupResumeMutation: nothing, useIntakeCareerResumeMutation: nothing,
    },
    "./conversation-questions": component("features/student/profile/conversation-questions.ts", {}).exports,
    "./education-field": { useEducationAutoNA: () => false }, "./education-state": { isEducationKey: () => false }, "./taxonomy-state": { isTaxonomyKey: () => false },
    "../salary": { isProfileSalary: () => false, profileFieldLabel: (_, label) => label },
  });
  const draw = () => nodes(form.render(() => form.exports.CareerForm({ initialSection: 1, onDone() {}, onBack() {} })));
  draw().find((node) => node.type === "button" && /Conversational Mode/.test(words(node))).props.onClick();
  assert.equal(draw().find((node) => node.type === "ConversationPrompt").props.question, "What was your previous company?");
});

test("the photo window tells a student who can see their photo", () => {
  const photoWindow = (role) => {
    const card = component("components/profile-image/profile-photo-card.tsx", {
      "@/store/hooks": { useAppSelector: (pick) => pick({ auth: { user: { role } } }) },
      "@/lib/auth/use-session-identity": { identityDisplayLabel: () => "Kavya Nair" },
    });
    return words(card.render(() => card.exports.ProfilePhotoCard({ embedded: true })));
  };
  const said = "Your photo is private to you and BharatPath staff. Employers and colleges see it only if you choose to show it on a resume you build.";
  assert.equal(photoWindow("STUDENT").trim(), said);
  assert.equal(photoWindow("EMPLOYER").trim(), "", "not true of other accounts");
});

test("the sign-up form does not tell a student with a college seat to pay", () => {
  const form = component("features/student/onboarding/components/account-steps.tsx", {
    "./ui": { Field: "Field", ErrorNote: "ErrorNote", PillButton: "PillButton", StepHeader: "StepHeader", fieldBorder: () => "", fieldClass: "" },
    "@/features/student/profile/career-api": { usePreviewSignupResumeMutation: nothing },
    "@/store/student": { useUpdateStudentNameMutation: nothing },
    "@/features/auth/hooks/use-signup-flow": { MIN_CANDIDATE_PASSWORD_LENGTH: 8, useSignupFlow: () => ({ phase: "DETAILS" }) },
  });
  const upload = nodes(form.render(() => form.exports.AccountStep({ onSignedUp() {}, onResumeSelected() {} }))).find((node) => node.type === "Field" && node.props.id === "signup-resume");
  assert.equal(upload.props.hint, "PDF or DOCX. Your resume is read now. Scoring starts once you have a plan or a college seat.");
});

/** A server call that answers or refuses, and how it stands afterwards. */
function call(answer) {
  let state = { isLoading: false, isError: false };
  return () => [() => ({ unwrap: async () => {
    const said = answer();
    state = { isLoading: false, isError: Boolean(said.status), error: said.status ? said : undefined };
    if (said.status) throw said;
    return said;
  } }), state];
}

const draft = {
  template_key: "classic", saved: true, style: {}, updated_at: "1",
  content: { contacts: { phone: "" }, experience: [], education: [], projects: [], certifications: [], languages: [], skills: [], other_sections: [], achievements: [], interests: [] },
};
/** The builder, opened from the profile. `type` changes the resume and lets the page save it by itself. */
async function builder({ save = () => draft, preview = () => ({ mime: "image/png", pages: [] }) }) {
  const waiting = [];
  const page = component("features/student/onboarding/components/resume-builder-step.tsx", {
    "@/lib/api/error-message": messages,
    "@/store/student": {
      DEFAULT_BUILDER_STYLE: {}, useGetBuilderDraftQuery: () => answered(draft), useGetBuilderTemplatesQuery: () => answered({ templates: [] }), useGetBuilderSkillsQuery: () => answered([]),
      useSaveBuilderDraftMutation: call(save), usePreviewBuilderMutation: call(preview),
      useDownloadBuilderMutation: nothing, useKeepBuilderDraftMutation: nothing, usePushBuilderMutation: nothing, useResetBuilderDraftMutation: nothing,
    },
    "@/lib/hooks/use-debounced-value": { useDebouncedValue: (value) => value },
    "@/lib/phone/indian-mobile": { hasPhoneMask: () => false, indianMobileError: () => "" },
    "./resume-review-validation": { validateReviewedResume: () => [] },
    "@/lib/feedback/success-feedback": { showErrorFeedback() {}, showSuccessFeedback() {} },
    "@/lib/resume/editor-contract.json": { default: {} },
  }, { queueMicrotask, window: { setTimeout: (run) => waiting.push(run), clearTimeout() {} } });
  const draw = () => page.render(() => page.exports.ResumeBuilderStep({ profileMode: true, onBack() {}, onSubmitted() {} }));
  draw(); await tick(); draw();
  return {
    draw,
    async type(change) {
      nodes(draw()).find((node) => node.type === page.exports.ResumeContentFields).props.onChange({ ...draft.content, ...change });
      draw();
      await waiting.pop()();
    },
  };
}
const REFUSED = { status: 422, data: { code: "resume_builder_personal_detail", params: { fields: ["interests[0]"] } } };
const WHY = messages.getApiErrorMessage(REFUSED);

test("the builder says what to correct when a detail cannot be saved", async () => {
  assert.match(WHY, /marital status/);
  let answer = REFUSED;
  const { draw, type } = await builder({ save: () => answer });
  await type({ interests: ["Married"] });
  assert.ok(words(draw()).includes(`Draft not saved. ${WHY}`), "says which detail");
  assert.doesNotMatch(words(draw()), /connection/, "and does not blame the connection");
  answer = LOST;
  await type({ interests: ["Chess"] });
  assert.match(words(draw()), /Draft not saved\. Could not reach the server/);
});

test("the builder says what to correct when a detail cannot be drawn", async () => {
  const { draw } = await builder({ preview: () => REFUSED });
  assert.ok(words(draw()).includes(WHY));
  assert.ok(nodes(draw()).some((node) => node.type === "button" && /Retry/.test(words(node))));
});

test("a resume being pasted stays when a refresh cannot reach the server", () => {
  let versions = answered([{ resumeVersionId: "1", current: true, source: "UPLOAD" }]);
  const page = component("features/student/profile/resume-details.tsx", {
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/lib/api/error-message": messages,
    "@/features/student/onboarding/components/intake-steps": { PasteStep: "PasteStep", resumeFileProblem: () => "That file cannot be read." },
    "@/features/student/onboarding/components/resume-draft-changes": { useComparedResume: () => ({}) },
    "@/store/student": {
      useGetResumeVersionsQuery: () => versions, useGetBuilderDraftQuery: () => answered(), useGetBuilderTemplatesQuery: () => answered(),
      useCompleteResumeUploadMutation: nothing, useCreateResumeUploadMutation: nothing, useRenderResumeDocumentMutation: nothing, useUploadResumeFileMutation: nothing,
    },
    "./career-api": { useGetResumeImportQuery: () => answered(), useGetCareerProfileQuery: () => answered(), useLazyGetProfileResumeDocumentQuery: () => [() => {}, {}], useSavePrimaryResumeMutation: nothing },
  });
  const shown = (type) => nodes(page.render(() => page.exports.ResumeDetails())).find((node) => node.type === type);
  shown("input").props.onChange({ target: { files: [{ name: "photo.png", size: 1 }] } });
  shown("ParsingStep").props.onPaste();
  assert.ok(shown("PasteStep"));
  versions = answered(versions.data, LOST);
  assert.ok(shown("PasteStep"), "the box went, and the text in it");
  versions = answered(versions.data, GONE);
  assert.ok(shown("StudentErrorState") && !shown("PasteStep"), "the server said no");
  versions = answered(undefined, LOST);
  assert.ok(shown("StudentErrorState"), "there was never anything to keep");
});

test("the resume history stays when a refresh cannot reach the server", () => {
  const items = [{ id: "2", number: 2, name: "", current: true }, { id: "1", number: 1, name: "", current: false }];
  let list, comparison;
  const open = () => component("features/student/profile/resume-history.tsx", {
    "@/lib/api/error-message": messages,
    "@/lib/resume/history": component("lib/resume/history.ts", {}).exports,
    "./resume-history-api": { useSavedResumesQuery: () => list, useCompareSavedQuery: () => comparison, useExplainSavedMutation: nothing, useRestoreSavedMutation: nothing },
  });
  const page = open(), panel = open();
  const listed = () => nodes(page.render(() => page.exports.ResumeHistory())).some((node) => node.type === page.inside("Entry"));
  const compared = () => /No differences found/.test(words(panel.render(() => panel.inside("Comparison")({ old: items[1], current: items[0], access: false, restore() {} }))));
  for (const [error, stays] of [[undefined, true], [LOST, true], [GONE, false]]) {
    list = answered({ items, score_access: false }, error);
    comparison = answered({ rows: [], structured: true }, error);
    assert.equal(listed(), stays, `the versions, ${error?.status ?? "loaded"}`);
    assert.equal(compared(), stays, `the comparison, ${error?.status ?? "loaded"}`);
  }
});

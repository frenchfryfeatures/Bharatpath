// What a student is asked, told and allowed to keep while filling in their
// details: the profile, the photo window, the sign-up form, the resume
// builder and the resume pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, words } from "./support/component.mjs";
import { run } from "./support/profile.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const GONE = { status: 404, data: { code: "not_found" } };
const answered = (data, error) => ({ data, currentData: data, error, isError: Boolean(error), isLoading: false, isFetching: false, refetch() {} });
const nothing = () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }];

test("a student who is not working is asked about their previous company", () => {
  const form = run("features/student/profile/career-form.tsx", "CareerForm", { section: "employment", onDone() {} }, { details: { work_status: "EXPERIENCED", currently_employed: "NO" } });
  assert.equal(form.draw().find((node) => node.type?.name === "DetailBox" && node.props.field.key === "company_name").props.label, "Previous Company");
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

test("the first page does not tell a student with a college seat to pay", () => {
  const { WELCOME_SLIDES } = component("features/student/onboarding/components/welcome-words.ts", {}).exports;
  assert.equal(WELCOME_SLIDES[0].text, "Add your resume/CV. Scoring starts once you have a plan or a college seat.");
});

test("a resume being pasted stays when a refresh cannot reach the server", () => {
  let versions = answered([{ resumeVersionId: "1", current: true, source: "UPLOAD" }]);
  const page = component("features/student/profile/resume-details.tsx", {
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/lib/api/error-message": messages,
    "@/features/student/onboarding/components/intake-steps": { PasteStep: "PasteStep", resumeFileProblem: () => "That file cannot be read." },
    "@/features/student/onboarding/components/resume-draft-changes": { useComparedResume: () => ({}) },
    "@/hooks/use-leave-guard": { useLeaveGuard: () => ({ asked: false }) },
    "@/store/student": {
      useGetResumeVersionsQuery: () => versions, useGetBuilderDraftQuery: () => answered(), useGetBuilderTemplatesQuery: () => answered(),
      useCompleteResumeUploadMutation: nothing, useCreateResumeUploadMutation: nothing, useRenderResumeDocumentMutation: nothing, useUploadResumeFileMutation: nothing,
    },
    "./career-api": { useGetResumeImportQuery: () => answered(), useGetCareerProfileQuery: () => answered(), useGetCareerFieldsQuery: () => answered(), useLazyGetProfileResumeDocumentQuery: () => [() => {}, {}], useSavePrimaryResumeMutation: nothing },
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

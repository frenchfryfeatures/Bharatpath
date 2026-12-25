// Changing the password leaves the page (2026-12-24), so a page that holds
// details nobody has saved asks about them before the password window opens.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as toolkit from "@reduxjs/toolkit";

import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const answer = (data) => ({ data, isLoading: false });

/** One page, drawn until it settles: what is on it, and how to press what it shows. */
function opened(page, draw) {
  let tree;
  const again = () => { for (let i = 0; i < 4; i++) tree = drawn(page.render(draw)); };
  again();
  const find = (type) => nodes(tree).find((node) => node.type === type)?.props;
  return {
    again, find,
    press(label) { nodes(tree).find((node) => node.type === "button" && words(node).trim() === label).props.onClick(); again(); },
    answer(which) { find("ConfirmModal")[which](); again(); },
    password: () => find("ChangePasswordModal").open,
    question: () => find("ConfirmModal").open,
  };
}

/** The employer's company page over its real store. */
function company() {
  const slice = component("store/employer/settings/settings-slice.ts", { "@reduxjs/toolkit": toolkit }).exports;
  const saved = { legalName: "Acme", tradeName: "Acme Foods", industry: "FOOD", website: "https://acme.in", about: "Snacks", employeeCountBand: "11_50", kybStatus: "DRAFT" };
  const kyb = { state: "DRAFT", answers: {}, reviews: [], documents: [] };
  let state = slice.default(undefined, { type: "start" });
  const dispatch = (action) => { state = slice.default(state, action); };
  const page = component("features/employer/settings/components/company-tab.tsx", {
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { backendRole: "EMPLOYER_OWNER" } }) },
    "@/store/hooks": { useAppDispatch: () => dispatch, useAppSelector: (read) => read(state) },
    "@/store/employer/kyb": { useGetEmployerKybQuery: () => answer(kyb), useGetEmployerKybFormQuery: () => answer(undefined) },
    "@/store/employer/settings": {
      ...slice, selectCompanyProfile: (all) => all.company, selectPendingTab: (all) => all.pendingTab,
      useGetEmployerOrganisationQuery: () => answer(saved), useGetEmployerReferenceQuery: () => answer({ industries: [] }),
      useUpdateEmployerOrganisationMutation: () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }],
    },
    "@/features/student/onboarding/constants": { INDIAN_STATES: [] },
    "@/lib/format/labels": { choiceLabel: String, humanizeCode: String },
    "./kyb-changes-panel": { needsVerificationChanges: () => false, useKybDocumentViewer: () => ({}), KybChangesPanel: "KybChangesPanel" },
  }, { localStorage: { removeItem() {} }, document: { addEventListener() {}, removeEventListener() {} } });
  return {
    ...opened(page, () => page.exports.CompanyTab()),
    about: () => state.company.about,
    type(value) { dispatch(slice.updateCompanyField({ field: "about", value })); this.again(); },
  };
}

test("the company page opens the password window at once when everything is saved", () => {
  const page = company();
  page.press("Change password");
  assert.deepEqual([page.password(), page.question()], [true, false]);
});

test("the company page asks its own question first when details are not saved", () => {
  const page = company();
  page.type("Snacks and sweets since 1984");
  page.press("Change password");
  assert.deepEqual([page.password(), page.question()], [false, true]);
  assert.equal(page.find("ConfirmModal").title, "You have unsaved changes");
  assert.match(page.find("ConfirmModal").description, /signs you out, and the details you have not saved are lost\. Save them first/);
  assert.equal(page.find("ConfirmModal").confirmLabel, "Continue without saving", "it leaves nothing yet");

  page.answer("onClose");
  assert.deepEqual([page.password(), page.question()], [false, false]);
  assert.equal(page.about(), "Snacks and sweets since 1984", "staying keeps it");

  page.press("Change password");
  page.answer("onConfirm");
  assert.deepEqual([page.password(), page.question()], [true, false]);
  assert.equal(page.about(), "Snacks", "discarded, as the question said");
});

test("corrections to the verification that were not sent are asked about too", () => {
  const page = company();
  page.find("KybChangesPanel").onUnsaved(true);
  page.again();
  page.press("Change password");
  assert.deepEqual([page.password(), page.question()], [false, true]);
  // The page's own details are all saved: that form has "Submit for review" and no Save.
  assert.match(page.find("ConfirmModal").description, /verification changes you have not submitted are lost\. Submit them for review first/);
  assert.equal(page.find("ConfirmModal").cancelLabel, "Go back");
  page.answer("onClose");
  page.find("KybChangesPanel").onUnsaved(false); // Sent for review.
  page.again();
  page.press("Change password");
  assert.equal(page.password(), true);
});

for (const [name, sends] of [
  ["when it is sent", async () => ({})],
  ["when it was saved and could not be sent", async () => { throw new Error("offline"); }],
]) test(`the verification form says when it holds an answer that was not saved, and ${name}`, async () => {
  const said = [];
  const call = (unwrap) => () => [() => ({ unwrap }), { isLoading: false }];
  const form = { sections: [{ code: "s", title: "Details", fields: [{ code: "legal_name", label: "Legal name" }] }] };
  const page = component("features/employer/settings/components/kyb-changes-panel.tsx", {
    "@/store/employer/kyb": {
      useGetEmployerKybFormQuery: () => answer(form),
      useSaveEmployerKybAnswersMutation: call(async () => ({})),
      useSubmitEmployerKybMutation: call(sends),
      useLazyGetEmployerKybQuery: () => [() => ({}), {}],
    },
    "@/lib/api/error-message": { getApiErrorMessage: (_, words) => words },
    "@/features/employer/onboarding/hooks/use-kyb-document-upload": { useKybDocumentUpload: () => ({ isUploading: false }) },
    "@/features/employer/onboarding/kyb-form": {
      uploadedDocuments: () => new Map(), activeFlags: () => [], isDocumentSection: () => false, validateSection: () => ({}), sectionPayload: () => ({ legal_name: "Acme Foods" }),
      issuesFromError: () => ({}), problemCode: () => undefined,
    },
  });
  const changes = opened(page, () => page.inside("ChangesForm")({
    kyb: { state: "MORE_INFO_REQUIRED", answers: {}, documents: [], reviewFlags: [], decisionReason: null },
    form, carried: null, onSubmitted() {}, onUnsaved: (unsaved) => said.push(unsaved),
  }));
  assert.deepEqual(said, []);
  changes.find("KybSectionFields").onChange("legal_name", "Acme Foods");
  assert.deepEqual(said, [true]);
  changes.press("Submit for review");
  await tick();
  assert.deepEqual(said, [true, false], "the server has the answers either way");
});

/** The college's settings, with the real profile form and the real password card. */
function college(stored = "Government Polytechnic") {
  let typed = stored;
  let type = "POLYTECHNIC";
  const profile = component("features/college/settings/components/college-profile.tsx", {
    "../hooks/use-settings": { useSettings: () => ({
      organisation: { name: stored, institutionType: "POLYTECHNIC" }, isLoadingProfile: false, isSavingProfile: false,
      draftName: typed, setDraftName: (next) => { typed = next; }, draftInstitutionType: type, setDraftInstitutionType: (next) => { type = next; },
      saveProfile: async () => {},
    }) },
    "../types": { INSTITUTION_TYPE_OPTIONS: [] },
  });
  const card = component("components/auth/account-security-card.tsx", {});
  const settings = component("features/college/settings/components/college-settings.tsx", {
    "../hooks/use-settings": { useSettings: () => ({ activeTab: "profile", changeTab() {}, seats: null, isLoadingSeats: false }) },
    "../../seat-stat": { seatStat: () => null },
    "@/components/layout/header-context": { usePageHeader() {} },
    "./college-profile": { CollegeProfile: "CollegeProfile" },
    "@/components/auth/account-security-card": { AccountSecurityCard: "AccountSecurityCard" },
  });
  const shown = (type) => nodes(settings.render(() => settings.exports.CollegeSettings())).find((node) => node.type === type).props;
  const form = opened(profile, () => profile.exports.CollegeProfile(shown("CollegeProfile")));
  const password = opened(card, () => card.exports.AccountSecurityCard(shown("AccountSecurityCard")));
  return { ...password, edit(name, kind = type) { typed = name; type = kind; form.again(); password.again(); } };
}

test("the college page asks before a name or a type that is not saved is lost", () => {
  for (const [name, kind] of [["Government Polytechnic, Pune", "POLYTECHNIC"], ["Government Polytechnic", null]]) {
    const page = college();
    page.edit(name, kind);
    page.press("Change password");
    assert.deepEqual([page.password(), page.question()], [false, true]);
    page.answer("onClose");
    assert.deepEqual([page.password(), page.question()], [false, false]);
    page.press("Change password");
    page.answer("onConfirm");
    assert.deepEqual([page.password(), page.question()], [true, false]);
  }
});

test("the college page asks nothing when all is saved, or when it was typed back", () => {
  const page = college();
  page.edit("Government Polytechnic, Pune");
  page.edit("Government Polytechnic ");
  page.press("Change password");
  assert.deepEqual([page.password(), page.question()], [true, false]);

  const spaced = college("Government Polytechnic ");
  spaced.press("Change password");
  assert.deepEqual([spaced.password(), spaced.question()], [true, false], "a saved name may end in a space");
});

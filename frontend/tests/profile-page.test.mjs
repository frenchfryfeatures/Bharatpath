// Profile details: what the page says of a saved profile, and what opens its form.
import { test } from "node:test";
import assert from "node:assert/strict";
import real from "react";
import { nodes, words } from "./support/component.mjs";
import { lines } from "./support/html.mjs";
import { DETAILS, drawn, LISTS, LOST, run } from "./support/profile.mjs";

const FILE = "features/student/profile/career-overview.tsx";
const ME = { fullName: "Meena Kulkarni", email: "meena@example.test" };
const overview = (given, props) => drawn(FILE, "CareerOverview", { ...ME, ...props }, given).page;
const said = (given, props) => lines(overview(given, props)).join("\n");

test("a finished profile says so, and each part of it has its own card", () => {
  const text = said();
  assert.match(text, /Your profile is complete\n/);
  assert.match(text, /All the required details are filled in\./);
  const page = overview();
  for (const id of ["basic", "employment", "internships", "projects", "education", "skills", "preferences", "more"]) {
    assert.ok(page.includes(`id="profile-${id}"`), id);
    assert.ok(page.includes(`href="#profile-${id}"`), `${id} in the quick links`);
  }
  for (const name of ["Reliance Retail", "Big Bazaar", "Zomato", "Shop billing app", "M.Com", "B.Com", "GST basics", "Marathi"]) assert.ok(page.includes(name), name);
});

test("what is missing is named, with a mark on its line and one press to add it", () => {
  const text = said({ details: { ...DETAILS, gender: "", phone: "" } });
  assert.match(text, /Your profile is \d+% complete/);
  assert.match(text, /2 required details left\. Add them to complete your profile\./);
  const page = overview({ details: { ...DETAILS, gender: "" } });
  assert.match(page, /aria-label="Add gender, required"/);
  assert.match(page, /aria-label="Add headline, optional"|aria-label="Add [a-z ]+, optional"/);
  assert.doesNotMatch(text, /N\/A/);
});

test("the page has no score words in it, and no number that explains the score", () => {
  assert.doesNotMatch(said(), /% details added|points|eligib/i);
});

test("an answer needed opens the form at that answer, on the part of the page it is in", () => {
  const page = run(FILE, "CareerOverview", ME);
  const at = (key) => {
    page.find("ProfileSummary").props.onAdd(key);
    const editor = page.find("ProfileEditor");
    editor.props.onClose();
    return [editor.props.tab, editor.props.at];
  };
  assert.deepEqual(at("phone"), ["basic", "phone"]);
  assert.deepEqual(at("full_name"), ["basic", "full_name"]);
  assert.deepEqual(at("notice_period"), ["employment", "notice_period"]);
  assert.deepEqual(at("institution"), ["education", "institution"]);
  assert.deepEqual(at("gender"), ["preferences", "gender"]);
  assert.ok(page.find("ProfileSummary"), "closed, the page is back");
});

test("a link with an answer's name opens the form there, once", () => {
  let opened = 0;
  const props = { ...ME, openAt: "institution", onOpened: () => { opened += 1; } };
  const page = run(FILE, "CareerOverview", props);
  const editor = page.find("ProfileEditor");
  assert.deepEqual([editor.props.tab, editor.props.at], ["education", "institution"]);
  assert.ok(opened > 0, "the address is told, so that a refresh shows the page");
  editor.props.onClose();
  assert.equal(page.find("ProfileEditor"), undefined, "a page drawn again does not open it again");
  props.openAt = null;
  page.draw();
  props.openAt = "institution";
  assert.ok(page.find("ProfileEditor"), "the same link a second time does");
});

test("the form starts at its top as it is put on the page, before it goes to the answer they came for", () => {
  const scrolled = [];
  const page = run(FILE, "CareerOverview", { ...ME, openAt: "institution", onOpened() {} }, {}, {}, { document: { querySelector: () => ({ scrollTop: 900, scrollTo: (to) => scrolled.push(to.top) }) } });
  const holder = page.draw().find((node) => node.props.children?.type?.name === "ProfileEditor");
  // An effect here would run after the form's own, and scroll away from the box.
  assert.deepEqual(scrolled, []);
  (holder.props.ref ?? holder.ref)({});
  assert.deepEqual(scrolled, [0]);
});

test("a link to the photo opens its window, and one we do not know opens the page", () => {
  assert.equal(run(FILE, "CareerOverview", { ...ME, openAt: "photo" }).find("Modal", { title: "Profile photo" }).props.open, true);
  const page = run(FILE, "CareerOverview", { ...ME, openAt: "shoe_size", onOpened() {} });
  assert.equal(page.find("ProfileEditor"), undefined);
  assert.ok(page.find("ProfileSummary"));
});

test("a server from before the lists keeps the page it had", () => {
  const page = run(FILE, "CareerOverview", ME, { lists: null });
  const titles = page.draw().filter((node) => node.type?.name === "DetailSection").map((node) => node.props.title);
  assert.deepEqual(titles, ["Basic details", "Employment details", "Education details", "About you"]);
  page.find("ProfileSummary").props.onAdd("institution");
  assert.equal(page.find("ProfileEditor"), undefined);
  const form = page.find("CareerForm");
  assert.deepEqual([form.props.section, form.props.at], ["education", "institution"]);
});

test("a page that cannot be read says so, asks again, and keeps what is beside it", () => {
  const page = run(FILE, "CareerOverview", { ...ME, children: "the reports" }, { lists: undefined, listsError: LOST });
  assert.match(words(page.draw()[0]), /could not be loaded\. Check your connection and try again\./);
  assert.ok(page.find("button", { children: "Try again" }));
  assert.match(words(page.draw()[0]), /the reports/);
  assert.equal(page.find("ProfileSummary"), undefined);
});

test("an answer already on the page stays when a refresh of it fails", () => {
  const page = run(FILE, "CareerOverview", ME, { error: LOST, listsError: LOST });
  assert.ok(page.find("ProfileSummary"));
});

test("what employers never see is marked, and only the latest is read by our team as well", () => {
  // Every line opened, as if each had been pressed.
  const react = { ...real, useState: (first) => [first === false ? true : first, () => {}] };
  const { page } = drawn("features/student/profile/entry-cards.tsx", "EntryCards", { lists: LISTS, jobRows: [], studyRows: [], onEdit() {}, onAdd() {} }, {}, { react });
  const card = (id) => lines(page.slice(page.indexOf(`id="${id}"`)).split("</section>")[0]);
  const after = (id, value) => card(id)[card(id).findIndex((line) => line.includes(value)) + 1];
  assert.equal(after("profile-employment", "4,80,000"), "Only you and our team");
  assert.equal(after("profile-employment", "3,00,000"), "Only you see this");
  assert.ok(card("profile-employment").includes("Handled 40 customers a day at the counter"));
  for (const id of ["profile-internships", "profile-projects"]) assert.ok(!card(id).some((line) => /^Only you/.test(line)), id);
});

test("each part of the page has the words of the app when it is empty", () => {
  const text = said({ lists: { ...LISTS, experience: [], projects: [], education: [], records: { experience_years: null, experience_months: null, jobs: [], education: [] } } });
  for (const words of ["Each place you have worked.", "Add a job", "Any internship, apprenticeship or articleship.", "Add an internship", "Something you made, at college, at work or on your own.", "Add a project",
    "Your highest qualification, and each degree below it.", "Add your education"]) assert.ok(text.includes(words), words);
});

test("the address says which answer, and is cleared once the form is open", () => {
  const calls = [];
  const world = {
    "@/features/student/profile": { StudentProfile: "StudentProfile" },
    "next/navigation": { useRouter: () => ({ replace: (...to) => calls.push(to) }), useSearchParams: () => new URLSearchParams("field=notice_period") },
  };
  const outer = run("app/(portal)/student/profile/page.tsx", "default", undefined, {}, world);
  const child = outer.find("ProfileAtField");
  const profile = nodes(child.type())[0];
  assert.equal(profile.props.openAt, "notice_period");
  profile.props.onOpened();
  assert.deepEqual(calls, [["/student/profile", { scroll: false }]]);
});

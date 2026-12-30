// Jobs, internships, projects and studies while a student edits them. A salary
// belongs to its job and never to the resume, whatever is added, moved or removed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIELDS, OPTIONS, boxes, career, draft, labels, markup, pressed } from "./support/career-boxes.mjs";
import { PRIVATE, RESUME } from "./support/career.mjs";
import { lines, loader } from "./support/html.mjs";

const { NEW_JOB, NEW_STUDY, NO_RECORDS } = loader()("lib/career/careerRecords.ts");
const job = (company, start, salary) => ({ ...NEW_JOB, company_name: company, employment_start: start, annual_salary: salary });
const RECORDS = { ...NO_RECORDS, jobs: [job("Reliance Retail", "2023-02", 480000), job("Big Bazaar", "2021-06", 300000)] };
const [NOW, BEFORE, INTERN] = RESUME.experience;
const paid = (page) => page.records.jobs.map((each) => [each.company_name, each.annual_salary]);
const copy = (value) => JSON.parse(JSON.stringify(value));

test("a job is moved to internships without its salary, and gets it back when moved again", () => {
  const page = draft("useWork", RESUME, RECORDS);
  assert.equal(page.now().move("job", 1), true);
  assert.deepEqual(paid(page), [["Reliance Retail", 480000]]);
  const { rows } = page.now();
  const at = rows("internship").findIndex((row) => row.company === "Big Bazaar");
  assert.equal(rows("internship")[at].employment_type, "Internship");
  assert.equal(page.now().move("internship", at), true);
  assert.deepEqual(paid(page), [["Reliance Retail", 480000], ["Big Bazaar", 300000]]);
});
test("an internship whose own title says so cannot be made a job", () => {
  const page = draft("useWork", RESUME, RECORDS);
  assert.equal(page.now().move("internship", 0), false);
  assert.equal(page.saves, 0);
});
test("an internship between two jobs keeps each salary beside its job, and is found by its place", () => {
  const page = draft("useWork", { experience: [NOW, INTERN, BEFORE] }, RECORDS);
  assert.deepEqual(copy(page.now().jobs.map((each) => each.annual_salary)), [480000, 300000]);
  assert.deepEqual(copy(page.now().find(2)), { kind: "job", index: 1 });
  assert.equal(page.now().placeOf("job", 1), 2);
  page.now().change("job", 1, { company: "Big Bazaar Ltd" });
  assert.deepEqual(paid(page), [["Reliance Retail", 480000], ["Big Bazaar Ltd", 300000]]);
  page.now().remove("job", 0);
  assert.deepEqual(paid(page), [["Big Bazaar Ltd", 300000]]);
  assert.deepEqual(page.content.experience.map((row) => row.company), ["Zomato", "Big Bazaar Ltd"]);
});
test("typing a new month or the word Intern does not move the entry under their hands", () => {
  const page = draft("useWork", { experience: [NOW, BEFORE] }, RECORDS);
  page.now().change("job", 1, { start_date: "2024-05", job_title: "Intern" });
  assert.equal(page.now().rows("job")[1].company, "Big Bazaar");
});
test("a salary is read as it is typed, and one that cannot be read is never another number", () => {
  const page = draft("useWork", RESUME, RECORDS);
  page.now().pay(0, "7.5 LPA", "INR");
  assert.equal(paid(page)[0][1], 750000);
  page.now().pay(0, "a lot", "INR");
  assert.equal(paid(page)[0][1], null);
  assert.equal(page.now().typedPay(0), "a lot");
  assert.match(page.now().mistakes("job", 0).annual_salary, /Enter a salary/);
  page.now().remove("job", 0);
  assert.equal(page.now().typedPay(0), undefined, "it went with its job");
  assert.ok(!JSON.stringify(page.content).includes("salary"), "never on the resume");
});
test("an entry just added is kept, says nothing and asks for nothing", () => {
  const page = draft("useWork", RESUME, RECORDS);
  page.now().add("project");
  page.now().add("job");
  assert.deepEqual([page.now().isEmpty("project", 1), page.now().isEmpty("job", 2), page.now().isEmpty("job", 0)], [true, true, false]);
  assert.deepEqual([page.now().added("project"), page.now().added("job")], [1, 2]);
  assert.deepEqual(copy(page.now().mistakes("job", 2)), {});
});
test("a server that keeps no salaries is sent none", () => {
  const page = draft("useWork", RESUME, undefined);
  assert.equal(page.now().asksPrivate, false);
  page.now().change("job", 0, { company: "Reliance" });
  assert.equal(page.records, undefined);
});
test("a fresher's jobs become internships, and nothing is paid", () => {
  const page = draft("useWork", RESUME, { ...RECORDS, experience_years: 3, experience_months: 1 });
  page.now().noJobs();
  assert.equal(page.now().rows("job").length, 0);
  assert.equal(page.now().rows("internship").length, 3);
  assert.deepEqual(copy([page.records.jobs, page.records.experience_years]), [[], null]);
});

const study = (values) => ({ ...NEW_STUDY, ...values });
const HELD = { ...NO_RECORDS, education: [
  study({ qualification: "M.Com", institution: "Pune University", starting_year: 2021, highest_qualification: OPTIONS[1].name, highest_qualification_id: "q2", course: "M.Com", course_id: "c1", course_type: "FULL_TIME" }),
  study({ qualification: "B.Com", institution: "Fergusson College", starting_year: 2018, highest_qualification: OPTIONS[2].name, highest_qualification_id: "q3", course: "B.Com", course_id: "c2" }),
] };
test("choosing a Master's asks for the Bachelor's too, and going back finds what was typed", () => {
  const page = draft("useStudies", { education: [] }, NO_RECORDS);
  const pick = (at) => page.now().choose(study({ highest_qualification: OPTIONS[at].name, highest_qualification_id: OPTIONS[at].id }));
  pick(1);
  assert.deepEqual(page.now().asked.map((each) => each.level), ["masters", "bachelors"]);
  const [top] = page.now().asked;
  page.now().change(0, { ...top, row: { ...top.row, institution: "Pune University" } });
  pick(2);
  assert.deepEqual(page.now().asked.map((each) => each.level), ["bachelors"]);
  pick(1);
  assert.equal(page.now().asked[0].row.institution, "Pune University");
});
test("the course type is kept beside the resume and never on it", () => {
  const page = draft("useStudies", RESUME, HELD);
  const [, bachelors] = page.now().asked;
  page.now().change(1, { ...bachelors, record: { ...bachelors.record, course_type: "DISTANCE" } });
  assert.deepEqual(copy(page.records.education.map((each) => each.course_type)), ["FULL_TIME", "DISTANCE"]);
  assert.ok(!/course_type|DISTANCE/.test(JSON.stringify(page.content)));
});
test("a PhD may take ten years and nothing else more than seven", () => {
  const { studyMistakes, studyErrors } = career("use-entries.ts");
  const ten = { row: { start_date: "2010", end_date: "2020" }, record: NEW_STUDY };
  assert.deepEqual(copy(studyMistakes({ ...ten, level: "phd" })), {});
  assert.deepEqual(copy(studyMistakes({ ...ten, level: "masters" })), { end_date: "A course takes at most 7 years. Check the two years." });
  assert.deepEqual(copy(studyErrors({ row: {}, record: NEW_STUDY, level: null })), {}, "a 12th needs nothing more");
  assert.deepEqual(Object.keys(studyErrors({ row: {}, record: NEW_STUDY, level: "masters" })), ["course", "course_type", "institution", "start_date", "end_date"]);
});

const shut = () => {};
const section = (kind, content, records = RECORDS, props = {}) => {
  const page = draft("useWork", content, records);
  return markup(career("work-section.tsx").WorkSection, { kind, work: page.now(), open: { kind, index: 0 }, setOpen: shut, ...props });
};
const asks = (kind) => FIELDS[kind].map((field) => field.asked);
test("every box is the one the app and the server name, in their order", () => {
  const filled = { ...NOW, location: "Pune", start_date: "2023-02" };
  const project = { ...RESUME.projects[0], start_date: "2022-01", end_date: "2022-05" };
  for (const [kind, page] of [["job", section("job", { experience: [filled] })], ["job", section("job", { experience: [{ ...BEFORE }] })],
    ["internship", section("internship", { experience: [{ ...INTERN, location: "Pune" }] })], ["project", section("project", { projects: [project] })]]) {
    const working = /name="[^"]*" value="YES"[^>]*checked|checked[^>]*value="YES"/.test(page);
    const expected = FIELDS[kind].filter((field) => !(field.key === "end_date" && working) && !(field.key === "notice_period" && !working)).map((field) => field.key);
    const drawn = boxes(page).filter((key) => key !== "experience_years");
    assert.deepEqual(drawn, expected, kind);
    const optional = (label) => label.replace(" (optional)", "");
    assert.ok(labels(page).length > 4, `${kind}: its labels are read`);
    for (const label of labels(page).map(optional)) assert.ok([...asks(kind), "Total work experience"].includes(label), `${kind}: ${label}`);
  }
  const studies = draft("useStudies", { education: [{ ...RESUME.education[0], location: "Pune" }] }, { ...NO_RECORDS, education: [HELD.education[0]] });
  const page = markup(career("study-section.tsx").StudySection, { studies: studies.now(), open: 0, setOpen: shut });
  assert.deepEqual(boxes(page), ["highest_qualification", ...FIELDS.study.map((field) => field.key).filter((key) => key !== "highest_qualification")]);
  assert.ok(lines(page).includes("How were you marked? (optional)"));
});
test("an internship, a project and a server without salaries ask nothing private", () => {
  const without = markup(career("work-section.tsx").WorkSection, { kind: "job", work: draft("useWork", RESUME, undefined).now(), open: { kind: "job", index: 0 }, setOpen: shut });
  for (const page of [without, section("internship", RESUME), section("project", RESUME)]) for (const label of [...PRIVATE, "Total work experience"]) assert.ok(!lines(page).includes(label), label);
  const said = lines(section("job", RESUME));
  assert.ok(said.includes("Your salary is only for your profile. It is never on your resume."));
});
test("total experience is counted from the dates until they choose it", () => {
  const counted = "Counted from your dates. Change it if it is not right.";
  const past = { experience: [BEFORE] };
  const page = lines(section("job", past));
  assert.ok(page.includes(counted) && page.includes("1 year") && page.includes("8 months"));
  assert.ok(!lines(section("job", past, { ...RECORDS, experience_years: 2, experience_months: 0 })).includes(counted));
});
test("a month the resume leaves out is asked for, and the year is not lost", () => {
  const page = lines(section("job", { experience: [{ ...BEFORE, start_date: "2021" }] }));
  assert.ok(page.includes("Your resume says 2021. Choose the month too."));
});
test("a closed entry that needs something says so, and one with nothing wrong shows its dates", () => {
  const page = lines(section("job", RESUME, RECORDS, { open: null, errorsOf: (_, index) => (index ? { company: "Enter the company." } : {}) }));
  assert.equal(page.filter((line) => line === "Needs a few answers").length, 1);
  assert.ok(page.includes("Sales executive"));
});
test("a full list has no Add, and says how many it holds", () => {
  const many = { experience: Array.from({ length: 40 }, (_, i) => ({ ...BEFORE, company: `Shop ${i}` })) };
  const page = section("job", many, NO_RECORDS, { open: null });
  assert.ok(!page.includes("Add another job") && lines(page).includes("You can add up to 40 jobs and internships together."));
});
test("what a draft changed is asked for by the entry's own place in the draft", () => {
  const seen = [];
  section("internship", { experience: [NOW, INTERN, BEFORE] }, RECORDS, { renderChange: (place) => { seen.push(place); return null; } });
  const own = seen.filter((place) => place.index !== null);
  assert.ok(own.every((place) => place.section === "Experience" && place.index === 1) && own.some((place) => place.key === "company"));
  assert.ok(seen.some((place) => place.section === "Internships" && place.index === null && place.key === "order"));
});

/** The jobs as a page shows them, with what is pressed. */
function pressing(content, records, props = {}) {
  const page = draft("useWork", content, records);
  const opened = [];
  const view = pressed("features/student/career/work-section.tsx", "WorkSection", () => ({ kind: "job", work: page.now(), open: { kind: "job", index: 0 }, setOpen: (next) => opened.push(next), ...props }));
  return { ...view, page, opened };
}
test("moving a paid job asks first, and says what is lost", () => {
  const jobs = pressing(RESUME, RECORDS);
  jobs.find("MoveRow", { label: "This was an internship" }).props.onPress();
  assert.equal(jobs.page.saves, 0);
  const asked = jobs.find("ConfirmModal", { open: true }).props;
  assert.equal(asked.title, "Was this an internship?");
  assert.match(asked.description, /salary, notice period and industry are only for jobs/);
  asked.onConfirm();
  assert.deepEqual(paid(jobs.page), [["Big Bazaar", 300000]]);
  assert.equal(jobs.opened.at(-1).kind, "internship");
});
test("an internship called one by its own title is explained, not moved", () => {
  const jobs = pressing(RESUME, RECORDS, { kind: "internship", open: { kind: "internship", index: 0 } });
  jobs.find("MoveRow", { label: "This was a job" }).props.onPress();
  assert.equal(jobs.page.saves, 0);
  assert.ok(jobs.draw().some((node) => node.props?.role === "alert"));
});
test("the only job of a saved profile is not removed without asking", () => {
  const jobs = pressing({ experience: [NOW] }, RECORDS, { lastOne: true });
  jobs.find("RemoveRow").props.onPress();
  assert.equal(jobs.page.saves, 0);
  const asked = jobs.find("ConfirmModal", { open: true }).props;
  assert.deepEqual([asked.title, asked.confirmLabel, asked.cancelLabel], ["Remove your only job?", "Remove it", "Keep it"]);
  asked.onConfirm();
  assert.equal(jobs.page.content.experience.length, 0);
});
test("the first entry of an empty list is made as they type in it", () => {
  const jobs = pressing({ experience: [] }, NO_RECORDS);
  assert.equal(jobs.find("EntryCard").props.title, "New job");
  jobs.find("PlaceForm").props.change({ company: "Infosys" });
  assert.deepEqual(copy(jobs.page.content.experience), [{ company: "Infosys" }]);
});

test("a salary is read the same on the website and in the app", async () => {
  const app = loader({ "@/utils/salaryInput": loader()("lib/career/salaryInput.ts") });
  let parse;
  try { parse = app("../mobile-app/screens/onboarding/conversationValidation.ts").parseSalaryInput; } catch { parse = null; }
  assert.ok(parse, "the app's own reader loads");
  const { parseSalaryLpa } = loader()("features/student/salary.ts");
  for (const [raw, currency] of [["7.5 LPA"], ["12 lakhs"], ["1.5 Cr"], ["50k/month"], ["50,000 per month"], ["3,60,000"], ["₹6,00,000"], ["0"], ["600k"], ["a lot"], ["$5000"], ["200 cr"], ["75,000", "USD"], ["7.5 LPA", "USD"]]) {
    const [mine, theirs] = [parseSalaryLpa(raw, currency), parse(raw, currency)];
    assert.deepEqual([mine.value, Boolean(mine.error)], [theirs.value, Boolean(theirs.error)], raw);
  }
});

// "Your resume" and the page that reads it.
import assert from "node:assert/strict";
import test from "node:test";

import { nodes, words } from "./support/component.mjs";
import { hook, settled } from "./support/hook.mjs";
import { html, lines, loader } from "./support/html.mjs";

const MB = 1024 * 1024;
const file = (name, size = 2000, type = "") => ({ name, size, type });
const store = (server = {}) => ({
  "@/store/student": {
    useSubmitResumeTextMutation: () => [server.text ?? (() => ({})), { isLoading: false }],
    useLazyGetResumeVersionQuery: () => [server.version ?? (() => ({}))],
  },
  "@/features/student/profile/career-api": { useIntakeCareerResumeMutation: () => [server.file ?? (() => ({}))] },
  "@/assets/bharatpath-icon.png": "",
  "@/components/assistant/pinned-bar": { usePinnedBar: () => ({ current: null }) },
});
/** One page run by hand. Pages drawn inside it are run too, when they are its whole answer. */
function run(path, name, props, server, window = {}) {
  const page = hook((files) => files(path)[name], store(server), { window: { addEventListener() {}, removeEventListener() {}, ...window } });
  const draw = () => page.render(props);
  return {
    draw,
    show: async () => { for (let i = 0; i < 4; i++) { draw(); await settled(); } return draw(); },
    find: (type, match = () => true) => nodes(draw()).find((node) => (node.type === type || node.type?.name === type || node.type?.displayName === type) && match(node)),
  };
}
const named = (label) => (node) => words(node).includes(label);
const YOURS = "features/student/onboarding/components/your-resume-step.tsx";
const READING = "features/student/onboarding/components/reading-step.tsx";

test("two ways: upload one, or build one", () => {
  const { YourResumeStep } = loader(store())(YOURS);
  const drawn = (props) => lines(html(YourResumeStep, { member: false, onBuild() {}, onUpload() {}, onPaste() {}, ...props }));
  assert.deepEqual(drawn({}), [
    "Your resume", "Give us your resume", "We read it and fill in your details. You check them before anything is used.",
    "Upload your resume", "Choose a file or drop it here.", "PDF · DOCX · UP TO 10 MB",
    "Build one in a minute", "No file? Answer 5 quick screens and we put it together for you.",
  ]);
  assert.equal(drawn({ appliedYesterday: 247500 }).at(-1), "2,47,500 applications sent yesterday");
  assert.doesNotMatch(drawn({ appliedYesterday: null }).join(" "), /yesterday|undefined|null/);
  assert.doesNotMatch(html(YourResumeStep, { member: false }), /aria-label="Back"/);
  assert.match(html(YourResumeStep, { member: true, onBack() {} }), /aria-label="Back"/);
});

test("a file is checked before anything is sent", () => {
  const { resumeFileProblem } = loader(store())("features/student/onboarding/components/intake-steps.tsx");
  for (const [chosen, said] of [
    [file("cv.pdf"), null], [file("cv.DOCX"), null], [file("cv", 10, "application/pdf"), null], [file("cv.pdf", 10 * MB), null],
    [file("cv.doc"), "Old .doc files cannot be read. Save it as a PDF or .docx and try again."],
    [file("cv.png"), "Choose a PDF or DOCX file."],
    [file("cv.pdf", 0), "The selected file is empty. Choose another file."],
    [file("cv.pdf", 10 * MB + 1), "The file is larger than 10 MB. Choose a smaller PDF or DOCX file."],
  ]) assert.equal(resumeFileProblem(chosen), said, chosen.name);
});

test("chosen or dropped, it is the same check; a wrong one can be pasted instead", () => {
  const sent = [];
  const page = run(YOURS, "YourResumeStep", { member: false, onUpload: (one) => sent.push(one.name), onBuild() {}, onPaste: (text) => sent.push(text) });
  const target = (one) => ({ files: [one], value: "C:/fakepath" });
  page.draw();
  page.find("input").props.onChange({ target: target(file("a.pdf")) });
  const drop = (one) => page.find("button", named("Upload your resume")).props.onDrop({ preventDefault() {}, dataTransfer: { files: [one] } });
  drop(file("b.docx"));
  assert.deepEqual(sent, ["a.pdf", "b.docx"]);
  drop(file("photo.png"));
  assert.deepEqual(sent, ["a.pdf", "b.docx"]);
  assert.match(words(page.draw()), /Choose a PDF or DOCX file\./);
  page.find("ErrorNote").props.action.props.onClick();
  const paste = page.draw();
  assert.equal(paste.type.name, "PasteStep");
  paste.props.onText("My resume");
  assert.equal(sent.at(-1), "My resume");
});

test("pasted text is handed on for the next page to send, trimmed, and Clear empties the box", async () => {
  const handed = [];
  const page = run("features/student/onboarding/components/intake-steps.tsx", "PasteStep", { onBack() {}, onText: (text) => handed.push(text) },
    { text: () => assert.fail("the next page sends it") });
  assert.doesNotMatch(words(page.draw()), /scor/i);
  assert.equal(page.find("button", named("Clear")), undefined);
  page.find("textarea").props.onChange({ target: { value: `  ${"a".repeat(60)}  ` } });
  await page.find("form").props.onSubmit({ preventDefault() {} });
  assert.deepEqual(handed, ["a".repeat(60)]);
  page.find("button", named("Clear")).props.onClick();
  assert.equal(page.find("textarea").props.value, "");
});

/* Reading it */
const LOST = { status: "FETCH_ERROR", error: "Failed to fetch" };
const answers = (...list) => {
  const asked = [];
  return { asked, call: (given) => { asked.push(given); const said = list[Math.min(asked.length, list.length) - 1]; return { unwrap: async () => { if (said.status) throw said; return said; } }; } };
};
const SECTIONS = [{ kind: "header", body: "Meena\nPune" }, { kind: "skills", body: "", items: ["Sales", "Tally"] }];
function reading(source, sending, version, props = {}) {
  const told = [];
  const guards = new Set();
  const steps = Object.fromEntries(["onBack", "onTryAnother", "onPaste", "onWithoutCv", "onReady"].map((name) => [name, (value) => { told.push([name, value]); }]));
  const page = run(READING, "ReadingStep", { source, ...steps, ...props }, { file: sending.call, text: sending.call, version: version.call }, {
    addEventListener: (name) => guards.add(name), removeEventListener: (name) => guards.delete(name),
  });
  return { ...page, told, guards };
}

test("a file is sent once and read, and what was found is counted", async () => {
  const [sending, version] = [answers({ resume_version_id: "v7" }), answers({ sections: SECTIONS })];
  const cv = file("cv.pdf");
  const page = reading({ file: cv }, sending, version);
  page.draw();
  assert.match(words(page.draw()), /Reading your resume|This takes about ten seconds, and you check it next/);
  assert.equal(page.find("PillButton").props.disabled, true);
  await page.show();
  assert.deepEqual([sending.asked, version.asked], [[cv], ["v7"]]);
  const card = page.find("ReadingCard").props;
  assert.equal(card.state, "found");
  const { ReadingCard } = loader(store())("features/student/onboarding/components/reading-card.tsx");
  const counted = lines(html(ReadingCard, card));
  assert.ok(counted.includes("2 found"), counted.join("|"));
  assert.ok(counted.includes("not found"));
  assert.deepEqual(page.told, [], "they go on when they press it");
  await page.find("PillButton", named("Review what we found")).props.onClick();
  assert.deepEqual(page.told, [["onReady", "v7"]]);
  assert.equal(page.guards.size, 0, "nothing is lost by closing the page now");
});

test("a file that cannot be read keeps them here, with every way on", async () => {
  const [sending, version] = [answers({ status: 422, data: { code: "resume_too_long" } }), answers({ sections: [] })];
  const page = reading({ file: file("book.pdf") }, sending, version);
  const text = words(await page.show());
  assert.match(text, /We could not read your resume/);
  assert.doesNotMatch(text, /could not reach BharatPath/, "the server said why");
  for (const label of ["Retry", "Paste text instead", "Try another file", "Go on without a CV"]) assert.ok(page.find("PillButton", named(label)), label);
  page.find("PillButton", named("Go on without a CV")).props.onClick();
  page.find("input").props.onChange({ target: { files: [file("photo.png")] } });
  assert.deepEqual(page.told, [["onWithoutCv", undefined]], "a photo is refused here too");
  page.find("input").props.onChange({ target: { files: [file("new.pdf")] } });
  assert.equal(page.told.at(-1)[0], "onTryAnother");
  page.find("PillButton", named("Paste text instead")).props.onClick();
  assert.equal(page.draw().type.name, "PasteStep");
});

test("Retry sends the same file again, but never one the server already made", async () => {
  const never = [answers(LOST, { resume_version_id: "v8" }), answers(LOST, { sections: SECTIONS })];
  const page = reading({ file: file("cv.pdf") }, ...never);
  assert.match(words(await page.show()), /We could not reach BharatPath\. Check your connection and try again\./);
  page.find("PillButton", named("Retry")).props.onClick();
  await page.show();
  assert.deepEqual([never[0].asked.length, never[1].asked], [2, ["v8"]]);
  page.find("PillButton", named("Retry")).props.onClick();
  await page.show();
  assert.deepEqual([never[0].asked.length, never[1].asked], [2, ["v8", "v8"]]);
  assert.ok(page.find("PillButton", named("Review what we found")));
});

test("pasted text is read the same way, and closing the page is only warned about while it is on its way", async () => {
  let arrive;
  const sending = { asked: [], call: (text) => { sending.asked.push(text); return { unwrap: () => new Promise((done) => { arrive = done; }) }; } };
  const page = reading({ text: "my resume" }, sending, answers({ sections: SECTIONS }));
  assert.match(words(await page.show()), /Extracting your work history, skills, and education from your text\./);
  assert.deepEqual([...page.guards], ["beforeunload"]);
  arrive({ resumeVersionId: "v9" });
  await page.show();
  assert.deepEqual([sending.asked, page.guards.size], [["my resume"], 0]);
});

test("a next page that would not open is said here, and can be pressed again", async () => {
  const page = reading({ file: file("cv.pdf") }, answers({ resume_version_id: "v7" }), answers({ sections: SECTIONS }), { onReady: async () => { throw LOST; } });
  await page.show();
  await page.find("PillButton", named("Review what we found")).props.onClick();
  assert.match(words(page.draw()), /could not reach BharatPath/);
  assert.ok(page.find("PillButton", named("Review what we found")));
});

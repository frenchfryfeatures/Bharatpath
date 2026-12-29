// The page after "Check your details": the resume as it will look and what our
// AI says about it. Nothing on it may stop them going on.
import assert from "node:assert/strict";
import test from "node:test";

import { nodes, words } from "./support/component.mjs";
import { hook, settled } from "./support/hook.mjs";

const POINTS = { status: "READY", points: [{ section: "work", entry: 0, advice: "Say how many customers you helped." }, { section: "skills", entry: null, advice: "Add the software you use." }] };
const LOST = { status: "FETCH_ERROR" };

function comments(answers = {}) {
  const world = { calls: [], told: [], answers };
  const ask = (name, said) => (body) => ({ unwrap: async () => {
    world.calls.push(body === undefined ? [name] : [name, body]);
    const given = world.answers[name] ?? said;
    if (given.status && given.status !== "READY" && given.status !== "UNAVAILABLE") throw given;
    return given;
  } });
  const asks = { draft: ask("draft", { content: { skills: ["Sales"] } }), preview: ask("preview", { pages: ["AAA", "BBB"], mime: "image/png", page_count: 2 }), points: ask("points", POINTS) };
  const run = hook((files) => files("features/student/onboarding/components/comments-step.tsx").CommentsStep, {
    "@/assets/bharatpath-icon.png": "",
    "@/store/student/resume-builder.api": {
      studentResumeBuilderApi: { endpoints: { getBuilderDraft: { useLazyQuery: () => [asks.draft] } } },
      usePreviewBuilderMutation: () => [asks.preview], useRequestResumePointsMutation: () => [asks.points],
    },
  }, { window: { scrollTo() {} } });
  const draw = () => run.render(Object.fromEntries(["onBack", "onNothing", "onContinue"].map((name) => [name, () => world.told.push(name)])));
  const show = async () => { draw(); await settled(); return draw(); };
  return { world, draw, show, find: (match) => nodes(draw()).find(match) };
}
const button = (label) => (node) => Boolean(node.props?.onClick) && words(node) === label;

test("it can be left at once, and asks for each thing once", async () => {
  const page = comments();
  const first = page.draw();
  assert.match(words(first), /Reading your resume\./);
  nodes(first).filter(button("Continue")).forEach((node) => { assert.ok(!node.props.disabled); node.props.onClick(); });
  assert.deepEqual(page.world.told, ["onContinue", "onContinue"], "beside the comments on a wide screen, and pinned on a phone");
  await page.show();
  await page.show();
  assert.deepEqual(page.world.calls, [["points"], ["draft"], ["preview", { template_key: "classic", content: { skills: ["Sales"] }, __suppressSuccessFeedback: true }]]);
});

test("the advice is numbered, each page says which it is, and one press opens it bigger", async () => {
  const page = comments();
  const said = words(await page.show());
  assert.match(said, /1 Say how many customers you helped\..*2 Add the software you use\./s);
  assert.doesNotMatch(said, /edit|download|classic|score/i);
  const pages = nodes(page.draw()).filter((node) => /^Your resume, page/.test(node.props?.["aria-label"] ?? ""));
  assert.deepEqual(pages.map((node) => node.props["aria-label"]), ["Your resume, page 1 of 2. Open it bigger", "Your resume, page 2 of 2. Open it bigger"]);
  pages[1].props.onClick();
  assert.equal(page.find((node) => node.type?.name === "FromPage").props.index, 1);
  page.find((node) => node.type?.name === "ResumePreviewDialog").props.onClose();
  assert.equal(page.find((node) => node.type?.name === "ResumePreviewDialog").props.open, false);
});

test("no comments is said plainly, whatever the reason", async () => {
  for (const points of [LOST, { status: "UNAVAILABLE", points: [] }, { status: "READY", points: [] }]) {
    const page = comments({ points });
    assert.match(words(await page.show()), /There are no comments right now\. You can go on\./);
    assert.ok(page.find((node) => node.props?.["aria-label"]?.startsWith("Your resume, page 1")), "the resume is still shown");
  }
});

test("a resume that would not draw can be tried again, without asking for new comments", async () => {
  const page = comments({ preview: LOST });
  assert.match(words(await page.show()), /Your resume could not be shown\. It is saved\./);
  page.world.answers = {};
  page.find(button("Try again")).props.onClick();
  await page.show();
  assert.ok(page.find((node) => node.props?.["aria-label"]?.startsWith("Your resume, page 1")));
  assert.equal(page.world.calls.filter(([name]) => name === "points").length, 1);
});

test("a file used as it is has nothing to show here", async () => {
  const page = comments({ draft: { content: { full_name: "Meena", skills: [] } } });
  await page.show();
  assert.deepEqual(page.world.told, ["onNothing"]);
  assert.ok(!page.world.calls.some(([name]) => name === "preview"));
});

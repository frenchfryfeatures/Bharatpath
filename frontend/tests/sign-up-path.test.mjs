// "Your path": the purple card on the left of every page of sign-up on a wide
// screen, with the page itself on the right (2026-12-29).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { html, lines, loader } from "./support/html.mjs";

const load = loader({
  "@/assets/bharatpath-icon.png": { default: { src: "/icon.png", width: 32, height: 32 } },
  "./welcome-slides": { WelcomeSlides: () => createElement("div", null, "The slides") },
});
const { SignupFrame, StepHeader } = load("features/student/onboarding/components/ui.tsx");
const { WelcomeFrame } = load("features/student/onboarding/components/welcome-frame.tsx");

const STEPS = ["Account", "Resume", "Check", "Payment"];
const frame = (props) => html(SignupFrame, { children: "The page", ...props });
/** The step marked as the one they are on. */
const current = (markup) => STEPS.find((title) => new RegExp(`aria-current="step"(?:(?!</li>).)*>${title}<`).test(markup));

test("Your path is on the left, before the page, and marks where they are", () => {
  for (const [index, step] of ["account", "resume", "check", "payment"].entries()) {
    const markup = frame({ step });
    const read = lines(markup);
    assert.ok(read.indexOf("Your path") < read.indexOf("The page"));
    assert.ok(read.includes("From your resume to your career profile."));
    assert.deepEqual(read.filter((line) => STEPS.includes(line)), STEPS);
    assert.equal(current(markup), STEPS[index]);
    assert.equal(read.filter((line) => line === ", done").length, index);
    assert.match(markup, new RegExp(`Step(<!-- -->| )*${index + 1}`));
  }
});

test("it is there beside the wide pages too, and gone once the four steps are done", () => {
  assert.ok(lines(frame({ step: "check", wide: true })).includes("Your path"));
  assert.ok(!lines(frame({})).includes("Your path"));
});

test("a page that counts screens of its own has no second count over it", () => {
  assert.doesNotMatch(frame({ step: "resume", counted: false }), /Step(<!-- -->| )*2/);
  // The account's own header says it on a phone, where the frame's is hidden.
  assert.match(html(StepHeader, { step: "account", title: "Create your account" }), /lg:hidden/);
});

test("a visitor has the card beside the form, a way to sign in, and the slides only on a phone", () => {
  const first = html(WelcomeFrame, { form: false, onCreate() {}, children: "The form" });
  assert.match(first, /lg:hidden[^>]*>(?:(?!The form).)*The slides/);
  assert.equal(current(first), "Account");
  assert.match(first, /href="\/login\?as=student"/);
  const form = html(WelcomeFrame, { form: true, onCreate() {}, children: "The form" });
  assert.ok(!lines(form).includes("The slides"));
  assert.ok(lines(form).includes("Your path"));
});

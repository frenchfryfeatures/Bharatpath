// From the plans to Home (2026-12-29): the codes, one request that sends the
// resume to be scored, the wait, the first showing, the messages question, and
// what Home still does for a member. The app's side is in
// mobile-app/tests/{plan-page,home-setup,missing-score,offers-consent}.cjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const own = (file, modules = {}, globals) => component(file, modules, globals).exports;
const plain = (value) => JSON.parse(JSON.stringify(value));
const messages = own("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } });
const missing = own("features/student/score/missing-score.ts");
const money = own("lib/format/money.ts");
const answered = (data, extra = {}) => ({ data, currentData: data, isLoading: false, isFetching: false, refetch: () => ({ unwrap: async () => data }), ...extra });
const says = (tree) => words(tree).replace(/\s+/g, " ").trim();
const find = (tree, type) => nodes(tree).find((node) => node.type === type);
const pressable = (tree, label) => nodes(tree).find((node) => node.props?.onClick && says(node).includes(label));
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const ENDED = { status: 402, data: { status: 402, code: "subscription_required" } };
const refuse = (status, code) => ({ status, data: { status, code } });

/** A page drawn as often as wanted, with what was called on it. */
function page(file, name, props, modules, globals) {
  const view = component(file, { "@/lib/api/error-message": messages, "@/lib/format/money": money, ...modules }, globals);
  return () => view.render(() => drawn(view.exports[name](props)));
}

// --- the plans ----------------------------------------------------------------
const PLAN = (code, months, price_minor) => ({ code, months, price_minor, period: "X" });
const OPEN = { state: "ACTIVE", has_access: true, through_college: false, plan_code: "M1", current_period_end: "2999-01-01T00:00:00Z" };
const NONE = { state: "NONE", has_access: false, through_college: false, plan_code: null, current_period_end: null };
function plans({ owned = NONE, list = [PLAN("M3", 3, 90000), PLAN("M1", 1, 40000)], finish = async () => ({ next_step: "HOME" }), order, preview = () => {}, paying = false } = {}) {
  const log = [];
  const marks = [];
  const query = answered(owned);
  const show = page("features/student/onboarding/components/plans-step.tsx", "PlansStep", {
    onSubscribed: () => log.push("scoring"), onAccess: (state) => log.push(state.next_step), onBack: () => log.push("back"),
  }, {
    "@/features/student/subscription/plan-status": own("features/student/subscription/plan-status.ts"),
    "@/features/student/subscription/wait-for-plan": { waitForPlan: async () => true },
    "@/components/billing/kept-payment": { forgetPayment() {}, leaveToPay: (payment) => log.push(payment.url) },
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { id: "asha" }, isResolving: false }) },
    "next/navigation": { useRouter: () => ({ replace: (to) => log.push(to) }) },
    "../reveal-mark": { setRevealMark: (...mark) => marks.push(mark) },
    "../use-student-access": { useStudentHasAccess: () => ({ subscription: query }) },
    "./plan-codes": { CodeRow: "CodeRow", PlanCodes: "PlanCodes", usePlanCodes: () => ({ held: () => false }) },
    "@/store/api/payment.api": { isCompleteWithoutPayment: () => false, isStubPaymentUrl: (url) => url === "stub" },
    "@/store/student": {
      useGetStudentProfileQuery: () => answered({ fullName: "Asha Rao" }), useGetCandidatePlansQuery: () => answered(list),
      usePreviewCandidateDiscountMutation: () => [(asked) => ({ unwrap: async () => preview(asked) })], useCheckoutCandidateSubscriptionMutation: () => [() => ({ unwrap: async () => order }), { isLoading: paying }],
    },
    "@/store/student/onboarding.api": { useFinishOnboardingMutation: () => [() => { log.push("finish"); return { unwrap: finish }; }] },
  });
  return { log, marks, show, query };
}

test("the plans: shortest first, with the best monthly price marked", () => {
  const tree = plans().show();
  assert.match(says(tree), /Monthly ₹400 a month ₹400 3 months BEST VALUE ₹300 a month · 3 months up front ₹900/);
  assert.equal(find(tree, "StepHeader").props.title, "Almost there, Asha.");
  assert.match(says(find(tree, "PillButton")), /^Continue · ₹400/);
  assert.doesNotMatch(says(plans({ list: [PLAN("M1", 1, 40000)] }).show()), /BEST VALUE/, "nothing to compare it with");
  assert.match(says(plans({ list: [] }).show()), /No membership plans are available right now/);
});

test("with access the resume is sent to be scored once, and the scoring page is next", async () => {
  const { log, marks, show } = plans({ owned: OPEN });
  assert.match(says(show()), /You’re in\. Opening Home…/);
  show();
  await tick();
  show();
  await tick();
  assert.deepEqual(log, ["finish", "scoring"]);
  assert.deepEqual(plain(marks), [["asha", "waiting"]]);
});

test("the server's other answers after paying are followed, and a failure still opens Home", async () => {
  const review = plans({ owned: OPEN, finish: async () => ({ next_step: "REVIEW" }) });
  review.show();
  await tick();
  assert.deepEqual(review.log, ["finish", "REVIEW"]);
  const lost = plans({ owned: OPEN, finish: async () => { throw LOST; } });
  lost.show();
  await tick();
  assert.deepEqual(lost.log, ["finish", "/student"]);
});

test("a real gateway takes the payment on its own page", async () => {
  const { log, show } = plans({ order: { payment_id: "p1", amount_minor: 40000, list_amount_minor: 40000, currency: "INR", redirect_url: "https://bank.test/p1" } });
  find(show(), "PillButton").props.onClick();
  await tick();
  assert.deepEqual(log, ["https://bank.test/p1"]);
});

test("a code still being checked is checked for the plan chosen meanwhile", async () => {
  const waiting = [];
  const { show } = plans({ preview: ({ planCode }) => new Promise((answer) => waiting.push([planCode, answer])) });
  const discount = () => nodes(show()).find((node) => node.props?.id === "discount-code").props;
  discount().onChange("half");
  discount().onPress();
  nodes(show()).filter((node) => node.type === "input" && node.props.type === "radio")[1].props.onChange();
  show();
  assert.deepEqual(waiting.map(([plan]) => plan), ["M1", "M3"]);
  waiting[1][1]({ amount_minor: 45000, list_amount_minor: 90000, discount_minor: 45000 });
  await tick();
  waiting[0][1]({ amount_minor: 20000, list_amount_minor: 40000, discount_minor: 20000 });
  await tick();
  assert.match(says(find(show(), "PillButton")), /₹450/);
});

test("the plan cannot be changed while its payment is being opened", () => {
  const radios = (paying) => nodes(plans({ paying }).show()).filter((node) => node.type === "input" && node.props.type === "radio").map((node) => node.props.disabled);
  assert.deepEqual([radios(false), radios(true)], [[false, false], [true, true]]);
});

// --- the codes ----------------------------------------------------------------
function codes(claim = async () => {}) {
  const claimed = [];
  const view = component("features/student/onboarding/components/plan-codes.tsx", {
    "@/lib/api/error-message": messages,
    "@/store/student": { useClaimReferralMutation: () => [(code) => { claimed.push(code); return { unwrap: claim }; }, { isLoading: false }] },
  });
  const show = () => view.render(() => view.exports.usePlanCodes());
  return { claimed, show };
}

test("a friend's or a college code typed and not sent stops the payment, and says how to go on", async () => {
  const { claimed, show } = codes();
  assert.equal(show().held(), false);
  show().friend.type("abc12");
  show().college.type("iti9");
  assert.equal(show().held(), true);
  assert.equal(show().friend.error, "Press Add, or clear the box, to continue.");
  assert.equal(show().college.error, "Press Link, or clear the box, to continue.");
  await show().friend.add();
  show().college.link();
  assert.deepEqual(claimed, ["ABC12"]);
  assert.equal(show().friend.added, true);
  assert.equal(show().held(), false);
});

test("a refused friend's code says why, and how to go on without it", async () => {
  const { show } = codes(async () => { throw refuse(422, "something_new"); });
  show().friend.type("abc12");
  await show().friend.add();
  assert.ok(show().friend.error);
  show().held();
  assert.match(show().friend.error, /Clear the box to continue\.$/);
});

// --- a payment and what it opened ---------------------------------------------
test("a payment for a plan is done when that plan opens, not because a college seat had", async () => {
  const { waitForPlan } = own("features/student/subscription/wait-for-plan.ts",
    { "./plan-status": own("features/student/subscription/plan-status.ts") }, { setTimeout: (run) => run() });
  let reads = 0;
  assert.equal(await waitForPlan(async () => (++reads < 3 ? NONE : OPEN)), true);
  assert.equal(reads, 3);
  assert.equal(await waitForPlan(async () => ({ ...NONE, state: "COLLEGE_SEAT", has_access: true, through_college: true })), false);
});

test("the pretend payment can fail, and never pays twice", async () => {
  const sent = [];
  let read = false;
  const show = page("components/billing/simulated-payment-dialog.tsx", "SimulatedPaymentDialog", {
    paymentId: "12345678-9", amountMinor: 45000, membership: { listAmountMinor: 90000 }, onComplete: async () => read, onClose() {},
  }, {
    "@/hooks/use-popup-focus": { usePopupFocus() {} }, "@/hooks/use-scroll-lock": { useScrollLock() {} },
    "@/store/api/payment.api": { PLAN_NOT_READ: "Paid, and not open yet.", paymentFailureMessage: () => "The bank said no.",
      useSimulatePaymentMutation: () => [(args) => { sent.push(plain(args)); return { unwrap: async () => ({ status: args.outcome ?? "SUCCEEDED" }) }; }] },
  }, { setTimeout: (run) => { run(); return 1; }, clearTimeout() {} });
  assert.match(says(show()), /₹450 ₹900/);
  pressable(show(), "Simulate a failed payment").props.onClick();
  await tick();
  assert.match(says(show()), /Payment not completed The bank said no\. .*Back to plans/);
  assert.deepEqual(sent, [{ paymentId: "12345678-9", outcome: "FAILED" }]);
});

test("asked again and again, but never while the tab is hidden, and only so often", async () => {
  const timers = [];
  const doc = { hidden: false, addEventListener: (_name, run) => { doc.back = run; }, removeEventListener() {} };
  const view = component("hooks/use-asking.ts", {}, { document: doc, window: { setTimeout: (run, ms) => timers.push({ run, ms }), clearTimeout() {} } });
  const tries = [];
  const show = () => view.render(() => view.exports.useAsking({ active: true, most: 2, wait: (n) => 100 * (n + 1), ask: async (n) => { tries.push(n); throw new Error("lost"); } }));
  show();
  doc.hidden = true;
  timers.at(-1).run();
  assert.deepEqual(tries, []);
  doc.hidden = false;
  doc.back();
  await tick();
  assert.deepEqual(tries, [0], "coming back asks at once");
  show();
  timers.at(-1).run();
  await tick();
  assert.equal(show().asked, 2, "a failed one counts too");
  assert.deepEqual(timers.map(({ ms }) => ms), [100, 200]);
});

// --- the wait for the first score ----------------------------------------------
function scoring(answers) {
  const log = [];
  let asking;
  let asked = 0;
  const show = page("features/student/onboarding/components/scoring-step.tsx", "ScoringStep",
    { onReady: () => log.push("ready"), onContinueWithoutScore: () => log.push("home") }, {
      "next/navigation": { useRouter: () => ({ push: (to) => log.push(to) }) },
      "@/features/student/score/missing-score": missing,
      "@/hooks/use-asking": { useAsking: (options) => { asking = options; return { asked, startAgain: () => { asked = 0; } }; } },
      "@/store/student": { studentApi: { endpoints: { getStudentScore: { useLazyQuery: () => [() => ({ unwrap: async () => {
        const next = answers.shift();
        if (next?.status && next.value === undefined && next.status !== "PENDING" && next.status !== "NOT_REQUESTED") throw next;
        return next;
      } })] } } } },
    }, { window: { setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {} } });
  return { log, show, async ask(times = 1) { for (; times > 0; times--) { show(); await asking.ask(asked); asked += 1; } return show(); }, active: () => { show(); return asking.active; } };
}

test("the score is waited for, and shown when it is there", async () => {
  const step = scoring([{ status: "PENDING", value: null }, LOST, { status: "READY", value: 812 }]);
  assert.match(says(await step.ask(2)), /WORKING Reading your resume.*Continue without Bharatpath Score/);
  await step.ask();
  assert.deepEqual(step.log, ["ready"]);
  assert.equal(step.active(), false);
});

test("a score that takes long, one that failed and an ended plan each say so and lead on", async () => {
  const late = scoring(Array(12).fill({ status: "PENDING", value: null }));
  const waited = await late.ask(12);
  assert.match(says(waited), /NOT READY Your Bharatpath Score is not ready yet Your resume is saved and confirmed/);
  pressable(waited, "Check again").props.onClick();
  assert.match(says(late.show()), /WORKING/);

  const failed = await scoring([{ status: "NOT_REQUESTED", value: null }]).ask();
  assert.ok(says(failed).includes(`Your resume was not scored ${missing.SCORE_FAILED}`));
  assert.equal(nodes(failed).filter((node) => node.type === "PillButton").length, 1, "only one way on");

  const ended = scoring([ENDED]);
  pressable(await ended.ask(), "See membership plans").props.onClick();
  assert.deepEqual(ended.log, ["/student/subscription"]);
});

// --- the first showing -----------------------------------------------------------
const SCALE = { lowest: 700, highest: 990, bands: [
  { band: "ENTRY", lowest: 700, highest: 769 }, { band: "DEVELOPING", lowest: 770, highest: 819 },
  { band: "SOLID", lowest: 820, highest: 864 }, { band: "STRONG", lowest: 865, highest: 990 },
] };
const formatters = own("features/student/formatters.ts", { "@/lib/format/money": money });
function reveal(score) {
  const marks = [];
  const show = page("features/student/onboarding/components/first-score-step.tsx", "FirstScoreStep", { onContinue() {}, onShare() {} }, {
    "@/features/student/formatters": formatters,
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { id: "asha" } }) },
    "@/store/student": { useGetStudentScoreQuery: () => answered(score), useGetStudentScoreScaleQuery: () => answered(SCALE) },
    "../reveal-mark": { setRevealMark: (...mark) => marks.push(mark) },
  }, { window: { matchMedia: () => ({ matches: true }), setInterval() {}, clearInterval() {} } });
  return { marks, tree: show() };
}

test("the first showing: the number, the band and nothing that explains it", () => {
  const { marks, tree } = reveal({ status: "READY", value: 830, band: "SOLID" });
  const text = says(tree);
  assert.match(text, /830 out of 1000.* OUT OF 1000 Solid BAND 3 OF 4 Employers filter by band/);
  assert.doesNotMatch(text, /990|to reach|more points|next band/i);
  assert.ok(nodes(tree).some((node) => node.props?.["aria-label"] === "Share your Bharatpath Card"));
  assert.deepEqual(plain(marks), [["asha", "seen"]]);
});

test("the first showing without a score makes none up", () => {
  const { marks, tree } = reveal({ status: "PENDING", value: null });
  assert.match(says(tree), /Not scored yet - NOT SCORED YET .*Nothing is shown here until there is a real one\./);
  assert.doesNotMatch(says(tree), /\d{3}|BAND/);
  assert.ok(!nodes(tree).some((node) => node.props?.["aria-label"] === "Share your Bharatpath Card"));
  assert.deepEqual(marks, []);
});

// --- can we message you? ----------------------------------------------------------
const policy = own("features/student/privacy/policy-content.ts");
function question(save = async () => {}) {
  const log = [];
  const show = page("features/student/onboarding/components/notifications-step.tsx", "NotificationsStep", { onDone: () => log.push("home") }, {
    "@/features/student/privacy/policy-content": policy,
    "@/lib/feedback/success-feedback": { showErrorFeedback: (text) => log.push(text) },
    "@/store/api/notification-api": { useUpdateNotificationPreferencesMutation: () => [(body) => { log.push(plain(body)); return { unwrap: save }; }, { isLoading: false }] },
  }, { Intl });
  return { log, show, tick: () => find(show(), "input").props.onChange({ target: { checked: true } }) };
}

test("offers are an empty box, and Continue without it is not a yes", async () => {
  const { log, show } = question();
  assert.equal(find(show(), "input").props.checked, false);
  assert.ok(says(show()).includes(`Also send me job suggestions, reminders and offers ${policy.OFFERS_CONSENT} You can turn this off any time in your Profile, under Privacy Policy.`));
  pressable(show(), "Continue").props.onClick();
  await tick();
  assert.deepEqual(log, ["home"]);
});

test("a ticked box is saved by Continue only, with the words' own version", async () => {
  const yes = question();
  yes.tick();
  pressable(yes.show(), "Not now").props.onClick();
  assert.deepEqual(yes.log, ["home"], "Not now sends nothing, whatever is ticked");
  pressable(yes.show(), "Continue").props.onClick();
  await tick();
  const { options } = yes.log[1];
  assert.equal(options.marketing, true);
  assert.equal(options.consent_version, "jobs-v2");
  assert.ok(options.timezone);
});

test("a yes that could not be saved is said, and holds nothing else up", async () => {
  const lost = question(async () => { throw LOST; });
  lost.tick();
  pressable(lost.show(), "Continue").props.onClick();
  await tick();
  assert.match(lost.log[1], /We could not save your choice about offers/);
  assert.equal(lost.log[2], "home");
});

// --- the card to share --------------------------------------------------------------
const picture = own("features/student/score/share-picture.ts", { "@/features/student/formatters": formatters });
/** Everything the card draws, in order: the words with where they stand, and the pictures. */
function drawing(cardWords, logo = null, art = null) {
  const texts = new Map(), images = [];
  picture.drawCard({
    clearRect() {}, fillRect() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {}, createLinearGradient: () => ({ addColorStop() {} }),
    drawImage: (image, ...where) => images.push([image, ...where]), fillText: (text, x, y) => texts.set(text, y), measureText: (text) => ({ width: text.length * 20 }),
  }, cardWords, logo, art);
  return { texts, images };
}
const draw = (cardWords) => [...drawing(cardWords).texts.keys()].join(" ");

test("the image, caption and accessible description always include the score and band", () => {
  const card = { exact: 830, band: "Solid", details: "Asha Rao · Machinist · Pune", date: "DEC 2026" };
  for (const text of [draw(card), picture.cardCaption(card), picture.cardInWords(card)]) {
    assert.match(text, /830.*1000|1000.*830/);
    assert.match(text, /Solid/);
  }
  assert.match(draw(card), /SCORED FROM MY RESUME · DEC 2026/);
});

test("a long name is shortened on the card, not drawn past its edge", () => {
  const long = Array(40).fill("Venkatanarasimha").join(" ");
  assert.match(draw({ exact: 830, band: "Solid", details: long, date: "DEC 2026" }), /…/);
});

test("the score and band stand at the foot of the card, over a picture that fills it", () => {
  const card = { exact: 830, band: "Solid", details: "Asha Rao · Machinist · Pune", date: "DEC 2026" };
  const { texts: at, images } = drawing(card, "logo", "art");
  const { width, height } = picture.CARD;
  assert.ok(at.get("830") > height * 0.6, `the number is at ${at.get("830")}`);
  assert.ok(at.get("Solid") > at.get("830") && at.get("Solid") < at.get(card.details));
  assert.deepEqual(images[0], ["art", 0, 0, width, height]);
  assert.equal(images[1][0], "logo", "the picture is behind the logo");
  // Without its picture it is still a card.
  assert.equal(drawing(card).images.length, 0);
  const art = fs.readFileSync(new URL(`../public${picture.CARD_ART}`, import.meta.url), "utf8");
  assert.match(art, new RegExp(`width="${width}" height="${height}"`), "a browser will not draw a picture with no size of its own");
});

function sharePage({ score = { status: "READY", value: 830, band: "SOLID" }, files = true } = {}) {
  const went = [];
  const show = page("features/student/score/share-card.tsx", "ShareCard", {score}, {
    "next/navigation": { useRouter: () => ({ replace: (to) => went.push(to) }) },
    "@/features/student/formatters": formatters,
    "./share-picture": { ...picture, loadCardFonts: async () => {} },
    "@/store/student": {
      useGetStudentProfileQuery: () => answered({ fullName: "Asha Rao", city: "Pune" }),
      useGetResumeVersionsQuery: () => answered([{ resumeVersionId: "v1", current: true, confirmedAt: "2026-12-20T00:00:00Z" }]),
      useGetResumeVersionQuery: () => answered({ structuredResume: { education: [{ field_of_study: "Machinist" }], location: "" } }),
    },
  }, { navigator: { share: files ? () => {} : undefined, canShare: () => files }, File: class {}, Image: class { decode() { return Promise.resolve(); } } });
  return { show, went };
}

test("the card page: the exact score on first render, and a way to share on every browser", () => {
  const { show } = sharePage();
  assert.match(find(show(), "canvas").props["aria-label"], /Solid\. Asha Rao · Machinist · Pune\. Scored from my resume, DEC 2026/);
  assert.equal(nodes(show()).some((node) => node.props?.role === "switch"), false);
  assert.match(find(show(), "canvas").props["aria-label"], /830 \/ 1000/);
  assert.ok(pressable(show(), "Share"));
  const without = sharePage({ files: false }).show();
  assert.ok(pressable(without, "Download picture"));
  assert.ok(pressable(without, "Copy text"));
});

test("with no score there is no card", () => {
  const { show, went } = sharePage({ score: { status: "PENDING", value: null } });
  assert.equal(find(show(), "canvas"), undefined);
  assert.deepEqual(went, [], "a pending score stays on the current route");
});

// --- Home ----------------------------------------------------------------------------
function home({ state, noScore, kept = null, finish = async () => ({}) }) {
  const log = [];
  let mark = kept;
  let polling;
  const view = component("features/student/home/use-home-setup.ts", {
    "next/navigation": { useRouter: () => ({ push: (to) => log.push(to) }) },
    "@/features/student/onboarding/reveal-mark": { getRevealMark: () => mark, setRevealMark: (_user, next) => { mark = next; } },
    "@/features/student/score/use-pending-score": { usePendingScore: (pending) => { polling = pending; } },
    "@/store/student/onboarding.api": { useGetOnboardingStateQuery: () => answered(state), useFinishOnboardingMutation: () => [() => { log.push("finish"); return { unwrap: finish }; }] },
  });
  const show = () => view.render(() => view.exports.useHomeSetup({ userId: "asha", noScore, scorePage: noScore?.href ?? "/student/score", refreshScore() {} }));
  return { log, show, mark: () => mark, polling: () => polling };
}
const PENDING = missing.missingScore("PENDING");

test("Home sends an approved resume to be scored once, and only when it is due", async () => {
  const due = home({ state: { score_due: true }, noScore: undefined });
  due.show();
  due.show();
  await tick();
  due.show();
  assert.deepEqual(due.log, ["finish"]);
  assert.equal(due.mark(), "waiting");
  const not = home({ state: { score_due: false }, noScore: null });
  not.show();
  assert.deepEqual(not.log, []);
});

test("Home asks for a pending score, and for no other", () => {
  for (const [noScore, asks] of [[PENDING, true], [missing.missingScore("NOT_REQUESTED"), false], [null, false], [undefined, false]]) {
    const setup = home({ noScore });
    setup.show();
    assert.equal(setup.polling(), asks);
  }
});

test("a first score opens its showing once, and any other the score page", () => {
  const press = (options) => { const setup = home(options); setup.show(); setup.show().pressScore(); return setup.log.at(-1); };
  assert.equal(press({ noScore: null, kept: "waiting" }), "/signup/student?step=score");
  assert.equal(press({ noScore: null, kept: "seen" }), "/student/score");
  assert.equal(press({ noScore: null }), "/student/score", "an account that had one before this browser");
  assert.equal(press({ noScore: PENDING }), "/student/score");
  assert.equal(press({ noScore: missing.missingScore(null, ENDED), kept: "waiting" }), "/student/subscription");
});

test("a failed answer decides nothing about the first showing", () => {
  const setup = home({ noScore: missing.missingScore(null, LOST) });
  setup.show();
  assert.equal(setup.mark(), null);
});

function profileCard(state) {
  return page("features/student/home/complete-profile-card.tsx", "CompleteProfileCard", { state }, {
    "@/lib/format/labels": own("lib/format/labels.ts"),
    "@/lib/career/profile-field-href": own("lib/career/profile-field-href.ts"),
  })();
}
const FIELDS = [{ key: "phone", label: "Mobile number" }, { key: "gender", label: "Gender" }];

test("the profile card says what is left, and leads to it", () => {
  const link = (tree) => nodes(tree).find((node) => node.props?.href).props.href;
  const waiting = profileCard({ resume_state: "WAITING", profile_percent: 0, missing_fields: [] });
  assert.match(says(waiting), /Your resume is waiting for you Check what it says, and your Bharatpath Score starts from it\. Check your resume/);
  assert.match(says(profileCard({ resume_state: "NONE", profile_percent: 0, missing_fields: [] })), /Your resume is missing .* Add your resume/);
  assert.match(link(waiting), /^\/signup\/student/);

  const two = profileCard({ resume_state: "SAVED", profile_percent: 80, missing_fields: FIELDS });
  assert.match(says(two), /Complete your profile 2 details left 80% .*Finish profile .*Not part of your Bharatpath Score\./);
  assert.equal(link(two), "/student/profile?field=phone");
  assert.equal(nodes(two).find((node) => node.props?.role === "progressbar").props["aria-valuenow"], 80);
  assert.match(says(profileCard({ resume_state: "SAVED", profile_percent: 90, missing_fields: [FIELDS[0]] })), /1 detail left/);
});

test("no profile card while nothing is known, and none when nothing is left", () => {
  assert.equal(profileCard(undefined), null);
  assert.equal(profileCard({ resume_state: "SAVED", profile_percent: 100, missing_fields: [] }), null);
});

test("Home: jobs for the profile come first and similar jobs last", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../features/student/home/student-home.tsx", import.meta.url), "utf8");
  const order = ["<StudentStreakCard", "<CompleteProfileCard", "<MatchingProfileJobs", "<SimilarToAppliedJobs"].map((name) => source.indexOf(name));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order[0] > 0);
});

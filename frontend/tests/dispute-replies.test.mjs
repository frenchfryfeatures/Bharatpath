// "We have answered your dispute. Open it to read our reply." opens Support,
// so Support shows the dispute and the reply (2026-12-24). The app says the
// same words in the same place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const formatters = component("features/student/formatters.ts", {}).exports;
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const WAITING = "We are looking into it. We will tell you when we have an answer.";

const waiting = {
  id: "1", kind: "PAYMENT", source: "RAISED", application_id: null, description: "I was charged twice.\nPlease check.",
  state: "OPEN", resolution: null, created_at: "2026-12-12T06:00:00Z", resolved_at: null,
};
const answered = { ...waiting, state: "RESOLVED", resolution: "You were charged once.\nThe second one was never taken.", resolved_at: "2026-12-14T06:00:00Z" };

/** The part of the page about disputes, on a server that answers `answer`. */
function part(answer) {
  const asked = {};
  const view = component("features/student/support/your-disputes.tsx", {
    "@/lib/api/error-message": messages,
    "@/features/student/formatters": formatters,
    "@/store/student/support.api": { useGetMyDisputesQuery: (_, options) => { Object.assign(asked, options); return answer; } },
  });
  const tree = view.render(() => drawn(view.exports.YourDisputes()));
  return { asked, tree, text: words(tree) };
}
const shown = (...disputes) => part({ data: disputes, currentData: disputes }).text;
/** The words are there, in this order. */
const reads = (text, ...expected) => expected.reduce((from, words) => {
  const at = text.indexOf(words, from);
  assert.ok(at >= 0, `"${words}" is not there, or not in its place: ${text}`);
  return at + words.length;
}, 0);

test("an answered dispute shows what they said and our reply in full, each with its day", () => {
  for (const state of ["RESOLVED", "REJECTED"]) {
    const text = shown({ ...answered, state });
    reads(text, "Your disputes", "About a payment", "12 Dec 2026", answered.description, "Our reply", "14 Dec 2026", answered.resolution);
    assert.ok(!text.includes(WAITING), text);
  }
});

test("one we have not answered yet says so", () => {
  for (const state of ["OPEN", "IN_REVIEW"]) {
    const text = shown({ ...waiting, state });
    reads(text, "About a payment", "12 Dec 2026", waiting.description, WAITING);
    assert.ok(!text.includes("Our reply"), text);
  }
});

test("a hire they disputed is told to them, not about them", () => {
  const text = shown({ ...waiting, kind: "HIRE", source: "HIRE_DISPUTE", application_id: "a1", description: "The candidate says this hire did not happen." });
  reads(text, "About a hire", "You told us this hire did not happen.");
  assert.ok(!text.includes("The candidate says"), text);
});

test("each kind says what it is about", () => {
  for (const [kind, title] of [["HIRE", "About a hire"], ["PAYMENT", "About a payment"], ["ACCOUNT", "About your account"], ["OTHER", "Something else"]])
    reads(shown({ ...waiting, kind }), title);
});

test("a student with no disputes sees nothing of it, and neither does one still waiting for the page", () => {
  assert.equal(shown(), "");
  assert.equal(part({ isLoading: true }).text, "");
});

test("a failure is said, and can be tried again", () => {
  let tries = 0;
  const { tree } = part({ error: LOST, isError: true, refetch() { tries++; } });
  assert.equal(tree.type, "StudentErrorState");
  assert.equal(tree.props.message, "We could not load your disputes.");
  tree.props.onRetry();
  assert.equal(tries, 1);
});

test("a dropped connection leaves the reply on screen", () => {
  reads(part({ data: [answered], currentData: [answered], error: LOST, isError: true }).text, "Our reply", answered.resolution);
});

test("a reply that has just come is there: asked for on every visit, and again while Support is open", () => {
  const { asked } = part({});
  assert.equal(asked.refetchOnMountOrArgChange, true);
  assert.ok(asked.pollingInterval > 0);
});

test("Support has them above the messages, which are asked for on their own", () => {
  const threads = { data: { items: [{ id: "t1", subject: "Help with a payment", state: "OPEN", last_message_at: "2026-12-12T06:00:00Z" }] } };
  const page = component("features/student/support/support-page.tsx", {
    "next/navigation": { useRouter: () => ({}), usePathname: () => "/student/support", useSearchParams: () => new URLSearchParams() },
    "@/lib/api/error-message": messages,
    "@/features/student/formatters": formatters,
    "@/store/student/support.api": { useGetSupportThreadsQuery: () => threads },
  });
  const all = nodes(page.render(() => page.exports.StudentSupportPage()));
  const disputes = all.findIndex((node) => node.type === "YourDisputes");
  const message = all.findIndex((node) => node.type === "li" && words(node).includes("Help with a payment"));
  assert.ok(disputes >= 0 && disputes < message, [disputes, message].join());
});

test("they are read from the student's own disputes", () => {
  let asked;
  component("store/student/support.api.ts", {
    "@/store/api/base-api": { baseApi: { injectEndpoints({ endpoints }) { asked = endpoints({ query: (it) => it, mutation: (it) => it }); return {}; } } },
  });
  assert.equal(asked.getMyDisputes?.query(), "/disputes");
});

test("staff are told who reads the words they write when they close a dispute", async () => {
  const { readFileSync } = await import("node:fs");
  const drawer = readFileSync(new URL("../features/admin/disputes/components/dispute-drawer.tsx", import.meta.url), "utf8");
  assert.match(drawer, /Reply to the person who raised this\s*<\/span>/); // the label stays while they type; a hint does not
  assert.match(drawer, /placeholder="They read these words\. Do not write a note for the team here\."/);
  assert.doesNotMatch(drawer, /Resolution note|both parties/);
});

// Support has the ticket's number and "My issue is solved", as the app does
// (2026-12-24). The words are the app's: `mobile-app/screens/support`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const formatters = component("features/student/formatters.ts", {}).exports;
const TICKET = {
  id: "t1", ticket_number: 42, reference: "BP-000042", subject: "Help with a payment", topic: "PAYMENT", state: "ANSWERED", unread: false,
  created_at: "2026-12-12T06:00:00Z", last_message_at: "2026-12-13T06:00:00Z", closed_at: null,
  messages: [
    { id: "m1", author: "USER", body: "I was charged twice.", created_at: "2026-12-12T06:00:00Z" },
    { id: "m2", author: "SUPPORT", body: "We are looking.", created_at: "2026-12-13T06:00:00Z" },
  ],
  history: [{ kind: "CREATED", by: "YOU", at: "2026-12-12T06:00:00Z" }],
};
const CLOSED = {
  ...TICKET, state: "CLOSED", closed_at: "2026-12-16T06:00:00Z",
  history: [
    ...TICKET.history, { kind: "CLOSED", by: "SUPPORT", at: "2026-12-14T06:00:00Z" },
    { kind: "REOPENED", by: "YOU", at: "2026-12-15T06:00:00Z" }, { kind: "CLOSED", by: "YOU", at: "2026-12-16T06:00:00Z" },
  ],
};

/** Support on a server that answers `answer` to a ticket being closed. */
function support({ thread = TICKET, answer, url = "" } = {}) {
  const said = [];
  const closed = [];
  const page = component("features/student/support/support-page.tsx", {
    "next/navigation": { useRouter: () => ({ replace() {} }), usePathname: () => "/student/support", useSearchParams: () => new URLSearchParams(url) },
    "@/lib/api/error-message": messages,
    "@/features/student/formatters": formatters,
    "@/lib/feedback/success-feedback": { showSuccessFeedback: (text) => said.push(text) },
    "@/store/student/support.api": {
      useGetSupportThreadsQuery: () => ({ data: { items: [thread], unread_count: 0 } }),
      useGetSupportThreadQuery: () => ({ data: thread, refetch() {} }),
      usePostSupportMessageMutation: () => [() => {}, { isLoading: false }],
      useStartSupportThreadMutation: () => [() => ({ unwrap: async () => TICKET }), { isLoading: false }],
      useCloseSupportThreadMutation: () => [(id) => { closed.push(id); return { unwrap: async () => { if (answer) throw answer; return CLOSED; } }; }, { isLoading: false }],
    },
  });
  const draw = (name, props) => page.render(() => drawn(page.inside(name)(props)));
  return { said, closed, page, open: () => draw("Conversation", { id: "t1", onBack() {} }) };
}
const text = (tree) => words(tree).replace(/\s+/g, " ");
const named = (tree, label) => nodes(tree).find((node) => ["button", "PillButton"].includes(node.type) && words(node).includes(label));
const question = (tree) => nodes(tree).find((node) => node.type === "ConfirmModal" && node.props.open);

test("every ticket in the list has its number, and the page says what it is for", () => {
  const { page } = support();
  const seen = text(page.render(() => drawn(page.exports.StudentSupportPage())));
  assert.match(seen, /BP-000042/);
  assert.match(seen, /Quote your ticket number if you contact us another way\./);
});

test("an open ticket has its number at the top, where it can be selected and copied", () => {
  const top = nodes(support().open()).find((node) => node.type === "header");
  assert.match(text(top), /Ticket BP-000042/);
});

test("when it was opened, closed and opened again is told in its place among the messages", () => {
  const seen = text(support({ thread: CLOSED }).open());
  const order = ["Ticket BP-000042 opened", "I was charged twice.", "We are looking.", "Support closed this ticket", "You reopened this ticket", "You marked this ticket solved"];
  const at = order.map((line) => seen.indexOf(line));
  assert.ok(at.every((place, n) => place >= 0 && (n === 0 || place > at[n - 1])), [at.join(), seen].join(" "));
});

test("My issue is solved asks first, then closes the ticket", async () => {
  const { open, closed, said } = support();
  assert.equal(question(open()), undefined);
  named(open(), "My issue is solved").props.onClick();
  const asked = question(open());
  assert.equal(asked.props.title, "Mark this ticket solved?");
  assert.equal(asked.props.description, "It will move to Closed. If you write again, it reopens.");
  assert.equal(asked.props.confirmLabel, "Mark solved");
  assert.equal(asked.props.cancelLabel, "Not yet");
  assert.deepEqual(closed, []);
  asked.props.onConfirm();
  await tick();
  assert.deepEqual(closed, ["t1"]);
  assert.deepEqual(said, ["Ticket closed. Glad we could help."]);
  assert.equal(question(open()), undefined);
});

test("Not yet leaves the ticket open", () => {
  const { open, closed } = support();
  named(open(), "My issue is solved").props.onClick();
  question(open()).props.onClose();
  assert.equal(question(open()), undefined);
  assert.deepEqual(closed, []);
});

test("a ticket that could not be closed says why, and one closed already says that", async () => {
  for (const [answer, reason] of [
    [{ status: 500, data: {} }, /Something went wrong on our end\. Please try again\./],
    [new Error("lost"), /We could not close this ticket\. Please try again\./],
    [{ status: 409, data: { status: 409, code: "support_thread_already_closed" } }, /This ticket is already closed\./],
  ]) {
    const { open, said } = support({ answer });
    named(open(), "My issue is solved").props.onClick();
    question(open()).props.onConfirm();
    await tick();
    assert.match(text(open()), reason);
    assert.deepEqual(said, []);
  }
});

test("a closed ticket has no such button, and says that writing reopens it", () => {
  const tree = support({ thread: CLOSED }).open();
  assert.equal(named(tree, "My issue is solved"), undefined);
  assert.match(text(tree), /This ticket is closed\. Writing again reopens it\./);
});

test("someone who writes to us is told their ticket's number", async () => {
  const { page, said } = support();
  const draw = () => page.render(() => drawn(page.inside("NewConversation")({ initialTopic: "PAYMENT", onCancel() {}, onStarted() {} })));
  nodes(draw()).find((node) => node.type === "textarea").props.onChange({ target: { value: "I was charged twice." } });
  nodes(draw()).find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  await tick();
  assert.deepEqual(said, ["Ticket BP-000042 raised. We'll reply here."]);
});

test("closing is asked of the ticket itself, and Support is read again after it", () => {
  let asked;
  component("store/student/support.api.ts", {
    "@/store/api/base-api": { baseApi: { injectEndpoints({ endpoints }) { asked = endpoints({ query: (it) => it, mutation: (it) => it }); return {}; } } },
  });
  assert.deepEqual({ ...asked.closeSupportThread?.query("t1") }, { url: "/candidate/support/threads/t1/close", method: "POST" });
  assert.deepEqual([...asked.closeSupportThread.invalidatesTags], ["Support"]);
});

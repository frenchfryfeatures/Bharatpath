// Where a student's notifications lead, and what a refused data request says
// (the website and the app compared, 2026-12-24).
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const { notificationHref } = component("store/api/notification-api.ts", {
  "@reduxjs/toolkit/query/react": { fetchBaseQuery() {}, createApi: () => ({}) },
  "@/features/student/support/links": component("features/student/support/links.ts", {}).exports,
}).exports;

/** A student's list with one unread notification, on a site that answers a click with `recorded`. */
function inbox(templateCode, kind, recorded) {
  const opened = [], sent = [], shown = [];
  const item = { id: "n1", templateCode, destination: { kind }, title: "", timestamp: "2026-12-12T06:00:00Z", read: false };
  const view = component("features/notifications/use-notification-inbox.ts", {
    "next/navigation": { usePathname: () => "/student", useRouter: () => ({ push: (href) => opened.push(href) }) },
    "@/store/api/notification-api": {
      notificationHref,
      useGetNotificationsQuery: () => ({ data: { notifications: [item], unreadCount: 1, nextCursor: null } }),
      useLazyGetNotificationsQuery: () => [],
      useEngageNoticeMutation: () => [({ id, action }) => { sent.push(`${id} ${action}`); return { unwrap: () => recorded }; }],
      useReadThroughMutation: () => [],
    },
    "@/store/hooks": { useAppDispatch: () => () => {} },
    "@/lib/feedback/success-feedback": new Proxy({}, { get: () => (text) => shown.push(text) }),
    "./dismissed": { useDismissedNotifications: () => new Set() },
  }, { console: { error() {} } });
  const draw = () => view.render(() => view.exports.useNotificationInbox(10));
  return { opened, sent, shown, first: () => draw().notifications[0], click: () => { const list = draw(); return list.open(list.notifications[0]); } };
}

test("a click opens the page at once, before it is recorded", () => {
  const list = inbox("IN_APP_EXPORT_READY", "PRIVACY", new Promise(() => {}));
  void list.click();
  assert.deepEqual(list.opened, ["/student/profile/privacy-policy#your-data"]);
  assert.deepEqual(list.sent, ["n1 OPEN"]);
});

test("a click that could not be recorded opens the page too, and says nothing", async () => {
  const list = inbox("IN_APP_PROFILE_UNDER_REVIEW", "SUPPORT", Promise.reject(new Error("offline")));
  await list.click();
  assert.deepEqual(list.opened, ["/student/support?new=PROFILE_REVIEW"]);
  assert.deepEqual(list.shown, []);
  assert.equal(list.first().read, false);
});

/** The student's data requests, on a server that refuses whatever is asked with `code`. */
function dataRights(code, modules = {}) {
  const requests = {
    data: { items: [{ id: "1", type: "EXPORT", state: "COMPLETED", download_available: true }, { id: "2", type: "DELETE", state: "RECEIVED" }] },
    loads: 0, refetch() { this.loads++; },
  };
  const ask = () => [() => ({ unwrap: () => Promise.reject({ status: 409, data: { status: 409, code, title: "Resource state conflict" } }) }), { isLoading: false }];
  const view = component("features/student/privacy/data-rights.tsx", {
    "@/lib/api/error-message": messages,
    "@/lib/hooks/use-scroll-to-hash": { useScrollToHash() {} },
    "@/features/student/formatters": { formatDate: String, formatDateTime: String },
    "@/store/api/privacy-api": {
      useGetPrivacyRequestsQuery: () => requests, useRequestPrivacyExportMutation: ask, useRequestPrivacyDeletionMutation: ask,
      useWithdrawPrivacyRequestMutation: ask, useGetPrivacyDownloadMutation: ask,
    },
    ...modules,
  });
  const draw = () => nodes(view.render(() => drawn(view.exports.DataRights())));
  const press = async (name, from = draw()) => { from.find((node) => node.props.onClick && words(node).trim() === name).props.onClick(); await tick(); };
  return { requests, draw, press, dialog: () => draw().find((node) => node.type === "Modal"), said: () => draw().find((node) => node.type === "StudentErrorState")?.props.message };
}

for (const [asked, code, says] of [
  ["Request export", "dsr_request_already_open", "You already have a request open. See it below."],
  ["Withdraw deletion request", "dsr_request_not_withdrawable", "This request can no longer be withdrawn."],
  ["Download export", "dsr_export_expired", "This copy is no longer available. Ask for a new one."],
]) {
  test(`${asked}: a refusal is explained, and the requests are loaded again`, async () => {
    const page = dataRights(code);
    await page.press(asked);
    assert.equal(page.said(), says);
    assert.equal(page.requests.loads, 1);
  });
}

test("a deletion that was withdrawn is not called declined, and has no date to come", () => {
  const page = dataRights("");
  const withdrawn = { id: "2", type: "DELETE", state: "REJECTED", erasable_at: "2026-12-25T06:00:00Z" };
  page.requests.data.items = [withdrawn];
  assert.match(words(page.draw()[0]), /Withdrawn/);
  assert.doesNotMatch(words(page.draw()[0]), /Declined|Earliest erasure/);
  page.requests.data.items = [{ ...withdrawn, state: "RECEIVED" }];
  assert.match(words(page.draw()[0]), /Earliest erasure/);
});

test("data requests that did not load are said in the app's words", () => {
  const page = dataRights("");
  Object.assign(page.requests, { data: undefined, error: { status: 500, data: {} } });
  assert.equal(page.draw().find((node) => node.type === "StudentErrorState").props.fallback, "We could not load your requests.");
});

test("asking twice for a deletion shows the first request, not the question in front of it", async () => {
  const ask = async (code) => {
    const page = dataRights(code);
    await page.press("Request deletion");
    assert.equal(page.dialog().props.open, true);
    await page.press("Request deletion", nodes(page.dialog()));
    return page;
  };
  const page = await ask("dsr_request_already_open");
  assert.equal(page.dialog().props.open, false);
  assert.equal(page.said(), "You already have a request open. See it below.");
  assert.equal((await ask("anything_else")).dialog().props.open, true);
});

const privacyPage = () => {
  const view = component("features/student/privacy/privacy-policy.tsx", {
    "@/lib/site": { CONTACT_EMAIL: "hello@bharatpath.com" },
    "./policy-content": component("features/student/privacy/policy-content.ts", { "@/lib/site": { CONTACT_EMAIL: "hello@bharatpath.com" } }).exports,
  });
  return view.render(() => view.exports.PrivacyPolicy());
};

test("\"Your data is ready\" shows the download, wherever it was opened from", () => {
  const scrolled = [];
  const address = component("lib/hooks/use-scroll-to-hash.ts", {}, {
    window: { location: { hash: "#your-data" }, requestAnimationFrame: (run) => run(), cancelAnimationFrame() {} },
    document: { getElementById: (id) => ({ scrollIntoView: () => scrolled.push(id) }) },
  });
  const page = dataRights("", { "@/lib/hooks/use-scroll-to-hash": address.exports });
  page.requests.isLoading = true;
  address.render(page.draw);
  assert.deepEqual(scrolled, [], "the page has its full height only once the requests are there");
  page.requests.isLoading = false;
  address.render(page.draw);
  assert.deepEqual(scrolled, ["your-data"]);
  const part = nodes(privacyPage()).find((node) => node.props.id === "your-data");
  assert.ok(nodes(part).some((node) => node.type === "DataRights"));
});

test("the privacy page offers the Terms beside the way to write to us", () => {
  const page = privacyPage();
  assert.match(words(page), /Contact us about privacy\s+Read the Terms of use/);
  assert.equal(words(nodes(page).find((node) => node.props.href === "/terms")), "Read the Terms of use");
});

// One yes for offers and reminders (client, 2026-12-23): one switch in the
// student's Privacy Policy, right before Your data, with its clause. The
// notification settings card is gone from all four portals; an employer keeps
// the daily summary. The app's side is mobile-app/tests/offers-consent.cjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const at = (path) => new URL("../" + path, import.meta.url);
const read = (path) => fs.readFileSync(at(path), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));
const policy = component("features/student/privacy/policy-content.ts", { "@/lib/site": { CONTACT_EMAIL: "hello@bharatpath.com" } }).exports;
const YES = { options: { marketing: true, consent_version: "jobs-v2", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } };
const saved = (options = {}) => ({ data: { push_enabled: true, email_enabled: true, options }, isError: false, refetch() {} });

/** One control on a server that answers `query`, and what it asked to be saved. */
function control(file, name, query, saving = {}, backendRole = "EMPLOYER_OWNER") {
  const asked = [];
  const view = component(file, {
    "./policy-content": policy,
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { backendRole } }) },
    "@/store/api/notification-api": {
      useGetNotificationPreferencesQuery: () => query,
      useUpdateNotificationPreferencesMutation: () => [(changes) => { asked.push(plain(changes)); }, { isLoading: false, isError: false, ...saving }],
    },
  });
  const tree = view.render(() => drawn(view.exports[name]()));
  return { asked, text: words(tree), all: nodes(tree) };
}
const offers = (...given) => {
  const page = control("features/student/privacy/offers-switch.tsx", "OffersSwitch", ...given);
  return { ...page, toggle: page.all.find((node) => node.props.role === "switch") };
};

test("the switch says what it is and shows the saved choice", () => {
  for (const [options, on] of [[{}, false], [{ marketing: true, consent_version: "jobs-v2" }, true], [{ marketing: false, consent_version: "jobs-v2" }, false]]) {
    const { toggle, text } = offers(saved(options));
    assert.equal(toggle.props["aria-checked"], on);
    assert.equal(toggle.props["aria-label"], policy.OFFERS_LABEL);
    assert.ok(text.includes(policy.OFFERS_LABEL) && text.includes(policy.OFFERS_CONSENT), text);
  }
});

test("one click says yes, and one click takes it back", () => {
  const off = offers(saved());
  off.toggle.props.onClick();
  assert.deepEqual(off.asked, [YES]);
  const on = offers(saved({ marketing: true, consent_version: "jobs-v2" }));
  on.toggle.props.onClick();
  assert.deepEqual(on.asked, [{ options: { marketing: false } }]);
});

test("a choice that could not be read is not shown as off", () => {
  let tries = 0;
  const { toggle, all } = offers({ data: undefined, isError: true, refetch() { tries++; } });
  assert.equal(toggle, undefined);
  all.find((node) => node.type === "button").props.onClick();
  assert.equal(tries, 1);
  assert.equal(offers({ data: undefined, isError: false }).toggle, undefined);
});

test("a choice that was not saved is said, and only then", () => {
  const wanted = (marketing) => ({ isError: true, originalArgs: { options: { marketing } } });
  assert.match(offers(saved(), wanted(true)).text, /could not be saved/i);
  assert.doesNotMatch(offers(saved()).text, /could not be saved/i);
  // Saved, and only the answer was lost: the choice is read again and is there.
  assert.doesNotMatch(offers(saved({ marketing: true }), wanted(true)).text, /could not be saved/i);
});

test("a keyboard stays on the switch while it saves", () => {
  // A disabled button loses the keyboard's place, at the end of a long page.
  const { toggle, asked } = offers(saved(), { isLoading: true });
  assert.ok(!toggle.props.disabled);
  assert.equal(toggle.props["aria-disabled"], true);
  toggle.props.onClick();
  assert.deepEqual(asked, [], "a second click waits for the first");
});

test("the switch moves at once, and moves back when it was not saved", async (t) => {
  const { configureStore } = await import("@reduxjs/toolkit");
  const query = await import("@reduxjs/toolkit/query/react");
  const { notificationApi: api } = component("store/api/notification-api.ts", {
    "@reduxjs/toolkit/query/react": query, "@/lib/auth/refresh-session": { getFreshToken: async () => "token" },
  }).exports;
  const server = { options: { digest: true }, refuses: false, held: null };
  t.mock.method(globalThis, "fetch", async (request) => {
    if (request.method === "PATCH") {
      await server.held;
      if (server.refuses) return Response.json({ code: "service_unavailable" }, { status: 503 });
      Object.assign(server.options, (await request.json()).options);
    }
    return Response.json({ push_enabled: true, email_enabled: true, options: server.options });
  });
  const store = configureStore({ reducer: { [api.reducerPath]: api.reducer }, middleware: (usual) => usual().concat(api.middleware) });
  const shown = () => plain(api.endpoints.getNotificationPreferences.select()(store.getState()).data.options);
  await store.dispatch(api.endpoints.getNotificationPreferences.initiate());
  const press = async () => {
    let answer;
    server.held = new Promise((done) => { answer = done; });
    const pressed = store.dispatch(api.endpoints.updateNotificationPreferences.initiate({ options: { marketing: true } }));
    await tick();
    const while_ = shown();
    answer();
    await pressed;
    await Promise.all(store.dispatch(api.util.getRunningQueriesThunk()));
    return { while_, after: shown() };
  };
  server.refuses = true;
  assert.deepEqual(await press(), { while_: { digest: true, marketing: true }, after: { digest: true } });
  server.refuses = false;
  assert.deepEqual(await press(), { while_: { digest: true, marketing: true }, after: { digest: true, marketing: true } });
});

test("the clause and its switch come right before Your data", () => {
  const view = component("features/student/privacy/privacy-policy.tsx", { "@/lib/site": { CONTACT_EMAIL: "hello@bharatpath.com" }, "./policy-content": policy });
  const tree = view.render(() => drawn(view.exports.PrivacyPolicy()));
  const order = nodes(tree);
  const place = (found) => order.findIndex(found);
  const clause = place((node) => node.type === "h2" && words(node) === "Notifications and offers");
  const toggle = place((node) => node.type === "OffersSwitch");
  const data = place((node) => node.type === "DataRights");
  assert.ok(clause > 0 && clause < toggle && toggle < data, [clause, toggle, data].join());
  assert.equal(order.slice(toggle, data).some((node) => ["h1", "h2", "a"].includes(node.type)), false, "nothing stands between them");
  assert.ok(words(tree).includes(policy.OFFERS_CLAUSE.text));
});

test("the public privacy page says it too", () => {
  const page = read("app/(marketing)/privacy/page.tsx");
  assert.match(page, /<h2>Notifications and offers<\/h2>/);
  assert.match(page, /at most two a day/);
  assert.match(page, /open Privacy Policy \(in Profile on the website, in the You tab of the app\)/);
  assert.ok(page.includes(`updated="${policy.PRIVACY_POLICY_UPDATED}"`), "both policies changed on the same day");
});

for (const portal of ["student", "employer", "college", "admin"]) {
  test(`${portal}: the notifications page is a list, not a settings page`, () => {
    const view = component("features/notifications/components/notifications-screen.tsx", {
      "../use-notification-inbox": { useNotificationInbox: () => ({ portal, notifications: [], unreadTotal: 0, nextCursor: null, isLoading: false, isError: false }) },
    });
    const page = nodes(view.render(() => drawn(view.exports.NotificationsScreen())));
    assert.equal(page.some((node) => node.type === "NotificationSettings"), false);
    // The one thing an employer chose there: it is off until they ask for it.
    assert.equal(page.some((node) => node.type === "DailySummary"), portal === "employer");
  });
}

test("an employer can still ask for the daily summary, and stop it", () => {
  const summary = (query) => control("features/notifications/components/daily-summary.tsx", "DailySummary", query);
  const box = (page) => page.all.find((node) => node.type === "input");
  const off = summary(saved());
  assert.match(off.text, /daily email summary/i);
  assert.equal(box(off).props.checked, false);
  box(off).props.onChange({ target: { checked: true } });
  assert.deepEqual(off.asked, [{ options: { digest: true } }]);
  const on = summary(saved({ digest: true }));
  assert.equal(box(on).props.checked, true);
  box(on).props.onChange({ target: { checked: false } });
  assert.deepEqual(on.asked, [{ options: { digest: false } }]);
});

test("only the owner is offered the summary: nobody else is sent it", () => {
  for (const role of ["EMPLOYER_RECRUITER", "EMPLOYER_VIEWER"])
    assert.equal(control("features/notifications/components/daily-summary.tsx", "DailySummary", saved(), {}, role).text, "", role);
});

test("the clause names every kind of message the yes covers, and what off stops", () => {
  for (const [where, text] of [["the policy", policy.OFFERS_CLAUSE.text], ["the public page", read("app/(marketing)/privacy/page.tsx")]])
    for (const kind of ["job suggestions", "career tips", "course and interview practice reminders", "offers", "your profile or streak", "Notifications list"])
      assert.ok(text.includes(kind), `${where}: ${kind}`);
});

test("staff are told the truth about who agreed", () => {
  const library = read("features/admin/automation-library.tsx");
  assert.doesNotMatch(library, /own opt-in/);
  assert.doesNotMatch(read("features/admin/communications.tsx"), /timing preferences/);
});

test("no page offers or mentions notification settings", () => {
  const files = ["app", "components", "features"].flatMap((dir) => fs.readdirSync(at(dir), { recursive: true }).map((name) => `${dir}/${name}`.replaceAll("\\", "/"))).filter((name) => /\.tsx?$/.test(name));
  assert.deepEqual(files.filter((file) => /notification settings|notifications and settings/i.test(read(file))), []);
});

test("the popup names what was turned on or off", () => {
  const { SUCCESS_MESSAGES } = component("store/success-messages.ts", {}).exports;
  const said = (options) => SUCCESS_MESSAGES.updateNotificationPreferences({ options });
  assert.equal(said({ marketing: true, consent_version: "jobs-v2" }), "Job suggestions, reminders and offers turned on.");
  assert.equal(said({ marketing: false }), "Job suggestions, reminders and offers turned off.");
  assert.equal(said({ digest: false }), "Daily email summary turned off.");
});

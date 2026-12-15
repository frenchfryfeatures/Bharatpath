import assert from "node:assert/strict";
import { test } from "node:test";

import {
  accessEventLabel,
  expiryFromDate,
  groupsHeld,
  inviteProblems,
  reasonChanges,
  reasonsAfterToggle,
  riskLabel,
  togglePermission,
  toggleReason,
} from "./access-admin.ts";

const catalogue = [
  { key: "candidates.leads", requires: ["candidate_contact.view"] },
  { key: "candidate_contact.view", requires: [] },
  { key: "support.view", requires: ["candidate_contact.view"] },
  { key: "support.reply", requires: ["support.view"] },
  { key: "courses.view", requires: [] },
];

test("ticking a permission ticks what it needs, however deep", () => {
  assert.deepEqual(togglePermission([], "support.reply", true, catalogue), [
    "candidate_contact.view",
    "support.reply",
    "support.view",
  ]);
});

test("unticking a needed permission unticks everything that needed it", () => {
  const held = ["candidate_contact.view", "candidates.leads", "courses.view", "support.reply", "support.view"];
  assert.deepEqual(togglePermission(held, "candidate_contact.view", false, catalogue), ["courses.view"]);
});

test("unticking one permission leaves what it needed", () => {
  assert.deepEqual(togglePermission(["candidate_contact.view", "candidates.leads"], "candidates.leads", false, catalogue), [
    "candidate_contact.view",
  ]);
});

test("ticking twice does not repeat a permission", () => {
  assert.deepEqual(togglePermission(["courses.view"], "courses.view", true, catalogue), ["courses.view"]);
});

test("only the modules somebody holds something in are listed", () => {
  const groups = [
    { module: "Courses", permissions: [{ key: "courses.view" }, { key: "courses.manage" }] },
    { module: "Support", permissions: [{ key: "support.view" }] },
  ];
  assert.deepEqual(groupsHeld(groups, ["courses.manage"]), [
    { module: "Courses", permissions: [{ key: "courses.manage" }] },
  ]);
});

const now = new Date(2026, 11, 14, 10, 0, 0);

test("no end date is no expiry", () => {
  assert.deepEqual(expiryFromDate("", now), { value: null });
});

test("an end date runs to the end of that day, with a timezone", () => {
  const { value, problem } = expiryFromDate("2026-12-14", now);
  assert.equal(problem, undefined);
  assert.match(value, /Z$/);
  assert.equal(new Date(value).getTime(), new Date(2026, 11, 14, 23, 59, 59).getTime());
});

test("an end date in the past is refused", () => {
  assert.equal(expiryFromDate("2026-12-13", now).problem, "Choose today or a later date.");
});

test("an end date that is not a date is refused", () => {
  assert.equal(expiryFromDate("2026-02-31", now).problem, "Enter a real date.");
});

const invite = (over) =>
  inviteProblems({ email: "asha@example.com", roleIds: ["r1"], expiresOn: "", superAdminRoleId: "super", now, ...over });

test("a complete invitation has no problems", () => {
  assert.deepEqual(invite({}), {});
});

test("an invitation needs an email address and a role", () => {
  assert.deepEqual(invite({ email: "asha", roleIds: [] }), {
    email: "Enter a valid email address, like name@example.com.",
    roles: "Choose at least one role.",
  });
  assert.equal(invite({ email: "  " }).email, "Enter the email address.");
});

test("no more than ten roles at once", () => {
  assert.equal(invite({ roleIds: Array.from({ length: 11 }, (_, i) => `r${i}`) }).roles, "Choose ten roles or fewer.");
});

test("Super Admin cannot be given an end date", () => {
  assert.equal(invite({ roleIds: ["super"], expiresOn: "2026-12-20" }).expiresOn, "Super Admin can't have an end date.");
  assert.deepEqual(invite({ roleIds: ["super"] }), {});
});

test("history actions read as words", () => {
  assert.equal(accessEventLabel("staff_role_assigned"), "Role added");
  assert.equal(accessEventLabel("staff_sensitive_access"), "Sensitive action");
  assert.equal(accessEventLabel("something_new"), "Something new");
});

const risks = [
  { key: "courses.view", risk: "LOW" },
  { key: "resume.download", risk: "HIGH" },
  { key: "candidate_contact.view", risk: "HIGH" },
  { key: "roles.manage", risk: "CRITICAL" },
];

test("a sensitive permission asks for a reason from the moment it is ticked", () => {
  assert.deepEqual(reasonsAfterToggle([], [], ["courses.view", "resume.download"], risks), ["resume.download"]);
});

test("unticking a permission drops its reason box, and others keep theirs as they were", () => {
  const before = ["candidate_contact.view", "resume.download"];
  assert.deepEqual(reasonsAfterToggle(["candidate_contact.view"], before, ["resume.download"], risks), []);
  // Already held and left unticked: stays unticked.
  assert.deepEqual(reasonsAfterToggle([], before, before, risks), []);
});

test("one reason box is ticked and unticked on its own", () => {
  assert.deepEqual(toggleReason(["resume.download"], "roles.manage", true), ["resume.download", "roles.manage"]);
  assert.deepEqual(toggleReason(["resume.download", "roles.manage"], "resume.download", false), ["roles.manage"]);
});

test("the change summary says what starts and stops asking, not what was removed", () => {
  assert.deepEqual(
    reasonChanges(["candidate_contact.view", "resume.download"], ["roles.manage"], ["resume.download", "roles.manage"]),
    { starts: ["roles.manage"], stops: ["resume.download"] },
  );
});

test("the tag beside a permission says what using it will ask", () => {
  assert.equal(riskLabel("LOW", false), null);
  assert.equal(riskLabel("HIGH", true), "Asks a reason");
  assert.equal(riskLabel("HIGH", false), "Sensitive");
  assert.equal(riskLabel("CRITICAL", true), "Asks reason + password");
  assert.equal(riskLabel("CRITICAL", false), "Asks password");
});

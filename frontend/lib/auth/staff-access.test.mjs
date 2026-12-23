import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canSeeAdminPath,
  canSeeListsTab,
  canSeeQueueTab,
  canSeeSettingsTab,
  holds,
  mayAct,
  readStaffAccess,
  staffHome,
  staffRoleLabel,
} from "./staff-access.ts";

const staff = (permissions, extra = {}) => ({
  roles: [],
  permissions,
  scopedPermissions: [],
  isSuperAdmin: false,
  ...extra,
});

/* The built-in roles' permissions, as backend/app/core/staff_permissions.py grants them. */
const taxonomyManager = staff([
  "catalogues.edit", "catalogues.import", "catalogues.resolve", "catalogues.view", "dashboard.view",
  "taxonomy.create", "taxonomy.edit", "taxonomy.import", "taxonomy.view",
]);
const financeManager = staff([
  "dashboard.view", "discounts.manage", "discounts.view", "institutes.manage_seats",
  "institutes.view", "organisations.view",
]);
const kybReviewer = staff(["dashboard.view", "employers.approve_kyb", "employers.view", "kyb.view", "organisations.view"]);
const supportLists = staff(["dashboard.view", "taxonomy.view"]);

const SECTIONS = [
  "dashboard", "analytics", "queue", "disputes", "support", "users", "organisations",
  "lists", "courses", "discount-codes", "settings",
];
const open = (who) => SECTIONS.filter((section) => canSeeAdminPath(who, `/admin/${section}`));

test("reads the staff block /auth/me sends", () => {
  assert.deepEqual(
    readStaffAccess({ roles: ["SUPER_ADMIN"], permissions: ["audit.view"], scoped_permissions: ["kyb.view"], is_super_admin: true }),
    { roles: ["SUPER_ADMIN"], permissions: ["audit.view"], scopedPermissions: ["kyb.view"], isSuperAdmin: true },
  );
});

test("a customer has no staff block", () => {
  assert.equal(readStaffAccess(null), undefined);
  assert.equal(readStaffAccess(undefined), undefined);
  assert.equal(canSeeAdminPath(undefined, "/admin/dashboard"), false);
  assert.equal(canSeeAdminPath(undefined, "/admin/settings"), false);
});

test("each role is shown the pages its permissions open", () => {
  assert.deepEqual(open(taxonomyManager), ["dashboard", "lists", "settings"]);
  assert.deepEqual(open(financeManager), ["dashboard", "organisations", "discount-codes", "settings"]);
  assert.deepEqual(open(kybReviewer), ["dashboard", "queue", "organisations", "settings"]);
});

test("every member of staff can reach their own account settings, and nothing else there", () => {
  const none = staff([]);
  assert.deepEqual(open(none), ["settings"]);
  assert.equal(canSeeSettingsTab(none, "account"), true);
  assert.equal(canSeeSettingsTab(none, "approval"), false);
  assert.equal(canSeeSettingsTab(none, "insights"), false);
});

test("settings tabs follow the permission that reads them", () => {
  assert.equal(canSeeSettingsTab(kybReviewer, "approval"), true);
  assert.equal(canSeeSettingsTab(kybReviewer, "insights"), false);
  assert.equal(canSeeSettingsTab(staff(["insights.configure"]), "insights"), true);
});

test("queue tabs are separate", () => {
  assert.equal(canSeeQueueTab(kybReviewer, "kyb"), true);
  assert.equal(canSeeQueueTab(kybReviewer, "integrity"), false);
});

test("lists: search filters and catalogues are separate permissions", () => {
  const tabs = ["job-roles", "education", "skills", "cities", "suggestions"];
  assert.deepEqual(tabs.filter((tab) => canSeeListsTab(supportLists, tab)), ["skills", "cities"]);
  assert.deepEqual(tabs.filter((tab) => canSeeListsTab(taxonomyManager, tab)), tabs);
});

test("leads alone open People, but not one candidate's page", () => {
  const sales = staff(["candidates.leads", "candidate_contact.view"]);
  assert.equal(canSeeAdminPath(sales, "/admin/users"), true);
  assert.equal(canSeeAdminPath(sales, "/admin/users/3f0c"), false);
  assert.equal(canSeeAdminPath(staff(["candidates.view"]), "/admin/users/3f0c"), true);
  assert.equal(canSeeAdminPath(staff(["candidates.leads"]), "/admin/users"), false);
});

test("a page's sub-pages follow the page", () => {
  assert.equal(canSeeAdminPath(kybReviewer, "/admin/queue/analytics"), true);
  assert.equal(canSeeAdminPath(taxonomyManager, "/admin/job-taxonomy"), true);
  assert.equal(canSeeAdminPath(taxonomyManager, "/admin/search-filters"), true);
  assert.equal(canSeeAdminPath(taxonomyManager, "/admin/nothing-here"), false);
});

test("home is the first page they can open, never one that would bounce them", () => {
  assert.equal(staffHome(taxonomyManager), "/admin/dashboard");
  assert.equal(staffHome(staff(["courses.view"])), "/admin/courses");
  assert.equal(staffHome(staff([])), "/admin/settings");
});

test("an organisation-scoped grant offers a button but opens no list", () => {
  const scoped = staff([], { scopedPermissions: ["organisations.view", "organisations.suspend"] });
  assert.equal(canSeeAdminPath(scoped, "/admin/organisations"), false);
  assert.equal(holds(scoped, "organisations.suspend"), false);
  assert.equal(mayAct(scoped, "organisations.suspend"), true);
  assert.equal(mayAct(scoped, "discounts.manage"), false);
});

test("holds needs every permission named", () => {
  assert.equal(holds(financeManager, "discounts.view", "discounts.manage"), true);
  assert.equal(holds(financeManager, "discounts.view", "audit.view"), false);
});

test("the sidebar names the roles in plain words", () => {
  assert.equal(staffRoleLabel(staff([], { roles: ["OPERATIONS_ADMIN"] })), "Operations admin");
  assert.equal(staffRoleLabel(staff([], { roles: ["KYB_REVIEWER", "CONTENT_MANAGER"] })), "KYB reviewer +1");
  assert.equal(staffRoleLabel(staff([])), "Staff");
});

test("staff access opens to whoever may see the staff list, and nobody else", () => {
  assert.equal(canSeeAdminPath(staff(["admins.view"]), "/admin/access"), true);
  assert.equal(canSeeAdminPath(staff(["admins.invite"]), "/admin/access"), false);
  assert.equal(canSeeAdminPath(taxonomyManager, "/admin/access"), false);
});

test("campaign history grants no implicit composing or contact access", () => {
  const viewer = staff(["communications.view"]);
  assert.equal(canSeeAdminPath(viewer, "/admin/communications"), true);
  assert.equal(staffHome(viewer), "/admin/communications");
  assert.equal(canSeeAdminPath(kybReviewer, "/admin/communications"), false);
  for (const right of ["compose","send","approve","recipients"]) {
    assert.equal(mayAct(viewer, "communications."+right), false);
  }
});

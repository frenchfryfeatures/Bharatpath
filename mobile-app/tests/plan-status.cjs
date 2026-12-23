/* global __dirname */
// What a member is told about their plan. A college seat opens everything a
// plan does (the server's `has_access` includes it), but it is not a plan of
// their own: there is no end date, nothing to renew, and nothing to buy.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const web = path.resolve(root, '../frontend');
const read = (file, base = root) => fs.readFileSync(path.join(base, file), 'utf8');
const load = (file, base = root) => {
  const code = ts.transpileModule(read(file, base), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, require: (id) => assert.fail(`unexpected import ${id}`), Date, Intl, Math, Number }, { filename: file });
  return module.exports;
};
const app = load('services/profile/planStatus.ts');
const site = load('features/student/subscription/plan-status.ts', web);

const none = { state: 'NONE', has_access: false, through_college: false, current_period_end: null };
const paid = { state: 'ACTIVE', has_access: true, through_college: false, current_period_end: '2027-01-22T06:00:00Z' };
const seat = { ...none, has_access: true, through_college: true };
const same = (subscription) => {
  const value = { ...app.planStatus(subscription) };
  assert.deepEqual({ ...site.planStatus(subscription) }, value, 'the website says the same');
  return value;
};

test('a paid plan is theirs, with the day it ends', () => {
  assert.deepEqual(same(paid), { label: 'Active', access: 'Access active', open: true, ownPlan: true, period: 'Until 22 Jan 2027' });
});

test('a college seat is access, and is never called no plan', () => {
  assert.deepEqual(same(seat), { label: 'College seat', access: 'Access through your college', open: true, ownPlan: false, period: null });
  // Someone whose own plan ended before the college gave them a seat.
  const later = same({ ...seat, state: 'LAPSED', current_period_end: '2026-10-01T06:00:00Z' });
  assert.equal(later.label, 'College seat');
  assert.equal(later.period, null, 'the old plan says nothing about the seat');
});

test('a plan that has ended says so, even before the hourly job closes it', () => {
  for (const state of ['ACTIVE', 'GRACE', 'LAPSED']) {
    assert.deepEqual(same({ ...paid, state, has_access: false, current_period_end: '2026-12-22T06:00:00Z' }),
      { label: 'Ended', access: 'No active membership', open: false, ownPlan: false, period: 'Ended 22 Dec 2026' }, state);
  }
});

test('nobody is shown the server’s own word for a state', () => {
  for (const state of ['NONE', 'PENDING', 'ACTIVE', 'GRACE', 'LAPSED', 'CANCELLED']) {
    for (const has_access of [true, false]) {
      const { label } = same({ ...paid, state, has_access });
      assert.match(label, /^[A-Z][a-z]+( [a-z]+)?$/, `${state}: ${label}`);
    }
  }
  assert.equal(same(none).label, 'No plan');
  assert.equal(same(null).label, 'No plan');
});

test('a payment for a plan is finished when the plan opens, not when a seat already had', () => {
  assert.equal(app.paidFor('membership', seat), false, 'still waiting for the plan they just bought');
  assert.equal(app.paidFor('membership', paid), true);
  assert.equal(app.paidFor('membership', none), false);
  assert.equal(app.paidFor('interview', seat), true, 'an interview is not a plan');
  assert.match(read('screens/subscription/PaymentSheet.tsx'), /!paidFor\(kind, subscription\)/);
});

test('every page about the plan uses these words', () => {
  const pages = {
    'the app plan page': read('screens/subscription/SubscriptionManagementScreen.tsx'),
    'the app You tab': read('app/you.tsx'),
    'the app sign-up step': read('screens/subscription/SubscribeScreen.tsx'),
    'the website plan page': read('app/(portal)/student/subscription/page.tsx', web),
    'the website sign-up step': read('features/student/onboarding/components/subscription-step.tsx', web),
    'the website profile': read('features/student/profile/student-profile.tsx', web),
  };
  for (const [name, source] of Object.entries(pages)) {
    assert.match(source, /planStatus\(/, name);
    assert.doesNotMatch(source, /\.state (\?\?|\|\|)|\{subscription\??\.state\}|text: subscription\.data\.state|\bseated\b/, name);
  }
});

test('cancelling is offered only for a plan of their own that renews', () => {
  const screen = read('screens/subscription/SubscriptionManagementScreen.tsx');
  assert.match(screen, /status\.ownPlan && subscription\?\.renews_automatically && !isCancelled/);
  assert.doesNotMatch(screen, /\$\{subscription\.plan_code\}/, 'the dialog named the plan by its code');
  assert.match(read('app/(portal)/student/subscription/page.tsx', web), /status\.ownPlan && subscription\?\.renews_automatically && !subscription\.cancel_at/);
});

test('a student with a seat is told they need no plan, and is not told one adds to it', () => {
  assert.equal(site.SEAT_NOTE, app.SEAT_NOTE);
  for (const source of [read('screens/subscription/SubscriptionManagementScreen.tsx'), read('app/(portal)/student/subscription/page.tsx', web)]) {
    assert.match(source, /through_college \?[\s\S]{0,160}SEAT_NOTE/);
  }
  assert.match(read('app/(portal)/student/subscription/page.tsx', web), /status\.ownPlan \? [^:]*adds its length/);
});

test('the website asks the server who has access, once', () => {
  const hook = read('features/student/onboarding/use-student-access.ts', web);
  assert.doesNotMatch(hook, /CollegeLinks|seatHeld/, 'a held seat opens nothing once the college’s own plan has ended');
});

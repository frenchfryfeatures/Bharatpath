// A course reminder opens its course, in the app and on the web (2026-12-22).
// The server sends `{ kind: 'COURSE', id }`; both clients must know the kind,
// carry the id, and still land somewhere sensible without one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const web = path.resolve(root, '../frontend');
const COURSE = '0b0c1e0e-1a2b-4c3d-8e4f-0123456789ab';
const REMINDERS = ['IN_APP_COURSE_CONTINUE', 'IN_APP_COURSE_FINISH_CHECKOUT', 'IN_APP_COURSE_VIEWED'];

function load(relative, dependencies = {}, base = root) {
  const filename = path.resolve(base, relative);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = new Module(filename, module);
  loaded.require = (name) => (name in dependencies ? dependencies[name] : require(name));
  loaded._compile(compiled, filename);
  return loaded.exports;
}

const app = load('services/notifications/destination.ts');
const site = load(
  'store/api/notification-api.ts',
  {
    '@reduxjs/toolkit/query/react': { createApi: () => ({}), fetchBaseQuery: () => () => ({}) },
    '@/lib/auth/refresh-session': { getFreshToken: async () => null },
    '@/features/student/support/links': load('features/student/support/links.ts', {}, web),
  },
  web,
);

test('the app opens the course a reminder is about', () => {
  assert.deepEqual(app.routeForDestination({ kind: 'COURSE', id: COURSE }), {
    pathname: '/course-detail',
    params: { courseId: COURSE },
  });
  // The screen reads exactly that parameter.
  assert.match(fs.readFileSync(path.join(root, 'app/course-detail.tsx'), 'utf8'), /courseId\?: string/);
});

test('a push carrying a course is accepted, and a made-up id is not followed', () => {
  assert.deepEqual(app.parseDestination({ kind: 'COURSE', id: COURSE }), { kind: 'COURSE', id: COURSE });
  const forged = app.parseDestination({ kind: 'COURSE', id: '../subscription' });
  assert.deepEqual(forged, { kind: 'COURSE', id: null });
  assert.equal(app.routeForDestination(forged), '/courses');
});

test('an inbox reminder opens its course, and the list when the course is unknown', () => {
  for (const template_code of REMINDERS) {
    assert.deepEqual(app.routeForInboxItem({ template_code, destination: { kind: 'COURSE', id: COURSE } }), {
      pathname: '/course-detail',
      params: { courseId: COURSE },
    });
    assert.equal(app.routeForInboxItem({ template_code, destination: { kind: 'INBOX' } }), '/courses');
  }
});

test('the web opens the same course, for a student only', () => {
  for (const template_code of REMINDERS) {
    const item = { template_code, destination: { kind: 'COURSE', id: COURSE } };
    assert.equal(site.notificationHref(item), `/student/courses/${COURSE}`);
    assert.equal(site.notificationHref(item, 'admin'), undefined);
    assert.equal(
      site.notificationHref({ template_code, destination: { kind: 'COURSE', id: null } }),
      '/student/courses',
    );
  }
});

test('each reminder has its own heading on the web and icon in the app', () => {
  const headings = fs.readFileSync(path.join(web, 'features/notifications/presentation.ts'), 'utf8');
  const screen = fs.readFileSync(path.join(root, 'screens/notifications/NotificationScreen.tsx'), 'utf8');
  for (const code of REMINDERS) {
    assert.match(headings, new RegExp(`${code}: "`));
    assert.match(screen, new RegExp(`case '${code}':`));
  }
});

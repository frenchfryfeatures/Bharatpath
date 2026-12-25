/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.resolve(__dirname, '../services/notifications/destination.ts');
const loaded = new Module(filename, module);
loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, filename);
const { parseDestination, routeForDestination, routeForInboxItem } = loaded.exports;

for (const [kind, route] of Object.entries({
  COLLEGE_INVITATIONS: '/college',
  INVITES: '/board',
  JOBS: '/jobs',
  INTERVIEWS: '/interview-sessions',
  COURSES: '/courses',
  INBOX: '/notifications',
  SUPPORT: '/support',
  DISPUTES: '/support',
  PRIVACY: { pathname:'/privacy-policy', params:{section:'your-data'} },
  PROFILE: '/profile-details',
  SUBSCRIPTION: '/subscription',
})) {
  assert.deepEqual(routeForDestination(parseDestination({kind})), route);
  assert.deepEqual(routeForInboxItem({
    template_code:'IN_APP_ADMIN_SERVICE', destination:{kind}
  }),route);
}
const id = '90e11c15-ba70-48aa-8535-47afc176ed26';
assert.deepEqual(routeForDestination(parseDestination({kind:'JOB',id})), {
  pathname:'/job-detail',params:{id}
});
assert.equal(routeForDestination(parseDestination({kind:'JOB',id:'../admin'})), '/jobs');
assert.equal(parseDestination({kind:'https://example.org'}),null);
assert.equal(parseDestination({kind:'STAFF_SUPPORT'}),null);
assert.equal(parseDestination({kind:'ROSTER'}),null);
assert.equal(parseDestination(null),null);
assert.deepEqual(routeForDestination(parseDestination({kind:'COURSES',id})), {
  pathname:'/course-detail',params:{courseId:id}
});
assert.deepEqual(routeForDestination(parseDestination({kind:'INTERVIEWS',id})), {
  pathname:'/interview-session',params:{sessionId:id}
});
assert.equal(routeForDestination(parseDestination({kind:'INTERVIEWS',id:'bad'})), '/interview-sessions');

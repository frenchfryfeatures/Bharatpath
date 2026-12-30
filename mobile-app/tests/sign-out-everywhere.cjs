/* global __dirname */
// Signing out ends the session this phone was given, and a new password ends
// the sessions of every other device. Cognito and the API are played from here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, screen, reactNative } = require('./support/screen.cjs');

const silent = { info() {}, warn() {}, error() {}, step() {}, debug() {} };
console.log = console.warn = () => {};
const EMAIL = 'asha@example.com';
const OLD = 'Monsoon2026';
const NEW = 'Harvest2027';
const later = () => new Promise((resolve) => setImmediate(resolve));
const within = (work, ms = 1000) => Promise.race([
  work, new Promise((_, reject) => setTimeout(() => reject(new Error('it waited')), ms).unref()),
]);

/** Cognito, as far as these calls go: which tokens still work, and for what. */
function cognito() {
  const server = { password: OLD, refresh: new Set(), access: new Set(), asked: [], on: {} };
  let issued = 0;
  server.signIn = () => {
    const n = ++issued;
    server.refresh.add(`refresh-${n}`);
    server.access.add(`access-${n}`);
    return { AccessToken: `access-${n}`, RefreshToken: `refresh-${n}`, IdToken: `id-${n}`, ExpiresIn: 3600 };
  };
  const refused = [400, { __type: 'NotAuthorizedException', message: 'Incorrect username or password.' }];
  const signedIn = () => [200, { AuthenticationResult: server.signIn() }];
  const answers = {
    InitiateAuth({ AuthFlow, AuthParameters: given }) {
      if (AuthFlow === 'USER_PASSWORD_AUTH') return given.USERNAME === EMAIL && given.PASSWORD === server.password ? signedIn() : refused;
      if (!server.refresh.has(given.REFRESH_TOKEN)) return refused;
      const { RefreshToken, ...renewed } = server.signIn(); // The refresh token stays the one it was.
      server.refresh.delete(RefreshToken);
      return [200, { AuthenticationResult: renewed }];
    },
    ChangePassword({ AccessToken, PreviousPassword, ProposedPassword }) {
      if (!server.access.has(AccessToken) || PreviousPassword !== server.password) return refused;
      server.password = ProposedPassword;
      return [200, {}];
    },
    ConfirmForgotPassword({ Password }) { server.password = Password; return [200, {}]; },
    // These two answer 200 and nothing else.
    GlobalSignOut({ AccessToken }) {
      if (!server.access.has(AccessToken)) return refused;
      server.refresh.clear();
      server.access.clear();
      return [200];
    },
    RevokeToken({ ClientId, Token }) {
      assert.ok(ClientId, 'a public client says who it is');
      server.refresh.delete(Token);
      return [200];
    },
  };
  global.fetch = async (url, init) => {
    const action = init.headers['X-Amz-Target']?.split('.')[1];
    if (!action) {
      const body = String(url).endsWith('/auth/me')
        ? { user_id: 'u1', role: 'CANDIDATE', pool: 'CANDIDATE', tenant_id: null }
        : String(url).endsWith('/auth/dev/token')
          ? { access_token: 'local', subject: JSON.parse(init.body).subject, expires_in: 3600 }
          : { full_name: 'Asha' };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    server.asked.push(action);
    await server.on[action]?.();
    if (init.signal.aborted) throw new Error('Aborted'); // It never left the phone.
    const [status, body] = answers[action](JSON.parse(init.body));
    return new Response(body ? JSON.stringify(body) : '', { status });
  };
  return server;
}
const offline = () => { throw new TypeError('Network request failed'); };

/** The app's own sign-in service, on one phone. */
function phone() {
  const kept = {};
  const shared = { 'react-native': reactNative, '@/utils/logger': { logger: silent }, 'expo-constants': { __esModule: true, default: {} } };
  const client = load('services/api/client.ts', { ...shared, './errorMessages': load('services/api/errorMessages.ts') });
  const auth = load('services/api/auth.ts', {
    ...shared,
    './client': client,
    './referrals': load('services/api/referrals.ts', {
      './client': client,
      '@react-native-async-storage/async-storage': { getItem: async () => null },
    }),
    '@/services/storage/authStorage': {
      saveStoredSession: async (session) => { kept.session = { ...session }; },
      getStoredSession: async () => kept.session ?? null,
      clearAllAuthData: async () => { delete kept.session; },
    },
    '@/services/storage/pendingResume': { clearPendingResume: async () => {}, clearSignUp: async () => {} },
    '@/services/storage/chatProgress': { clearChatProgress: async () => {} },
  });
  return { auth, client, kept };
}
async function signedIn() {
  const server = cognito();
  const elsewhere = server.signIn().RefreshToken; // Another phone.
  const { auth, client, kept } = phone();
  await auth.signInWithEmail({ email: EMAIL, password: OLD });
  server.asked.length = 0;
  return { server, elsewhere, auth, client, kept };
}

test('signing out cancels the token this phone was given, and only that one', async () => {
  const { server, elsewhere, auth, kept } = await signedIn();
  const mine = kept.session.refreshToken;
  await auth.signOut();
  await later();
  assert.deepEqual(server.asked, ['RevokeToken']);
  assert.ok(!server.refresh.has(mine), 'it renews nothing any more');
  assert.ok(server.refresh.has(elsewhere));
  assert.equal(kept.session, undefined);
});

test('signing out never waits for Cognito', async () => {
  const { server, auth, client, kept } = await signedIn();
  let answer;
  server.on.RevokeToken = () => new Promise((resolve) => { answer = resolve; });
  await within(auth.signOut());
  assert.equal(client.getAccessToken(), null);
  assert.equal(kept.session, undefined);
  answer();
});

test('signing out works with no connection, and says nothing', async () => {
  const { server, auth, kept } = await signedIn();
  server.on.RevokeToken = offline;
  await auth.signOut();
  await later();
  assert.equal(kept.session, undefined);
});

test('an answer that arrives after signing out signs nobody in', async () => {
  const { server, auth, client, kept } = await signedIn();
  let answer;
  server.on.InitiateAuth = () => new Promise((resolve) => { answer = resolve; });
  server.on.RevokeToken = offline; // So the token still works when Cognito gets to it.
  const refreshing = auth.refreshAccessToken(true);
  await later();
  await auth.signOut();
  answer();
  assert.equal(await refreshing, null);
  assert.equal(client.getAccessToken(), null);
  assert.equal(kept.session, undefined);
});

test('a refusal that arrives after signing out signs nobody out', async () => {
  const { server, auth, client, kept } = await signedIn();
  let answer;
  server.on.InitiateAuth = () => new Promise((resolve) => { answer = resolve; });
  const refreshing = auth.refreshAccessToken(true);
  await later();
  delete server.on.InitiateAuth;
  await auth.signOut();
  await auth.signInWithEmail({ email: EMAIL, password: OLD }); // Straight back in.
  answer();
  assert.equal(await refreshing, null, 'the new session is not lent to the old request');
  assert.ok(kept.session);
  assert.equal(client.getAccessToken(), kept.session.accessToken);
});

test('a new password signs out every other device and leaves this phone signed in', async () => {
  const { server, elsewhere, auth, client, kept } = await signedIn();
  const heard = [];
  auth.onSessionChange((session) => heard.push(session?.accessToken));
  assert.equal(await auth.changePassword(OLD, NEW), 'done');
  assert.deepEqual(server.asked, ['ChangePassword', 'GlobalSignOut', 'InitiateAuth']);
  assert.ok(!server.refresh.has(elsewhere), 'the other device cannot renew its session');
  assert.ok(server.refresh.has(kept.session.refreshToken), 'this phone still can');
  assert.equal(kept.session.userId, 'u1');
  assert.equal(client.getAccessToken(), kept.session.accessToken);
  assert.deepEqual(heard, [kept.session.accessToken]);
});

test('a wrong current password signs nobody out', async () => {
  const { server, elsewhere, auth } = await signedIn();
  await assert.rejects(auth.changePassword('Guess2026', NEW), { code: 'invalid_current_password' });
  assert.deepEqual(server.asked, ['ChangePassword']);
  assert.ok(server.refresh.has(elsewhere));
});

test('a phone that cannot sign in again after the change is told to', async () => {
  const { server, auth } = await signedIn();
  server.on.InitiateAuth = offline;
  assert.equal(await auth.changePassword(OLD, NEW), 'sign-in-again');
});

test('when the other devices could not be signed out, the change stands and says so', async () => {
  const { server, elsewhere, auth, kept } = await signedIn();
  server.on.GlobalSignOut = offline;
  assert.equal(await auth.changePassword(OLD, NEW), 'others-stay');
  assert.ok(server.refresh.has(elsewhere));
  assert.ok(server.refresh.has(kept.session.refreshToken));

  // Nor could this phone sign in again, which it did not need to.
  server.on.InitiateAuth = offline;
  const before = kept.session.refreshToken;
  assert.equal(await auth.changePassword(NEW, OLD), 'others-stay');
  assert.equal(kept.session.refreshToken, before);
});

test('a request that needs a token during the change gets the new one', async () => {
  const { server, auth, kept } = await signedIn();
  let waiting;
  server.on.GlobalSignOut = async () => { await later(); waiting = auth.refreshAccessToken(true); };
  assert.equal(await auth.changePassword(OLD, NEW), 'done');
  assert.equal(await waiting, kept.session.accessToken);
  assert.deepEqual(server.asked, ['ChangePassword', 'GlobalSignOut', 'InitiateAuth'], 'the old token was not tried');
});

test('a renewal already under way finishes before the devices are signed out', async () => {
  const { server, auth } = await signedIn();
  let answer;
  server.on.InitiateAuth = () => new Promise((resolve) => { answer = resolve; });
  const renewing = auth.refreshAccessToken(true);
  const changing = auth.changePassword(OLD, NEW);
  for (let turn = 0; turn < 10; turn++) await later();
  assert.deepEqual(server.asked, ['InitiateAuth', 'ChangePassword']);
  delete server.on.InitiateAuth;
  answer();
  assert.ok(await renewing);
  assert.equal(await changing, 'done');
});

test('a password reset signs out every device, and the person can sign in', async () => {
  const server = cognito();
  const elsewhere = server.signIn().RefreshToken;
  const { auth, client, kept } = phone();
  assert.equal(await auth.confirmForgotPassword(EMAIL, '123456', NEW), true);
  assert.equal(server.refresh.size, 0, 'nothing is left signed in');
  assert.ok(!server.refresh.has(elsewhere));
  assert.deepEqual([client.getAccessToken(), kept.session], [null, undefined], 'nor is this phone, yet');
  await auth.signInWithEmail({ email: EMAIL, password: NEW });
  assert.ok(server.refresh.has(kept.session.refreshToken));
});

test('a reset stands when the other devices could not be signed out', async () => {
  const server = cognito();
  server.on.GlobalSignOut = offline;
  assert.equal(await phone().auth.confirmForgotPassword(EMAIL, '123456', NEW), false);
  assert.equal(server.password, NEW);
});

/** Time stands still but for what the test lets pass. */
const turns = async () => { for (let turn = 0; turn < 10; turn++) await later(); };
const clock = (t) => { t.mock.timers.enable({ apis: ['setTimeout'] }); return t.mock.timers; };

test('a reset waits four seconds for the other devices, and no more', async (t) => {
  const time = clock(t);
  const server = cognito();
  const elsewhere = server.signIn().RefreshToken;
  let answer;
  server.on.InitiateAuth = () => new Promise((resolve) => { answer = resolve; });
  const { auth, kept } = phone();
  let said;
  auth.confirmForgotPassword(EMAIL, '123456', NEW).then((done) => { said = done; });
  await turns();
  assert.deepEqual([server.password, said], [NEW, undefined]);
  time.tick(3_999);
  await turns();
  assert.equal(said, undefined);
  time.tick(1);
  await turns();
  assert.equal(said, false);

  // By now the person signs in again. The late answer must not end that.
  delete server.on.InitiateAuth;
  await auth.signInWithEmail({ email: EMAIL, password: NEW });
  answer();
  await turns();
  assert.ok(!server.asked.includes('GlobalSignOut'));
  assert.ok(server.refresh.has(kept.session.refreshToken));
  assert.ok(server.refresh.has(elsewhere), 'as the screen said');
});

test('the four seconds are for both calls together', async (t) => {
  const time = clock(t);
  const server = cognito();
  let answer;
  server.on.InitiateAuth = () => new Promise((resolve) => { answer = resolve; });
  server.on.GlobalSignOut = () => new Promise(() => {});
  let said;
  phone().auth.confirmForgotPassword(EMAIL, '123456', NEW).then((done) => { said = done; });
  await turns();
  time.tick(3_000);
  answer();
  await turns();
  assert.ok(server.asked.includes('GlobalSignOut'));
  time.tick(1_000);
  await turns();
  assert.equal(said, false);
});

test('a password change does not wait for a slow Cognito, and this phone still gets its new session', async (t) => {
  for (const [slow, outcome] of [['GlobalSignOut', 'others-stay'], ['InitiateAuth', 'done']]) {
    const { server, auth, client, kept } = await signedIn();
    const before = kept.session.refreshToken;
    const time = clock(t);
    let answer;
    server.on[slow] = () => new Promise((resolve) => { answer = resolve; });
    let said;
    auth.changePassword(OLD, NEW).then((done) => { said = done; });
    await turns();
    assert.equal(said, undefined);
    time.tick(4_000);
    await turns();
    assert.equal(said, outcome, slow);
    answer();
    await turns();
    assert.notEqual(kept.session.refreshToken, before);
    assert.ok(server.refresh.has(kept.session.refreshToken), 'it can be renewed');
    assert.equal(client.getAccessToken(), kept.session.accessToken);
    t.mock.timers.reset();
  }
});

test('a password changed again while the first change is finishing is not called wrong', async (t) => {
  const { server, auth, kept } = await signedIn();
  const time = clock(t);
  const answer = {};
  for (const step of ['GlobalSignOut', 'InitiateAuth']) server.on[step] = () => new Promise((resolve) => { answer[step] = resolve; });
  assert.equal(await Promise.all([auth.changePassword(OLD, NEW), turns().then(() => time.tick(4_000))]).then(([said]) => said), 'others-stay');
  // "To sign them out, change your password again": by now Cognito has ended the old session.
  answer.GlobalSignOut();
  await turns();
  server.on = { };
  const again = auth.changePassword(NEW, 'Winter2028');
  await turns();
  answer.InitiateAuth();
  assert.equal(await within(again), 'done');
  assert.equal(server.password, 'Winter2028');
  assert.ok(server.refresh.has(kept.session.refreshToken), 'and this phone is signed in');
});

test('a late sign-out of a reset does not end the session the person has opened since', async (t) => {
  const time = clock(t);
  const server = cognito();
  let answer;
  server.on.GlobalSignOut = () => new Promise((resolve) => { answer = resolve; });
  const { auth, kept } = phone();
  const reset = auth.confirmForgotPassword(EMAIL, '123456', NEW);
  await turns();
  time.tick(4_000);
  assert.equal(await reset, false);
  await auth.signInWithEmail({ email: EMAIL, password: NEW });
  answer();
  await turns();
  assert.ok(server.refresh.has(kept.session.refreshToken));
});

test('a renewal that hangs does not hold up a password change either', async (t) => {
  const { server, auth } = await signedIn();
  const time = clock(t);
  server.on.InitiateAuth = () => new Promise(() => {});
  void auth.refreshAccessToken(true);
  let said;
  auth.changePassword(OLD, NEW).then((done) => { said = done; });
  await turns();
  assert.equal(server.password, NEW);
  time.tick(4_000);
  await turns();
  assert.equal(said, 'others-stay');
});

test('somebody who signs out while a slow change is finishing stays signed out', async (t) => {
  const { server, auth, client, kept } = await signedIn();
  const time = clock(t);
  let answer;
  server.on.InitiateAuth = () => new Promise((resolve) => { answer = resolve; });
  const changing = auth.changePassword(OLD, NEW);
  await turns();
  time.tick(4_000);
  await changing;
  await auth.signOut();
  answer();
  await turns();
  assert.deepEqual([client.getAccessToken(), kept.session], [null, undefined]);
});

test('an account whose password cannot be reset is sent to Support, not told that its password is wrong', async () => {
  const server = cognito();
  const answered = global.fetch;
  global.fetch = async (url, init) => (/ForgotPassword$/.test(init.headers['X-Amz-Target'])
    ? new Response(JSON.stringify({ __type: 'NotAuthorizedException', message: 'User password cannot be reset in the current state.' }), { status: 400 })
    : answered(url, init));
  for (const ask of [(auth) => auth.forgotPassword(EMAIL), (auth) => auth.confirmForgotPassword(EMAIL, '123456', NEW)]) {
    await assert.rejects(ask(phone().auth), (error) => {
      assert.equal(error.problem.title, 'The password for this account cannot be reset right now. Please contact Support.');
      return true;
    });
  }
  assert.equal(server.password, OLD);
});

test('local sign-in needs no list of addresses', async () => {
  process.env.EXPO_PUBLIC_AUTH_USE_DEV_TOKEN = 'true';
  process.env.EXPO_PUBLIC_API_BASE_URL = 'http://localhost:8099/api/v1';
  try {
    const server = cognito();
    const { auth, kept } = phone();
    await auth.signInWithEmail({ email: ' Asha@Example.com ', password: OLD });
    assert.match(kept.session.subject, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(kept.session.subject, phone().auth.emailToDevSubject(EMAIL), 'the same account every time');
    assert.notEqual(kept.session.subject, auth.emailToDevSubject('ravi@example.com'));
    await auth.signOut();
    await later();
    assert.deepEqual(server.asked, [], 'and Cognito has no part in it');
  } finally {
    delete process.env.EXPO_PUBLIC_AUTH_USE_DEV_TOKEN;
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
  }
  const source = fs.readFileSync(path.join(__dirname, '../services/api/auth.ts'), 'utf8');
  assert.doesNotMatch(source, /[\w.+-]+@[\w-]+\.\w+/, 'nobody is named in the app');
});

/** The change-password dialog, once Cognito has answered `outcome`. */
async function dialog(outcome) {
  const seen = { alerts: [], loggedOut: 0, closed: 0 };
  const page = screen(() => view.ChangePasswordModal({ visible: !seen.closed, onClose: () => { seen.closed++; } }));
  const view = load('screens/profile/ChangePasswordModal.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/services/api/auth': { changePassword: async () => outcome },
    '@/components/layout/BottomSheet': require('./support/sheet.cjs')(page),
    '@/hooks/useLogout': { useLogout: () => async () => { seen.loggedOut++; } },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title, message) => seen.alerts.push(`${title}. ${message}`) } },
  });
  await page.settle();
  const type = async (placeholder, text) => {
    page.all().find((node) => node.props.placeholder === placeholder).props.onChangeText(text);
    await page.settle();
  };
  await type('Enter current password', OLD);
  await type('Enter new password', NEW);
  await type('Re-enter new password', NEW);
  await page.press('Update password');
  assert.equal(seen.closed, 1);
  assert.equal(seen.alerts.length, 1);
  return seen;
}

test('the dialog says what the change did, and only what it did', async () => {
  const done = await dialog('done');
  assert.match(done.alerts[0], /password has been changed.*other devices.*within an hour/i);
  assert.equal(done.loggedOut, 0);

  const stay = await dialog('others-stay');
  assert.match(stay.alerts[0], /password has been changed.*could not sign out your other devices.*change your password again/i);
  assert.equal(stay.loggedOut, 0);

  const again = await dialog('sign-in-again');
  assert.match(again.alerts[0], /password has been changed.*sign in.*new password/i);
  assert.equal(again.loggedOut, 1, 'and the sign-in screen is what comes next');
});

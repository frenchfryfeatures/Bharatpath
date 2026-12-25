// A new student whose CV could not be read was stuck (2026-12-24): "Retry" on a
// file nobody can open, Back to the form that creates an account, which they
// already had, and the same file again each time the app was opened.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

// The reader waits between steps so that they can be seen. Nobody is looking.
global.setTimeout = (run, _ms, ...given) => setImmediate(run, ...given);
console.warn = () => {};

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const LOCKED = 'This file is password-protected. Save a copy without a password and upload that.';
const LOST = new ApiError(0, 'network_error', 'Cannot reach the service. Check your connection and try again.');
const EMAIL = 'meena@example.test';
const TYPED = { phone: '+919820011223', current_city: 'Pune', work_status: 'FRESHER' };
const PASTED = 'Meena Kulkarni, Pune. B.Com, Savitribai Phule Pune University, 2024. Tally, GST, Excel.';

/** A phone and an account that outlive the app, which can be closed and opened again. */
function newPhone() {
  const files = new Set();
  const kept = new Map();
  const server = { profile: { details: {}, completed: false, resume_version_id: null, resume_file_id: null }, versions: [], read: [], failure: null };
  const auth = { session: null, candidateFullName: null, candidateScore: null, setCandidateScore() {}, refreshScore: async () => null, rememberCandidate() {}, signOut: async () => { auth.session = null; }, isLoading: false };
  const uri = (parts) => parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
  const storage = load('services/storage/pendingResume.ts', {
    'react-native': reactNative,
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      getItem: async (key) => kept.get(key) ?? null, setItem: async (key, value) => { kept.set(key, value); }, removeItem: async (key) => { kept.delete(key); } } },
    'expo-file-system': {
      Paths: { document: 'file:///documents' },
      Directory: class { constructor(...parts) { this.uri = uri(parts); } create() {} },
      File: class {
        constructor(...parts) { this.uri = uri(parts); }
        get exists() { return files.has(this.uri); }
        copy(target) { files.add(target.uri); }
        delete() { files.delete(this.uri); }
      },
    },
  });
  const phone = {
    auth, server, storage, alerts: [], went: [], chosen: null,
    /** The file the student picks next. */
    choose(name) { files.add(`file:///picker/${name}`); phone.chosen = { name, uri: `file:///picker/${name}`, size: 90_000, mimeType: 'application/pdf' }; return phone.chosen; },
    kept: () => storage.getPendingResume(),
    copies: () => [...files].filter((each) => each.startsWith('file:///documents')).length,
  };
  return phone;
}

/** The real sign-up route and the real page that reads a CV, on `phone`. */
async function openApp(phone, params = {}) {
  const { server, auth } = phone;
  const page = screen(() => view.default());
  const career = load('services/api/career.ts', { './client': { apiRequest: async (_url, options) => {
    if (server.failure) throw server.failure;
    if (options?.method === 'PUT') {
      const { details, resume_version_id, complete, resume_filename } = options.body;
      Object.assign(server.profile, { details, completed: complete, resume_version_id: resume_version_id ?? server.profile.resume_version_id, resume_filename });
    }
    return { ...server.profile };
  } } });
  const read = async (what) => {
    server.read.push(what);
    if (server.slow) await new Promise(() => {});
    if (/locked/.test(what)) throw new ApiError(422, 'resume_document_encrypted', LOCKED);
    const id = `00000000-0000-4000-8000-00000000000${server.read.length}`;
    server.versions = [{ resume_version_id: id, superseded: false, current: false, confirmed: false }];
    return { resume_version_id: id };
  };
  const shared = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    'expo-router': { Redirect: 'Redirect', useRouter: () => phone, useLocalSearchParams: () => params, useFocusEffect() {} },
    'expo-document-picker': { getDocumentAsync: async () => ({ canceled: !phone.chosen, assets: [phone.chosen] }) },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
    '@/context/AuthContext': { useAuthContext: () => auth },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title, message, buttons = []) => phone.alerts.push({ title, message, buttons }) } },
    '@/services/api/client': { ApiError },
    '@/services/api/auth': { getCurrentSession: async () => auth.session },
    '@/services/api/career': { ...career, intakeCareerResume: (file) => read(file.fileName) },
    '@/services/api/resume': { submitPastedText: read, listResumeVersions: async () => server.versions, getResumeVersionDetails: async () => ({ structured_status: 'UNAVAILABLE', parsed: {} }) },
    '@/services/api/scoring': { getMyScore: async () => null },
    '@/services/api/subscription': { getCandidateSubscription: async () => ({ has_access: false }) },
    '@/services/storage/locale': { LANGUAGE_CHOICE_ENABLED: false },
    '@/services/storage/pendingResume': phone.storage,
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/services/profile/signUpProgress': load('services/profile/signUpProgress.ts'),
    '@/services/profile/resumeFile': load('services/profile/resumeFile.ts'),
    '@/services/profile/extractedResume': { extractCandidateResumeInfo: () => ({}) },
  };
  phone.replace = (to) => phone.went.push(to);
  shared['@/screens/onboarding/ParsingScreen'] = load('screens/onboarding/ParsingScreen.tsx', shared);
  const view = load('app/index.tsx', shared);
  const find = (type) => page.all().find((node) => node.type === type);
  const app = {
    page,
    find,
    /** What a page we do not draw here reports to the route. */
    async tells(type, name, ...given) {
      assert.ok(find(type), `${type} is on the page: ${page.text()}`);
      await find(type).props[name](...given);
      await page.settle();
    },
    async back() {
      const button = page.all().find((node) => node.props.accessibilityLabel === 'Go back');
      button.props.onPress();
      await page.settle();
    },
  };
  await page.settle();
  if (find('SplashScreen')) await app.tells('SplashScreen', 'onFinish');
  return app;
}

const reading = (app) => app.page.shows('Reading your resume');

/** A new student who signed up with `name` as their CV. */
async function signUpWith(name) {
  const phone = newPhone();
  const app = await openApp(phone);
  await app.tells('IntroScreen', 'onGetStarted');
  const { uri: fileUri, size, mimeType } = phone.choose(name);
  // What the sign-up form does with a file, and then with the finished form.
  const { file } = await phone.storage.keepPendingResume({ fileName: name, fileUri, fileSize: '88 KB', fileSizeBytes: size, mimeType });
  await app.tells('SignUpScreen', 'onResumeSelected', file);
  phone.auth.session = { userId: 'u1', email: EMAIL };
  await app.tells('SignUpScreen', 'onSubmit', { email: EMAIL, fullName: 'Meena Kulkarni', password: 'Secret123', details: TYPED, referralCode: 'PUNE24' }, false);
  phone.first = await phone.kept();
  return { phone, app };
}

test('a CV that cannot be read: another file is kept as the first one was, and read', async () => {
  const { phone, app } = await signUpWith('locked.pdf');
  assert.ok(app.page.shows(LOCKED), app.page.text());
  // Nothing was saved, and "parsing" is our word for it.
  assert.ok(app.page.shows('We could not read your resume'), app.page.text());
  assert.doesNotMatch(app.page.text(), /saved to your profile|pars(e|ing)/i);
  const { file, ...owner } = phone.first;
  assert.equal(file.fileName, 'locked.pdf');
  assert.deepEqual(owner, { email: EMAIL, fullName: 'Meena Kulkarni', details: TYPED, referralCode: 'PUNE24' });

  phone.choose('marks.pdf');
  await app.page.press('Try another file');
  assert.deepEqual(phone.server.read, ['locked.pdf', 'marks.pdf']);
  const { file: second, versionId, origin, ...sameOwner } = await phone.kept();
  assert.equal(second.fileName, 'marks.pdf');
  assert.ok(versionId, 'and the reading of it is remembered');
  assert.ok(!origin || origin === 'signup');
  assert.deepEqual(sameOwner, owner);
  assert.equal(phone.copies(), 1, 'the unreadable copy is gone from the phone');

  await app.page.press('Review what we found');
  assert.equal(app.find('CareerDetailsScreen').props.versionId, versionId);
});

test('a CV that cannot be read: its text can be pasted instead', async () => {
  const { phone, app } = await signUpWith('locked.pdf');
  await app.page.press('Paste text instead');
  assert.equal(app.find('PasteTextModal').props.visible, true);
  await app.tells('PasteTextModal', 'onSubmit', PASTED);
  assert.equal(app.find('PasteTextModal').props.visible, false);
  assert.deepEqual(phone.server.read, ['locked.pdf', PASTED]);
  assert.equal(await phone.kept(), null, 'the file they gave up on does not come back');

  await app.page.press('Review what we found');
  assert.ok(app.find('CareerDetailsScreen').props.versionId);
});

for (const [what, leave] of [
  ['going on without a CV', (app) => app.page.press('Go on without a CV')],
  ['going back', (app) => app.back()],
]) {
  test(`a CV that cannot be read: ${what} opens the profile form, and the file does not come back`, async () => {
    const { phone, app } = await signUpWith('locked.pdf');
    await leave(app);
    assert.equal(app.find('SignUpScreen'), undefined, 'they have an account already');
    const form = app.find('CareerDetailsScreen');
    assert.ok(form, app.page.text());
    assert.deepEqual([form.props.initialSection, form.props.versionId, form.props.resumeFilename], [1, undefined, undefined]);
    assert.deepEqual([await phone.kept(), phone.copies()], [null, 0]);

    const reopened = await openApp(phone);
    assert.ok(reopened.find('CareerDetailsScreen'), reopened.page.text());
    assert.deepEqual(phone.server.read, ['locked.pdf'], 'nobody tries to read it again');
  });
}

test('a CV that cannot be read is still there to be dealt with after the app was closed', async () => {
  const { phone } = await signUpWith('locked.pdf');
  const reopened = await openApp(phone);
  assert.ok(reopened.page.shows(LOCKED));
  phone.choose('marks.pdf');
  await reopened.page.press('Try another file');
  assert.equal((await phone.kept()).email, EMAIL);
  assert.ok(reopened.page.shows('Review what we found'));
});

test('a CV that is being read, or was read, looks as it did', async () => {
  for (const slow of [true, false]) {
    const phone = newPhone();
    phone.server.slow = slow;
    phone.auth.session = { userId: 'u1', email: EMAIL };
    const { uri: fileUri } = phone.choose('marks.pdf');
    await phone.storage.keepPendingResume({ fileName: 'marks.pdf', fileUri, fileSize: '88 KB' });
    await phone.storage.updatePendingResume({ email: EMAIL });
    const app = await openApp(phone);
    assert.ok(reading(app));
    assert.equal(app.page.shows('Review what we found'), !slow);
    assert.doesNotMatch(app.page.text(), /without a CV|another file|Paste text/);
  }
});

test('where a file is needed, the page offers another file and nothing that cannot finish', async () => {
  const phone = newPhone();
  phone.auth.session = { userId: 'u1', email: EMAIL };
  Object.assign(phone.server.profile, { details: TYPED, completed: true });
  const app = await openApp(phone);
  phone.choose('locked.pdf');
  await app.tells('ResumeUploadRequiredScreen', 'onUpload');
  assert.ok(app.page.shows(LOCKED));
  // Pasted text is no file, and the profile form is already finished.
  assert.doesNotMatch(app.page.text(), /without a CV|Paste text/);
  phone.choose('marks.pdf');
  await app.page.press('Try another file');
  assert.equal((await phone.kept()).origin, 'resume-required');
  assert.equal(phone.server.profile.completed, true, 'the finished profile stays finished');
  assert.ok(app.page.shows('Review what we found'));
  await app.back();
  assert.ok(app.find('ResumeUploadRequiredScreen'));
});

test('a file that could not be read does not come back once a resume was built instead', async () => {
  const phone = newPhone();
  phone.auth.session = { userId: 'u1', email: EMAIL };
  Object.assign(phone.server.profile, { details: TYPED, completed: true });
  const app = await openApp(phone);
  phone.choose('locked.pdf');
  await app.tells('ResumeUploadRequiredScreen', 'onUpload');
  await app.back();
  await app.tells('ResumeUploadRequiredScreen', 'onBuildResume');
  Object.assign(phone.server.profile, { resume_version_id: 'built', resume_file_id: 'f1' });
  phone.server.versions = [{ resume_version_id: 'built', superseded: false, current: true, confirmed: false }];
  await app.tells('ResumeBuilderScreen', 'onDone', 'built');
  assert.ok(app.find('SubscribeScreen'));

  await openApp(phone);
  assert.deepEqual([phone.server.read, phone.went], [['locked.pdf'], ['/home']]);
});

/** The real sign-up form, where `read` answers for each file. */
async function signUpForm(phone, read) {
  const page = screen(() => view.SignUpScreen({ onResumeSelected() {} }));
  const shared = { react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative };
  shared['@/theme/tokens'] = load('theme/tokens.ts', shared);
  const view = load('screens/auth/SignUpScreen.tsx', {
    ...shared,
    'expo-router': { useLocalSearchParams: () => ({}) },
    '@/services/api/referrals': { readInvite: async () => undefined },
    'expo-document-picker': { getDocumentAsync: async () => ({ canceled: false, assets: [phone.chosen] }) },
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
    '@/context/AuthContext': { useAuthContext: () => phone.auth },
    '@/components/inputs/ResumePickerLabel': load('components/inputs/ResumePickerLabel.tsx', shared),
    '@/services/api/client': { ApiError },
    '@/services/api/errorMessages': load('services/api/errorMessages.ts'),
    '@/services/api/career': { previewSignupResume: async (file) => read(file.fileName) },
    '@/services/storage/pendingResume': phone.storage,
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/services/profile/resumeFile': load('services/profile/resumeFile.ts'),
  });
  await page.settle();
  return page;
}

test('the sign-up form says what is wrong with the file, and another can be chosen', async () => {
  const phone = newPhone();
  const read = [];
  const form = await signUpForm(phone, (name) => {
    read.push(name);
    if (name === 'locked.pdf') throw new ApiError(422, 'resume_document_encrypted', LOCKED);
    return { full_name: 'Meena Kulkarni', email: EMAIL, details: TYPED };
  });
  phone.choose('locked.pdf');
  await form.press('Choose PDF or DOCX');
  assert.ok(form.shows(LOCKED), form.text());
  assert.ok(!form.shows('Try again'), 'reading a locked file again cannot help');

  phone.choose('marks.pdf');
  await form.press('Choose another file');
  assert.deepEqual(read, ['locked.pdf', 'marks.pdf']);
  assert.equal((await phone.kept()).file.fileName, 'marks.pdf');
  assert.doesNotMatch(form.text(), /password-protected|Choose another file/);
});

test('the sign-up form reads the same file again when only the connection was lost', async () => {
  const phone = newPhone();
  const read = [];
  const form = await signUpForm(phone, (name) => {
    if (read.push(name) === 1) throw LOST;
    return { full_name: 'Meena Kulkarni', email: EMAIL, details: TYPED };
  });
  phone.choose('marks.pdf');
  await form.press('Choose PDF or DOCX');
  assert.ok(form.shows('We could not read your resume. Fill in your details yourself, or try reading it again.'));
  assert.ok(!form.shows('Choose another file'));
  await form.press('Try again');
  assert.deepEqual(read, ['marks.pdf', 'marks.pdf']);
  assert.ok(!form.shows('We could not read your resume'));
});

// The check before the plans. One dropped connection sent people who had
// finished every form back into them (2026-12-24).
const FINISHED = { details: TYPED, completed: true, resume_version_id: 'v1', resume_file_id: 'f1' };

test('the plans wait for the connection, and never send a finished student back to the forms', async () => {
  const phone = newPhone();
  phone.auth.session = { userId: 'u1', email: EMAIL };
  Object.assign(phone.server, { profile: FINISHED, failure: LOST });
  const app = await openApp(phone, { step: 'subscribe' });
  assert.equal(app.find('CareerDetailsScreen'), undefined);
  assert.equal(phone.alerts.length, 1);
  const again = () => phone.alerts.at(-1).buttons.find((button) => button.text === 'Try again');
  assert.ok(again(), 'it can be tried again');

  again().onPress();
  await app.page.settle();
  assert.equal(phone.alerts.length, 2, 'the same check ran, and says so when it fails again');
  phone.server.failure = null;
  again().onPress();
  await app.page.settle();
  assert.ok(app.find('SubscribeScreen'));
  assert.equal(phone.alerts.length, 2);
});

test('the plans ask a student whose login has ended to log in', async () => {
  const phone = newPhone();
  phone.auth.session = { userId: 'u1', email: EMAIL };
  Object.assign(phone.server, { profile: FINISHED, failure: new ApiError(401, 'unauthenticated', 'Your session has expired. Please sign in again.') });
  const app = await openApp(phone, { step: 'subscribe' });
  assert.ok(app.find('LoginScreen'));
  assert.equal(phone.alerts.length, 0);
});

test('the plans send a student to what the server says is missing', async () => {
  for (const [missing, where] of [[{ completed: false }, 'CareerDetailsScreen'], [{ resume_file_id: null }, 'ResumeUploadRequiredScreen']]) {
    const phone = newPhone();
    phone.auth.session = { userId: 'u1', email: EMAIL };
    phone.server.profile = { ...FINISHED, ...missing };
    const app = await openApp(phone, { step: 'subscribe' });
    assert.ok(app.find(where), where);
    assert.equal(phone.alerts.length, 0);
  }
});

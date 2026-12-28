// The real sign-up route on a pretend phone, with a pretend server that says
// where a student goes next (GET /candidate/onboarding).
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./screen.cjs');

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const LOST = new ApiError(0, 'network_error', 'Cannot reach the service. Check your connection and try again.');
const LOCKED = 'This file is password-protected. Save a copy without a password and upload that.';
const EMAIL = 'meena@example.test';

/** The server's answer for somebody who has just signed up. */
const NEW_STUDENT = {
  next_step: 'RESUME', resume_state: 'NONE', review_version_id: null, quick_step: null, has_access: false,
  through_college: false, profile_percent: 18, missing_fields: [], score_due: false, applications_yesterday: null,
};
const TO_CHECK = { ...NEW_STUDENT, next_step: 'REVIEW', resume_state: 'WAITING' };
const TO_PAY = { ...NEW_STUDENT, next_step: 'PAYMENT', resume_state: 'SAVED' };
const MEMBER = { ...NEW_STUDENT, next_step: 'HOME', resume_state: 'SAVED', has_access: true };

/** A phone and an account that outlive the app, which can be closed and opened again. */
function newPhone(onboarding = NEW_STUDENT) {
  const files = new Set();
  const kept = new Map();
  const server = {
    onboarding: { ...onboarding }, details: {}, name: null, saves: [], read: [], finished: 0, approved: [], opened: [],
    failure: null, asked: 0,
    // The resume draft: what is saved, and every save.
    draft: { content: {}, quick_step: null, saved: false, points: [], points_current: false, rev: 0 },
    drafts: [], conflict: null,
    // What we read from their file, by the server; null is a file we could not sort into sections.
    file: { full_name: 'Meena Kulkarni', skills: ['Sales'] }, notice: null, morePoints: null, refuse: null,
  };
  const auth = {
    session: null, candidateFullName: null, candidateScore: null, setCandidateScore() {}, refreshScore: async () => null,
    rememberCandidate(session) { auth.session = session; }, signOut: async () => { auth.session = null; }, isLoading: false,
  };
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
    async: { getItem: async (key) => kept.get(key) ?? null, setItem: async (key, value) => { kept.set(key, value); }, removeItem: async (key) => { kept.delete(key); } },
    auth, server, storage, alerts: [], toasts: [], went: [], chosen: null,
    /** The file the student picks next. */
    choose(name) { files.add(`file:///picker/${name}`); phone.chosen = { name, uri: `file:///picker/${name}`, size: 90_000, mimeType: 'application/pdf' }; return phone.chosen; },
    kept: () => storage.getPendingResume(),
    copies: () => [...files].filter((each) => each.startsWith('file:///documents')).length,
    /** Signed in already. */
    signIn(email = EMAIL) { auth.session = { userId: 'u1', email }; return phone; },
    replace: (to) => phone.went.push(to),
  };
  return phone;
}

/** The real sign-up route and the real page that reads a CV, on `phone`. */
async function openApp(phone, params = {}, { real = false } = {}) {
  const { server, auth } = phone;
  const page = screen(() => view.default());
  const answer = async (value) => { if (server.failure) throw server.failure; return value; };
  const career = load('services/api/career.ts', { './client': { apiRequest: async (_url, options) => {
    if (options?.method === 'PUT') { server.saves.push(options.body); server.details = options.body.details; }
    return answer({ details: server.details, completed: false, resume_version_id: null, resume_file_id: null });
  } } });
  const read = async (what) => {
    server.read.push(what);
    if (server.slow) await new Promise(() => {});
    if (/locked/.test(what)) throw new ApiError(422, 'resume_document_encrypted', LOCKED);
    const id = `00000000-0000-4000-8000-00000000000${server.read.length}`;
    Object.assign(server.onboarding, { resume_state: 'WAITING', review_version_id: id, quick_step: null });
    if (server.onboarding.next_step !== 'HOME') server.onboarding.next_step = 'REVIEW';
    return { resume_version_id: id };
  };
  const state = {
    getOnboardingState: () => { server.asked += 1; return answer({ ...server.onboarding }); },
    approveResume: (request) => {
      if (server.refuse) return Promise.reject(server.refuse);
      server.approved.push(request);
      Object.assign(server.onboarding, { resume_state: 'SAVED', review_version_id: null });
      if (server.onboarding.next_step !== 'HOME') server.onboarding.next_step = server.onboarding.has_access ? 'HOME' : 'PAYMENT';
      return answer({ ...server.onboarding });
    },
    finishOnboarding: () => { server.finished += 1; return answer({ ...server.onboarding, next_step: 'HOME', has_access: true }); },
  };
  const draft = () => ({ template_key: 'classic', style: { font: null, accent: null, show_photo: false }, profile_revision: 'p1', records: { experience_years: null, experience_months: null, jobs: [], education: [] }, ...server.draft, updated_at: server.draft.saved ? `r${server.draft.rev}` : null });
  const builder = {
    DEFAULT_RESUME_STYLE: { font: null, accent: null, show_photo: false },
    getResumeTemplates: async () => ({ templates: [{ key: 'classic', name: 'Classic', description: '', columns: 1 }], default: 'classic', version: '1' }),
    getResumeDraft: () => answer(draft()),
    saveResumeDraft: async (_template, content, _style, expected, _profile, quickStep, records) => {
      await answer();
      if (server.conflict || (server.draft.saved && expected !== `r${server.draft.rev}`)) throw new ApiError(409, 'draft_changed', 'A draft was saved elsewhere. Reopen the builder.');
      Object.assign(server.draft, { content: JSON.parse(JSON.stringify(content)), saved: true, points_current: false, rev: server.draft.rev + 1 }, quickStep === undefined ? {} : { quick_step: quickStep }, records ? { records: JSON.parse(JSON.stringify(records)) } : {});
      server.drafts.push({ content: server.draft.content, quick_step: quickStep });
      Object.assign(server.onboarding, { quick_step: server.draft.quick_step }, server.draft.quick_step || server.onboarding.next_step === 'HOME' ? {} : { next_step: 'REVIEW' });
      return draft();
    },
    resetResumeDraft: () => answer(draft()), suggestResumeSkills: async () => [],
    keepResumeDraft: async () => { server.keptDraft = true; server.onboarding.review_version_id = null; return answer(draft()); },
    requestResumePoints: async () => {
      server.askedPoints = (server.askedPoints ?? 0) + 1;
      if (!server.morePoints) return { status: 'UNAVAILABLE', points: [] };
      Object.assign(server.draft, { points: server.morePoints, points_current: true });
      return { status: 'READY', points: server.morePoints };
    },
    fillDraftFromResume: async (id, replace = false) => {
      server.opened.push(id);
      await answer();
      if (!server.file) return { readable: false, draft: null };
      if (server.draft.quick_step && !replace) throw new ApiError(409, 'draft_has_answers', 'Choose whether to keep your draft or use this resume.');
      Object.assign(server.draft, { content: JSON.parse(JSON.stringify(server.file)), quick_step: null, saved: true, rev: server.draft.rev + 1 });
      Object.assign(server.onboarding, { quick_step: null, review_version_id: null });
      return { readable: true, draft: draft() };
    },
  };
  const shared = {
    '@react-native-async-storage/async-storage': { __esModule: true, default: phone.async },
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    'expo-router': { Redirect: 'Redirect', useRouter: () => phone, useLocalSearchParams: () => params, useFocusEffect() {} },
    'expo-document-picker': { getDocumentAsync: async () => ({ canceled: !phone.chosen, assets: [phone.chosen] }) },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
    '@/context/AuthContext': { useAuthContext: () => auth },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title, message, buttons = []) => phone.alerts.push({ title, message, buttons }) } },
    '@/services/api/client': { ApiError, getBaseUrl: () => 'https://api.test' },
    '@/services/api/auth': {
      getCurrentSession: async () => auth.session,
      confirmSignUpWithCode: async () => {}, resendConfirmationCode: async () => {},
      signInWithEmail: async ({ email }) => ({ session: { userId: 'u1', email }, profile: null }),
      updateCandidateName: async (name) => { server.name = await answer(name); },
    },
    '@/services/api/onboardingState': state,
    '@/services/api/career': { ...career, intakeCareerResume: (file) => read(file.fileName), getCareerFields: async () => [
      { key: 'work_status', label: 'Work status', type: 'select', required: true, section: 'employment', options: [{ value: 'FRESHER', label: 'Fresher' }] },
      { key: 'gender', label: 'Gender', type: 'select', required: true, section: 'preferences', options: [{ value: 'FEMALE', label: 'Female' }, { value: 'MALE', label: 'Male' }] },
      { key: 'course_type', label: 'Course type', type: 'select', required: true, section: 'education', options: [{ value: 'FULL_TIME', label: 'Full time' }] },
      { key: 'annual_salary', label: 'Annual Salary', type: 'number', required: false, section: 'employment', options: [] },
    ] },
    '@/services/api/resume': { submitPastedText: read, listResumeVersions: async () => [], getResumeVersionDetails: async () => ({ structured_status: 'UNAVAILABLE', parsed: {}, resume_name_notice: server.notice, source: server.source ?? 'UPLOAD' }) },
    '@/services/api/resumeBuilder': builder,
    '@/services/storage/resumeDraftQueue': load('services/storage/resumeDraftQueue.ts'),
    '@/utils/indianMobile': load('utils/indianMobile.ts'),
    '@/utils/fullName': load('utils/fullName.ts'),
    '@/utils/resumeDate': load('utils/resumeDate.ts'),
    '@/utils/entryFields': load('utils/entryFields.ts'),
    '@/utils/quickResume': load('utils/quickResume.ts', { './resumeDate': load('utils/resumeDate.ts'), './entryFields': load('utils/entryFields.ts') }),
    '@/utils/careerRecords': load('utils/careerRecords.ts'),
    '@/utils/salaryInput': load('utils/salaryInput.ts'),
    '@/screens/onboarding/conversationValidation': load('screens/onboarding/conversationValidation.ts'),
    '@/services/api/educationState': load('services/api/educationState.ts'),
    '@/services/api/taxonomyState': load('services/api/taxonomyState.ts'),
    '@/components/inputs/EducationField': { EducationField: 'EducationField', useEducationAutoNA: () => false,
      useQualifications: () => ['Doctorate / PhD', 'Post Graduation (Masters)', 'Graduation (Bachelors)', '12th Pass'].map((name) => ({ id: `q-${name}`, name })) },
    '@/services/api/scoring': { getMyScore: async () => null },
    '@/services/storage/locale': { LANGUAGE_CHOICE_ENABLED: false },
    '@/services/storage/pendingResume': phone.storage,
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/services/profile/signUpProgress': load('services/profile/signUpProgress.ts'),
    '@/services/profile/resumeFile': load('services/profile/resumeFile.ts'),
    '@/services/profile/extractedResume': { extractCandidateResumeInfo: () => ({}) },
  };
  shared['@/utils/entryView'] = load('utils/entryView.ts', Object.fromEntries(['entryFields', 'quickResume', 'careerRecords', 'salaryInput'].map((name) => [`./${name}`, shared[`@/utils/${name}`]])));
  shared['@/components/feedback/AppToast'] = { AppToast: { error: (message) => phone.toasts.push(message), success() {}, info() {} } };
  for (const name of ['Segmented', 'SlidingTabs', 'ChoiceCard', 'Chip']) shared[`@/components/ui/${name}`] = load(`components/ui/${name}.tsx`, shared);
  shared['@/components/buttons/SecondaryButton'] = load('components/buttons/SecondaryButton.tsx', shared);
  shared['@/components/buttons/PrimaryButton'] = load('components/buttons/PrimaryButton.tsx', shared);
  shared['@/components/layout/AppModal'] = { AppModal: ({ visible, children }) => (visible ? children : null) };
  shared['@/screens/onboarding/resume-builder/model'] = load('screens/onboarding/resume-builder/model.ts', shared);
  if (real) {
    shared['@/components/resume-builder/BuilderFields'] = load('components/resume-builder/BuilderFields.tsx', shared);
    shared['@/components/resume-details/ResumeNameNotice'] = load('components/resume-details/ResumeNameNotice.tsx', { ...shared, '@/components/AppText': { Text: 'Text' } });
  }
  shared['@/screens/onboarding/OnboardingProgress'] = load('screens/onboarding/OnboardingProgress.tsx', shared);
  shared['@/screens/onboarding/resume-builder/useResumeBuilderDraft'] = load('screens/onboarding/resume-builder/useResumeBuilderDraft.ts', shared);
  for (const name of ['QuickParts', 'WorkSections', 'StudySections', 'AboutStep', 'CareerStep', 'WorkStep', 'StudyStep', 'SkillsStep']) shared[`./${name}`] = load(`screens/onboarding/quick/${name}.tsx`, shared);
  if (real) shared['@/screens/onboarding/ResumeUploadRequiredScreen'] = load('screens/onboarding/ResumeUploadRequiredScreen.tsx', shared);
  if (real) shared['@/screens/onboarding/CheckDetailsScreen'] = load('screens/onboarding/CheckDetailsScreen.tsx', { ...shared, ...Object.fromEntries(['QuickParts', 'WorkSections', 'StudySections'].map((name) => [`./quick/${name}`, shared[`./${name}`]])) });
  shared['@/screens/onboarding/quick/ResumeFlowScreen'] = load('screens/onboarding/quick/ResumeFlowScreen.tsx', shared);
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
    /** Types in the box with this label. */
    async types(label, value) {
      const box = page.all().find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label);
      assert.ok(box, `there is a "${label}" box: ${page.text()}`);
      box.props.onChangeText(value);
      await page.settle();
    },
    /** Long enough for what was typed to be saved by itself. */
    async saved() {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await page.settle();
    },
    /** One of two or three, side by side. */
    async chooses(label) {
      const choice = page.all().find((node) => node.props.accessibilityRole === 'radio' && node.props.children?.props?.children === label);
      assert.ok(choice, `there is a "${label}" choice: ${page.text()}`);
      choice.props.onPress();
      await page.settle();
    },
    /** Picks in the control that is not drawn here; a function is given what it holds. */
    async picks(type, title, value) {
      const control = page.all().find((node) => node.type === type && [node.props.modalTitle, node.props.accessibilityLabel, node.props.dateKind, node.props.label].includes(title));
      assert.ok(control, `there is a ${type} for "${title}": ${page.text()}`);
      control.props.onChange(typeof value === 'function' ? value(control.props.details) : value);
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

module.exports = { ApiError, LOST, LOCKED, EMAIL, NEW_STUDENT, TO_CHECK, TO_PAY, MEMBER, newPhone, openApp };

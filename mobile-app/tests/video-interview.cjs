// A video interview on the phone: consent and payment precede camera access.
// Saving an answer must never depend on the camera.
/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, mount, names, open, plain, textOf, words } = require('./support/screens.cjs');

test('privacy is initially unchecked and the policy link does not accept on the student’s behalf', () => {
  for (const video of [true, false]) {
    let continued = false;
    const pushed = [];
    const app = mount(() => PrivacyStep({ video, onContinue: () => { continued = true; } }));
    const { PrivacyStep } = load('components/interview/PrivacyStep.tsx', {
      react: app.React,
      'react-native': { ...Object.fromEntries(['View', 'Pressable', 'ScrollView', 'Text'].map((n) => [n, n])), StyleSheet: { create: (s) => s } },
      'expo-router': { useRouter: () => ({ push: (route) => pushed.push(route) }), useFocusEffect() {} },
      'react-native-safe-area-context': names,
      'phosphor-react-native': names,
      '@/theme/tokens': load('theme/tokens.ts', {}),
      '@/utils/interviewPrivacy': load('utils/interviewPrivacy.ts', {}),
      '@/utils/contact': { CONTACT_EMAIL: 'help@example.test' },
    });
    function find(node, role) {
      if (Array.isArray(node)) return node.map((part) => find(part, role)).find(Boolean);
      if (!node?.props) return undefined;
      if (node.props.accessibilityRole === role && (role !== 'button' || node.props.disabled != null)) return node.props;
      return find(node.props.children, role);
    }
    app.draw();
    find(app.out, 'link').onPress();
    app.draw();
    assert.deepEqual(pushed, ['/privacy-policy']);
    assert.equal(find(app.out, 'checkbox').accessibilityState.checked, false);
    assert.equal(find(app.out, 'button').disabled, true);
    find(app.out, 'button').onPress();
    assert.equal(continued, false);
    find(app.out, 'checkbox').onPress();
    app.draw();
    find(app.out, 'button').onPress();
    assert.equal(continued, true);
  }
});

const question = (index) => ({ index, audio_offered: true, prompt: `Q${index}`, key: null, preparation_seconds: 30, answer_seconds: 120 });
const camera = { photo_interval_seconds: 5, max_photos: 36, max_photo_bytes: 400_000 };

async function openInterview({ store, next } = {}) {
  const log = [];
  let server = { id: 's', state: 'IN_PROGRESS', question_set_code: 'ADAPTIVE', questions_total: 6, camera, questions: [question(0)], answers: [] };
  const recording = { isRecording: false, durationMillis: 0 };
  let hook;
  const app = mount(() => hook('s'));
  const recorder = {
    uri: 'answer.m4a', getStatus: () => ({ url: null }),
    prepareToRecordAsync: async () => {}, record: () => { recording.isRecording = true; },
    stop: async () => { recording.isRecording = false; },
  };
  hook = load('hooks/useInterviewSession.ts', {
    react: app.React,
    'react-native': { Platform: { OS: 'android' },
      BackHandler: { addEventListener: (_, cb) => { app.back = cb; return { remove() {} }; } },
      AppState: { addEventListener: (_, cb) => { app.state = cb; return { remove() {} }; } } },
    'expo-router': { useRouter: () => app.router },
    'expo-audio': { setAudioModeAsync: async () => {}, useAudioRecorder: () => recorder, useAudioRecorderState: () => ({ ...recording }) },
    'expo-keep-awake': { activateKeepAwakeAsync: async () => { log.push('awake'); }, deactivateKeepAwake: async () => { log.push('sleep'); } },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title) => log.push(title) } },
    '@/screens/interview/voiceRecording': { VOICE_RECORDING: {} },
    '@/services/api/interview': {
      getInterviewSession: async () => server,
      issueAnswerUpload: async () => ({ url: 'u', max_duration_ms: 120_000 }),
      putInterviewAudio: async () => { if (store) store(); log.push('audio'); },
      completeInterviewAnswer: async (_s, index) => {
        log.push('stored');
        server = { ...server, answers: [...server.answers, { question_index: index, upload_state: 'STORED' }] };
      },
      getNextInterviewQuestion: async () => {
        log.push('next');
        if (next) next();
        server = { ...server, questions: [...server.questions, question(server.questions.length)] };
      },
      completeInterviewSession: async () => {},
      interviewErrorMessage: (error, fallback) => error?.message || fallback,
    },
    '@/services/api/courses': { isSubscriptionRequiredError: (error) => error?.status === 402 },
  }).useInterviewSession;
  app.router = { replace: (to) => log.push(to), push: (to) => log.push(to) };
  app.draw();
  await app.settle();
  return { app, log };
}
async function answer(app, onStored) {
  const now = Date.now;
  await app.out.record();
  await app.settle();
  Date.now = () => now() + 5000;
  try { await app.out.stop(); } finally { Date.now = now; }
  await app.settle();
  await app.out.send(onStored);
  await app.settle();
}

const source = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('photos are handed over once the answer is safe, before the next question', async () => {
  const { app, log } = await openInterview();
  await answer(app, (index) => log.push(`photos ${index}`));
  assert.deepEqual(log.filter((x) => typeof x === 'string' && !/awake|sleep/.test(x)), ['audio', 'stored', 'photos 0', 'next']);
  assert.equal(app.out.current.index, 1);
});

test('an answer that did not save sends no photos and keeps the recording', async () => {
  const { app, log } = await openInterview({ store: () => { throw new Error('offline'); } });
  await answer(app, () => log.push('photos'));
  assert.ok(!log.includes('photos'));
  assert.equal(app.out.clipUri, 'answer.m4a');
  assert.equal(app.out.error, 'offline');
  assert.equal(app.out.questionHeard, true);
});

test('the screen stays on for a three-minute answer, and only for that', async () => {
  const { app, log } = await openInterview();
  assert.ok(!log.includes('awake'));
  await answer(app);
  assert.deepEqual(log.filter((x) => /awake|sleep/.test(x)), ['awake', 'sleep']);
});

test('turning the camera off holds, even when the server has not heard yet', async () => {
  const { app } = await openInterview();
  assert.ok(app.out.session.camera);
  app.out.dropCamera();
  await app.settle();
  assert.equal(app.out.session.camera, null);
  await app.out.reload();
  await app.settle();
  assert.equal(app.out.session.camera, null, 'a refresh does not bring it back');
});

test('stop and retake never replay the prompt by themselves, a new question can play', async () => {
  const { app } = await openInterview();
  const voice = () => [app.out.questionAudioOffered, app.out.questionHeard];
  assert.deepEqual(voice(), [true, false], 'read out when it appears');
  await app.out.record(); await app.settle();
  assert.deepEqual(voice(), [false, true], 'silent while they answer');
  await app.out.stop(); await app.settle();
  assert.deepEqual(voice(), [true, true], 'there to be pressed again');
  app.out.retake(); await app.settle();
  assert.deepEqual(voice(), [true, true]);
  await answer(app);
  assert.equal(app.out.current.index, 1);
  assert.deepEqual(voice(), [true, false]);
  for (const file of ['InterviewSessionScreen', 'VideoInterviewScreen']) {
    assert.match(source(`screens/interview/${file}.tsx`), /autoPlay=\{!(interview\.)?questionHeard\}/, file);
  }
});

test('a plan that ends during a video interview leads to the plans', async () => {
  const { app, log } = await openInterview({ next: () => { throw Object.assign(new Error('Your membership has ended.'), { status: 402 }); } });
  await answer(app);
  assert.equal(app.out.planEnded, true);
  assert.equal(app.out.error, 'Your answer is saved. Your membership has ended.');
  app.out.seePlans();
  assert.ok(log.includes('/subscription'));
  assert.match(source('screens/interview/VideoInterviewScreen.tsx'), /planEnded \? <GlassButton label="See membership plans" onPress=\{interview\.seePlans\}/);
});

test('back warns and backgrounding stops an answer and warns on return', async () => {
  const { app, log } = await openInterview();
  assert.equal(app.back(), true);
  assert.ok(log.includes('Leave this interview?'));
  await app.out.record(); await app.settle();
  app.state('background'); await app.settle();
  assert.equal(app.out.isRecording, false);
  app.state('active');
  assert.ok(log.includes('Interview interrupted'));
});

function sessionScreen(session, os) {
  const { InterviewSessionScreen } = load('screens/interview/InterviewSessionScreen.tsx', {
    react: { useRef: (current) => ({ current }), useEffect() {} },
    'react-native': { Animated: { Value: class {} }, Platform: { OS: os }, StyleSheet: { create: (styles) => styles } },
    'react-native-safe-area-context': names, 'phosphor-react-native': names, '@/components/AppText': names,
    'expo-router': { useRouter: () => ({}) },
    '@/hooks/useInterviewSession': { useInterviewSession: () => ({ session, elapsedMs: 0, totalQuestions: 6, savedCount: 0 }) },
    '@/theme/tokens': { Radii: {} },
    './VideoInterviewScreen': { VideoInterviewScreen: 'VideoInterviewScreen' },
    '@/utils/interviewText': load('utils/interviewText.ts', {}),
    '@/components/interview/QuestionAudioPlayer': names,
    '@/components/interview/StudentAudioPlayer': names,
    '@/components/interview/InterviewerThinkingAnimation': names,
  });
  return InterviewSessionScreen({ sessionId: 's' }).type;
}

test('the camera screen is for an interview using the camera, on a phone', () => {
  assert.equal(sessionScreen({ camera }, 'ios'), 'VideoInterviewScreen');
  assert.equal(sessionScreen({ camera: null, mode: 'VIDEO' }, 'ios'), 'SafeAreaView');
  assert.equal(sessionScreen({}, 'android'), 'SafeAreaView');
  assert.equal(sessionScreen({ camera }, 'web'), 'SafeAreaView');
});

const CONSENT = { version: 'v1', statements: ['You are recorded.'], confirmations: ['I am 18 or older', 'I agree'] };
class ApiError extends Error {
  constructor(code) { super(code); this.code = code; }
}
async function openSetup({ paid = 0, read, start, checkout, keep, more = {} } = {}) {
  const log = { asked: [], checkout: [], started: [], went: [], alerts: [], kept: [], running: null };
  let Screen;
  const app = mount(() => Screen({ onBack: () => log.went.push('back') }));
  const go = (how) => (to) => log.went.push([how, plain(to)]);
  const offer = {
    video: { price_minor: 49900 }, video_sessions_available: paid, agreements: {}, requires_acknowledgement: false,
    device_check_passed: true, device_check_valid_until: '2999-01-01T00:00:00Z', ...more,
  };
  Screen = load('screens/interview/VideoSetupScreen.tsx', {
    react: app.React,
    'react-native': {
      ...Object.fromEntries(['ActivityIndicator', 'Pressable', 'ScrollView', 'Switch', 'Text', 'View'].map((n) => [n, n])),
      StyleSheet: { create: (s) => s, hairlineWidth: 0.5 }, useWindowDimensions: () => ({ height: 800 }),
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-router': { useRouter: () => app.router },
    'expo-audio': { requestRecordingPermissionsAsync: async () => { log.asked.push('microphone'); } },
    'expo-camera': { useCameraPermissions: () => [null, async () => { log.asked.push('camera'); }] },
    'phosphor-react-native': names,
    '@/components/feedback/AppAlert': { AppAlert: { alert: (...args) => log.alerts.push(args) } },
    ...Object.fromEntries(['CameraFrame', 'CameraStage', 'FramingPicture', 'GlassBrand', 'GlassButton', 'LiveChecks'].map((n) => ['@/components/interview/' + n, { [n]: n }])),
    '@/components/interview/GlassPanel': { GlassPanel: 'GlassPanel', Glass: {} },
    '@/utils/interviewPrivacy': { allowInterviewEntry() {}, AGREEMENT_WORDS: { AUDIO_PRIVACY: 'privacy-1', VIDEO_PRIVACY: 'privacy-2', SCORE_NOTICE: 'score-1' } },
    '@/hooks/useScreenRefresh': { useScreenRefresh: (load) => { log.comeBack = load; return { refreshing: false, onRefresh() {} }; } },
    '@/hooks/useLiveCamera': {
      useLiveCamera: (_ref, options) => { log.running = options; return { view: { camera: 'on', checks: [], problems: [] }, taken: 0 }; },
      useLiveTipsSwitch: () => [true, () => {}],
    },
    '@/screens/subscription/PaymentSheet': { PaymentSheet: 'PaymentSheet' },
    '@/services/api/client': { ApiError },
    '@/services/api/courses': { isSubscriptionRequiredError: (error) => error?.code === 'subscription_required' },
    '@/services/api/interview': {
      getInterviewOffer: async () => { if (read) read(); return { ...offer }; },
      agreeToInterview: async (...said) => { log.kept.push(plain(said)); if (keep) keep(); },
      getVideoConsent: async () => CONSENT,
      checkoutInterviewSession: async (...args) => { log.checkout.push(plain(args)); if (checkout) checkout(); offer.video_sessions_available = 1; return { payment_id: 'p' }; },
      startInterviewSession: async (choice) => { log.started.push(plain(choice)); if (start) start(); return { id: 'new' }; },
      interviewErrorMessage: (error, fallback) => error?.message || fallback,
    },
    '@/services/api/subscription': { formatMinor: (minor) => '₹' + minor / 100 },
    '@/theme/tokens': { Colors: { surface: {}, text: {} }, Radii: {}, Spacing: {} },
    '@/utils/cameraChecks': { TIP_TEXT: {} },
    '@/components/interview/LanguagePicker': { LanguagePicker: 'LanguagePicker' },
  }).VideoSetupScreen;
  app.router = { replace: go('replace'), dismissTo: go('dismissTo'), push: go('push') };
  app.draw(); await app.settle();
  const nodes = () => open(app.out);
  const press = async (label) => {
    const target = nodes().find((node) => node.props?.onPress && (node.props.label === label || node.props.accessibilityLabel === label || words(node) === label));
    assert.ok(target, 'missing ' + label);
    await target.props.onPress(); await app.settle();
  };
  return { app, log, offer, nodes, press, text: () => textOf(nodes()) };
}
async function agree(page) {
  await page.press('I am ready');
  await page.press('I am 18 or older');
  await page.press('I agree');
}
const boxes = (page) => page.nodes().filter((n) => n.props?.accessibilityRole === 'checkbox').map((n) => n.props.accessibilityState.checked);
test('guidance is available without starting the camera', async () => {
  const page = await openSetup();
  for (const item of ['Light', 'Background', 'Framing', 'Posture', 'Eye contact', 'Clothes', 'Just you']) assert.ok(page.text().includes(item), item);
  assert.equal(page.log.running.running, null);
});
test('both boxes start empty and both are required before permissions', async () => {
  const page = await openSetup({ paid: 1 });
  await page.press('I am ready');
  assert.deepEqual(boxes(page), [false, false]);
  await page.press('I am 18 or older');
  await page.press('Turn on the camera');
  assert.deepEqual(page.log.asked, []);
  assert.match(page.text(), /Tick every box/);
  assert.deepEqual(page.log.kept, [], 'nothing is saved for an empty box');
  await page.press('I agree');
  await page.press('Turn on the camera');
  assert.deepEqual(page.log.asked, ['camera', 'microphone']);
  assert.equal(page.log.running.running, 'look');
  assert.deepEqual(page.log.kept, [['VIDEO_RECORDING', 'v1']]);
});
const AGREED = { VIDEO_PRIVACY: 'privacy-2', VIDEO_RECORDING: 'v1' };
test('with everything agreed to before, the room leads to the camera or to payment', async () => {
  const paid = await openSetup({ paid: 1, more: { agreements: AGREED } });
  assert.match(paid.text(), /Get your room ready/);
  await paid.press('Turn on the camera');
  await paid.press('Start interview');
  assert.deepEqual(paid.log.started, [{ mode: 'VIDEO', consentVersion: 'v1' }]);
  assert.deepEqual(paid.log.kept, []);

  const unpaid = await openSetup({ more: { agreements: AGREED } });
  await unpaid.press('Pay ₹499 to continue');
  assert.deepEqual(unpaid.log.checkout, [[false, { consentVersion: 'v1' }]]);
  assert.doesNotMatch(unpaid.text(), /What you are agreeing to/);
});
test('a plan that has ended leads to the plans, wherever in the set-up it is found out', async () => {
  const ended = () => { throw new ApiError('subscription_required'); };
  const places = {
    'reading the page': [{ read: ended }, []],
    'paying': [{ checkout: ended, more: { agreements: AGREED } }, ['Pay ₹499 to continue']],
    'starting': [{ paid: 1, start: ended, more: { agreements: AGREED } }, ['Turn on the camera', 'Start interview']],
  };
  for (const [place, [server, presses]] of Object.entries(places)) {
    const page = await openSetup(server);
    for (const label of presses) await page.press(label);
    await page.press('See membership plans');
    assert.deepEqual(page.log.went, [['push', '/subscription']], place);
  }
  const busy = await openSetup({ read: () => { throw new ApiError('unavailable'); } });
  assert.doesNotMatch(busy.text(), /See membership plans/);
  assert.match(busy.text(), /Try again/);
});
test('older wording of the recording terms is asked for again', async () => {
  const page = await openSetup({ paid: 1, more: { agreements: { VIDEO_RECORDING: 'v0' } } });
  await page.press('I am ready');
  assert.deepEqual(boxes(page), [false, false]);
});
test('a device not checked yet is checked after the room, and the next step follows by itself', async () => {
  const page = await openSetup({ paid: 1, more: { device_check_passed: false } });
  assert.match(page.text(), /Get your room ready/);
  assert.deepEqual(page.log.went, []);
  await page.press('I am ready');
  assert.deepEqual(page.log.went, [['push', '/device-check']]);
  await page.log.comeBack(); await page.app.settle();
  assert.match(page.text(), /Get your room ready/, 'not passed, so nothing moved');
  await page.press('I am ready');
  page.offer.device_check_passed = true;
  await page.log.comeBack(); await page.app.settle();
  assert.match(page.text(), /What you are agreeing to/);
});
test('a device check that ran out is asked for, and this screen is still there after it', async () => {
  const page = await openSetup({ more: { agreements: AGREED }, checkout() { throw new ApiError('interview_device_check_required'); } });
  await page.press('Pay ₹499 to continue');
  assert.deepEqual(page.log.went, [['push', '/device-check']]);
});
const SCORE = 'I understand this session won’t change my Bharatpath Score.';
test('the score box is ticked once, and after that it is only said', async () => {
  const first = await openSetup({ more: { requires_acknowledgement: true, agreements: AGREED } });
  await first.press('I am ready');
  assert.deepEqual(boxes(first), [false]);
  await first.press('Pay ₹499 to continue');
  assert.deepEqual([first.log.checkout, first.log.kept], [[], []]);
  await first.press(SCORE);
  await first.press('Pay ₹499 to continue');
  assert.deepEqual(first.log.kept, [['SCORE_NOTICE', 'score-1']]);
  assert.equal(first.log.checkout[0][0], true);

  const again = await openSetup({ more: { requires_acknowledgement: true, agreements: { ...AGREED, SCORE_NOTICE: 'score-1' } } });
  assert.match(again.text(), /This session won’t change your Bharatpath Score\./);
  await again.press('Pay ₹499 to continue');
  assert.equal(again.log.checkout[0][0], true);
});
test('a score that stops counting after the screen opened is said before any payment', async () => {
  const page = await openSetup({ more: { agreements: AGREED }, checkout() { throw new ApiError('interview_no_score_increase_unacknowledged'); } });
  await page.press('Pay ₹499 to continue');
  assert.equal(page.log.checkout[0][0], false, 'never claimed on their behalf');
  assert.deepEqual(boxes(page), [false]);
});
test('checkout and payment confirmation precede preview and start', async () => {
  const page = await openSetup();
  await agree(page);
  await page.press('Pay ₹499 to continue');
  assert.deepEqual(page.log.checkout, [[false, { consentVersion: 'v1' }]]);
  assert.deepEqual(page.log.asked, []);
  assert.equal(page.log.running.running, null);
  page.nodes().find((n) => n.type === 'PaymentSheet').props.onPaid();
  await page.app.settle();
  assert.deepEqual(page.log.started, []);
  assert.deepEqual(page.log.asked, []);
  await page.press('Turn on the camera');
  await page.press('Start interview');
  assert.deepEqual(page.log.started, [{ mode: 'VIDEO', consentVersion: 'v1' }]);
  assert.deepEqual(page.log.went, [['replace', { pathname: '/interview-session', params: { sessionId: 'new' } }]]);
});
test('a video interview starts in the language chosen in the room', async () => {
  const page = await openSetup({ paid: 1, more: { agreements: AGREED, language: 'hi' } });
  const picker = () => page.nodes().find((n) => n.type === 'LanguagePicker');
  assert.equal(picker().props.value, 'hi', 'their last choice is selected first');
  picker().props.onChange('hi-Latn');
  page.app.draw();
  assert.equal(picker().props.value, 'hi-Latn');
  await page.press('Turn on the camera');
  await page.press('Start interview');
  assert.deepEqual(page.log.started, [{ mode: 'VIDEO', consentVersion: 'v1', language: 'hi-Latn' }]);
});
test('a server that does not know about languages is not asked for one', async () => {
  const page = await openSetup({ paid: 1 });
  assert.equal(page.nodes().some((n) => n.type === 'LanguagePicker'), false);
});
test('the language is one small dropdown of three', () => {
  const languages = load('utils/interviewLanguages.ts', {});
  const picked = [];
  let Picker;
  let busy = false;
  const app = mount(() => Picker({ value: 'hi', busy, onChange: (code) => picked.push(code) }));
  Picker = load('components/interview/LanguagePicker.tsx', {
    react: app.React,
    'react-native': { Text: 'Text', View: 'View', StyleSheet: { create: (s) => s } },
    '@/components/inputs/DropdownSelect': { DropdownSelect: 'DropdownSelect' },
    '@/utils/interviewLanguages': languages,
  }).LanguagePicker;
  app.draw();
  const lists = () => open(app.out).filter((n) => n.type === 'DropdownSelect');
  assert.equal(lists().length, 1);
  assert.equal(open(app.out).some((n) => n.props?.accessibilityRole === 'radio'), false, 'no cards to choose from');
  const { value, options, disabled, modalTitle, triggerStyle, onChange } = lists()[0].props;
  assert.equal(value, 'hi');
  assert.deepEqual([...options].map((one) => [one.value, one.label]), [['en', 'English'], ['hi', 'Hindi'], ['hi-Latn', 'Hinglish']]);
  assert.equal(disabled, false);
  assert.equal(modalTitle, 'Interview language');
  assert.ok(triggerStyle.minHeight >= 44, 'small, and still easy to tap');
  const said = textOf(open(app.out));
  assert.ok(said.includes(languages.LANGUAGE_HEADING) && said.includes(languages.LANGUAGE_NOTE));
  onChange('hi-Latn');
  assert.deepEqual(picked, ['hi-Latn']);
  busy = true;
  app.draw();
  assert.equal(lists()[0].props.disabled, true);
});
test('a paid session skips checkout', async () => {
  const page = await openSetup({ paid: 1 });
  await agree(page);
  await page.press('Turn on the camera');
  await page.press('Start interview');
  assert.deepEqual(page.log.checkout, []);
  assert.deepEqual(page.log.started, [{ mode: 'VIDEO', consentVersion: 'v1' }]);
});
test('a changed policy clears the previous agreement', async () => {
  const page = await openSetup({ paid: 1, start() { throw new ApiError('interview_video_consent_required'); } });
  await agree(page);
  await page.press('Turn on the camera');
  await page.press('Start interview');
  assert.deepEqual(boxes(page), [false, false]);
  assert.deepEqual(page.log.went, []);
});
test('preview offers a way back to consent', async () => {
  const page = await openSetup({ paid: 1 });
  assert.match(page.text(), /You are recorded while you answer/);
  await agree(page);
  assert.doesNotMatch(page.text(), /photo|audio|leave something out/i);
  await page.press('Turn on the camera');
  const stage = page.nodes().find((n) => n.type === 'CameraStage');
  assert.equal(stage.props.onUseAudio, undefined);
  stage.props.onBack(); await page.app.settle();
  assert.match(page.text(), /What you are agreeing to/);
});
test('looking and keeping photos use separate loops and checks stay current', async () => {
  const loops = [];
  const asked = [];
  const reviewed = [{ code: 'SLOUCHING', text: 'You were slouching earlier.' }];
  const options = { running: 'look', everyMs: 5000, maxPhotos: 24, maxBytes: 1, sessionId: 's', tipsOn: true };
  const cameraRef = { current: null };
  const app = mount(() => hook(cameraRef, options));
  const hook = load('hooks/useLiveCamera.ts', {
    react: app.React,
    'react-native': { AccessibilityInfo: {}, AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) }, Platform: { OS: 'android' } },
    '@react-native-async-storage/async-storage': {},
    'expo-sensors': { Accelerometer: { setUpdateInterval() {}, addListener: () => ({ remove() {} }) } },
    '@/services/api/interview': { getCameraTips: async (id) => { asked.push(id); return reviewed; } },
    '@/services/api/interviewPhotos': {}, '@/utils/cameraChecks': load('utils/cameraChecks.ts', {}), '@/utils/livePhoto': {},
    '@/utils/photoLoop': { createPhotoLoop: ({ onReading }) => {
      const log = [];
      const loop = { log, onReading, start: (keep) => log.push(keep), stop: () => log.push('stopped'), discard() {}, handOver() {}, wentAway() {} };
      loops.push(loop);
      return loop;
    } },
  }).useLiveCamera;
  app.draw();
  const [keeping, looking] = loops;
  assert.deepEqual([keeping.log, looking.log], [[], [false]]);
  function sees(faces) {
    looking.onReading({ picture: 'ok', faces, light: { picture: 130, face: 130 }, facingDown: false }, 0);
    app.draw();
  }
  for (let i = 0; i < 4; i++) sees([{ x: .3, y: .3, width: .4, height: .25, yaw: 0, roll: 0 }]);
  assert.ok(app.out.view.checks.every((c) => c.state === 'ok'));
  sees([]);
  assert.ok(!app.out.view.checks.some((c) => c.state === 'ok'));
  sees([]);
  assert.equal(app.out.view.checks.find((c) => c.code === 'IN_FRAME').state, 'fix');
  options.running = 'answer'; app.draw();
  assert.deepEqual([keeping.log, looking.log], [[true], [false, 'stopped']]);
  keeping.onReading({ picture: 'ok', faces: [], light: { picture: 130, face: 130 }, facingDown: false }, 3000);
  app.draw();
  assert.equal(app.out.tip.code, 'NOBODY');
  assert.match(app.out.tip.text, /cannot see you/);
  options.running = 'look'; app.draw();
  assert.deepEqual([keeping.log, looking.log], [[true, 'stopped'], [false, 'stopped', false]]);
  await app.settle();
  assert.deepEqual(asked, ['s'], 'what the review saw is asked for as an answer starts, and only then');
});
const screenFile = (name) => fs.readFileSync(path.join(__dirname, '../screens/interview', name + 'Screen.tsx'), 'utf8');
test('only answer recordings keep photos, and both screens show branding', () => {
  const source = screenFile('VideoInterview');
  assert.match(source, /running: isRecording \? 'answer' : 'look',/);
  assert.match(source, /const status = live\.view\.camera;/);
  assert.match(source, /styles\.top}>\s*<GlassBrand \/>/);
  assert.match(screenFile('VideoSetup'), /styles\.frameTop}>\s*<GlassBrand \/>/);
});
test('switching to audio is only offered as a fallback', () => {
  const source = screenFile('VideoInterview');
  assert.doesNotMatch(source, /turn (the camera|it) off/i);
  assert.equal(source.match(/switchToAudio/g).length, 2);
});

// The client, 2026-12-25: two minutes a question, from the server. Practice on the report has its own timer.
test('no mock interview screen promises more than two minutes', () => {
  const source = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  assert.match(source('screens/interview/PracticeAnswer.tsx'), /120_000\);[^]*up to two minutes/);
  assert.match(source('services/api/errorMessages.ts'), /between 1 second and 2 minutes long/);
  assert.match(source('screens/interview/VideoSetupScreen.tsx'), /A short tip every minute or two while you answer\./);
  for (const file of ['screens/interview/VideoSetupScreen.tsx', 'hooks/useInterviewSession.ts', 'services/api/interview.ts', 'services/api/errorMessages.ts']) {
    assert.doesNotMatch(source(file), /(3|three) minutes|\b180\b/, file);
  }
});

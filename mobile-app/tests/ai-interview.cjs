// An employer's AI Interview on the phone (2026-12-24): how a student is
// invited, what they agree to, and what they are told on the way through.
/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, mount, names, open, plain, textOf, words } = require('./support/screens.cjs');

const ID = '0b0c1e0e-1a2b-4c3d-8e4f-0123456789ab';
const DAY = 86_400_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const interviewWords = load('utils/interviewWords.ts', {});
const tokens = load('theme/tokens.ts', {});
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const consent = (kind) => ({
  kind, version: `${kind}-1`,
  statements: ['Your answers are recorded.', 'Asha Textiles will receive the recordings.'],
  confirmations: kind === 'VIDEO' ? ['I am 18 or older', 'I agree to being recorded'] : ['I agree to being recorded'],
});
const invited = (more = {}) => ({
  id: ID, state: 'INVITED', offered_kind: 'VIDEO', kind: null, job_id: 'j', job_title: 'Store Manager',
  employer_name: 'Asha Textiles', employer_logo_url: null, invited_at: at(-DAY), expires_at: at(6 * DAY), finish_by: null,
  submitted_at: null, consents: [consent('AUDIO'), consent('VIDEO')], questions_total: 6, answer_seconds: 120, read_seconds: 30,
  finish_hours: 24, can_continue: false, questions: [], resume_at: null, ...more,
});
const started = (more = {}) => invited({
  state: 'STARTED', kind: 'VIDEO', can_continue: true, finish_by: at(DAY / 2),
  questions: [{ index: 0, prompt: 'Q', state: 'STORED' }, { index: 1, prompt: 'Q', state: 'ASKED' }], ...more,
});
const refusal = (code) => Object.assign(new Error(code), { code });
const native = {
  ...Object.fromEntries(['ActivityIndicator', 'Image', 'Pressable', 'RefreshControl', 'ScrollView', 'Text', 'View'].map((n) => [n, n])),
  StyleSheet: { create: (s) => s, hairlineWidth: 0.5, absoluteFill: {} }, useWindowDimensions: () => ({ height: 800, width: 390 }),
  Platform: { OS: 'android' },
};
const glass = {
  '@/components/interview/GlassPanel': { GlassPanel: 'GlassPanel', Glass: {} },
  '@/components/interview/GlassBrand': { GlassBrand: 'GlassBrand' },
  '@/components/interview/GlassButton': { GlassButton: 'GlassButton' },
  '@/components/interview/CameraFrame': { CameraFrame: 'CameraFrame' },
};
const pressIn = (nodes, label) => {
  const target = nodes.find((node) => node.props?.onPress && (node.props.label === label || node.props.accessibilityLabel === label || words(node) === label));
  assert.ok(target, `missing "${label}"`);
  assert.ok(!target.props.disabled && !target.props.busy, `"${label}" cannot be pressed`);
  return target.props.onPress();
};

// Ways in -------------------------------------------------------------------

test('a notification opens the interview it is about, and the list without one', () => {
  const routes = load('services/notifications/destination.ts', {});
  const invitation = { kind: 'AI_INTERVIEW', id: ID };
  assert.deepEqual(plain(routes.parseDestination(invitation)), invitation);
  assert.deepEqual(plain(routes.routeForDestination(invitation)), { pathname: '/ai-interview', params: { id: ID } });
  assert.equal(routes.routeForDestination({ kind: 'AI_INTERVIEW' }), '/ai-interviews');
  for (const code of ['INVITED', 'REMINDER', 'CANCELLED', 'EXPIRED']) {
    assert.equal(routes.routeForTemplate(`IN_APP_AI_INTERVIEW_${code}`), '/ai-interviews');
  }
  assert.deepEqual(plain(routes.routeForTemplate('IN_APP_INTERVIEW_INVITATION')), { pathname: '/board', params: { view: 'applications' } });
  for (const file of ['app/ai-interview.tsx', 'app/ai-interviews.tsx']) assert.ok(fs.existsSync(path.join(__dirname, '..', file)), file);
  assert.match(read('app/ai-interview.tsx'), /useLocalSearchParams<\{ id/);
});

function waysIn(items) {
  const went = [];
  const parts = load('components/ai-interview/WaysIn.tsx', {
    react: { __esModule: true, default: {} }, 'react-native': native, 'phosphor-react-native': names,
    'expo-router': { useRouter: () => ({ push: (to) => went.push(plain(to)) }) },
    '@/hooks/useMyAiInterviews': { useMyAiInterviews: () => ({ items }) },
    '@/theme/tokens': tokens, '@/utils/interviewWords': interviewWords,
  });
  return { ...parts, went };
}

test('an application shows its own latest invitation', () => {
  const older = invited({ id: 'old', state: 'EXPIRED', invited_at: at(-20 * DAY) });
  const { ApplicationInterview, went } = waysIn([older, invited(), invited({ id: 'other', job_id: 'k' })]);
  const nodes = open(ApplicationInterview({ jobId: 'j' }));
  assert.match(textOf(nodes), /You are invited to an AI Interview\nStart by /);
  nodes.find((node) => node.props.onPress).props.onPress();
  assert.deepEqual(went, [{ pathname: '/ai-interview', params: { id: ID } }]);
  assert.equal(ApplicationInterview({ jobId: 'none' }), null);
  assert.equal(waysIn(null).ApplicationInterview({ jobId: 'j' }), null);
  assert.match(textOf(open(waysIn([started()]).ApplicationInterview({ jobId: 'j' }))), /Finish your AI Interview/);
  assert.match(textOf(open(waysIn([invited({ state: 'SUBMITTED' })]).ApplicationInterview({ jobId: 'j' }))), /Your AI Interview\nYour interview was sent to Asha Textiles\./);
});

test('the Invites page says how many are waiting, and nothing to somebody never invited', () => {
  const text = (items) => textOf(open(waysIn(items).InterviewInvitations()));
  assert.match(text([invited(), started(), invited({ state: 'DECLINED' })]), /2 AI Interviews are waiting for you/);
  assert.match(text([invited()]), /1 AI Interview is waiting for you/);
  assert.match(text([invited({ state: 'SUBMITTED' })]), /Your AI Interviews/);
  assert.equal(waysIn([]).InterviewInvitations(), null);
  assert.equal(waysIn(null).InterviewInvitations(), null);
  assert.match(read('screens/board/InvitesScreen.tsx'), /<InterviewInvitations \/>/);
  assert.match(read('screens/board/ApplicationDetailScreen.tsx'), /<ApplicationInterview jobId=\{app\.job_id\} \/>/);
});

function listScreen(result) {
  const went = [];
  const { AiInterviewsScreen } = load('screens/ai-interview/AiInterviewsScreen.tsx', {
    react: { __esModule: true, default: {} }, 'react-native': native, 'phosphor-react-native': names,
    'expo-router': { useRouter: () => ({ push: (to) => went.push(plain(to)) }) },
    'react-native-safe-area-context': names, '@/components/CompanyMonogram': { CompanyMonogram: 'CompanyMonogram' },
    '@/hooks/useMyAiInterviews': { useMyAiInterviews: () => ({ refreshing: false, onRefresh: () => went.push('again'), error: null, items: null, ...result }) },
    '@/services/api/aiInterviews': { aiInterviewError: (_, fallback) => fallback },
    '@/theme/tokens': tokens, '@/utils/interviewWords': interviewWords,
  });
  const nodes = open(AiInterviewsScreen({ onBack() {} }));
  return { nodes, went, text: textOf(nodes) };
}

test('the list puts what needs an answer first', () => {
  const { text, nodes, went } = listScreen({ items: [invited({ state: 'SUBMITTED', job_title: 'Sent job' }), invited(), started({ job_title: 'Half done' })] });
  assert.ok(text.indexOf('Store Manager') < text.indexOf('Sent job') && text.indexOf('Half done') < text.indexOf('Sent job'));
  assert.match(text, /Invited/);
  assert.match(text, /Not finished/);
  nodes.find((node) => node.props.accessibilityLabel?.startsWith('Store Manager')).props.onPress();
  assert.deepEqual(went, [{ pathname: '/ai-interview', params: { id: ID } }]);
});

test('the list says when there are none, and when it could not be read', () => {
  assert.match(listScreen({ items: [] }).text, /No invitations yet/);
  const failed = listScreen({ error: new Error('x') });
  assert.match(failed.text, /could not be loaded/);
  pressIn(failed.nodes, 'Try again');
  assert.deepEqual(failed.went, ['again']);
  assert.ok(listScreen({}).nodes.some((node) => node.type === 'ActivityIndicator'));
});

// Reading and agreeing --------------------------------------------------------

async function openPage({ interview = invited(), start, decline } = {}) {
  const log = { started: [], declined: 0, loaded: 0, went: [], alerts: [], asked: [] };
  const server = { interview };
  const app = mount(() => Screen({ id: ID, onBack: () => log.went.push('back') }));
  const parts = (file, more) => load(file, {
    react: app.React, 'react-native': { ...native, BackHandler: { addEventListener: (_, cb) => { log.back = cb; return { remove() {} }; } } },
    'phosphor-react-native': names, 'react-native-safe-area-context': names, '@/theme/tokens': tokens, 'expo-router': { Stack: { Screen: 'StackScreen' } }, ...more,
  });
  const { ConsentStep } = parts('components/ai-interview/ConsentStep.tsx', { './SetupPage': parts('components/ai-interview/SetupPage.tsx', {}) });
  const { AiInterviewScreen: Screen } = parts('screens/ai-interview/AiInterviewScreen.tsx', {
    'expo-router': { useRouter: () => ({ replace: (to) => log.went.push(plain(to)) }), Stack: { Screen: 'StackScreen' } },
    'expo-camera': { useCameraPermissions: () => [null, async () => { log.asked.push('camera'); }] },
    '@/components/CompanyMonogram': { CompanyMonogram: 'CompanyMonogram' },
    '@/components/ai-interview/ConsentStep': { ConsentStep: (props) => { log.consent = props; return { type: 'ConsentStep', props: {} }; } },
    '@/components/ai-interview/SetupPage': parts('components/ai-interview/SetupPage.tsx', {}),
    '@/components/ai-interview/InterviewRoom': { InterviewRoom: 'InterviewRoom' },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (...args) => log.alerts.push(args) } },
    '@/hooks/useScreenRefresh': { useScreenRefresh: (load, options) => { log.comeBack = load; if (!log.focused && options?.skipFirstFocus === false) { log.focused = true; void load(); } return { refreshing: false, onRefresh: load }; } },
    '@/services/api/aiInterviews': {
      getMyAiInterview: async () => { log.loaded += 1; if (server.error) throw server.error; return server.interview; },
      startAiInterview: async (...args) => { log.started.push(plain(args)); if (start) return start(); return started(); },
      declineAiInterview: async () => { log.declined += 1; if (decline) throw decline; server.interview = invited({ state: 'DECLINED' }); return server.interview; },
      aiInterviewError: (_, fallback) => fallback, codeOf: (error) => error?.code ?? '',
    },
    '@/utils/interviewWords': interviewWords,
  });
  app.draw(); await app.settle();
  const nodes = () => open(app.out);
  return {
    app, log, server, nodes, text: () => textOf(nodes()), ConsentStep,
    room: () => nodes().find((node) => node.type === 'InterviewRoom')?.props,
    // Drawn again each time, so what the agreement was last given is current.
    press: async (label) => { await pressIn(nodes(), label); await app.settle(); nodes(); },
    act: async (fn) => { const out = await fn(); await app.settle(); nodes(); return out; },
  };
}

test('an invitation says what it is, what it costs and what cannot be undone', async () => {
  const page = await openPage();
  const text = page.text();
  assert.match(text, /Asha Textiles invites you to an AI Interview/);
  assert.match(text, /For Store Manager/);
  assert.match(text, /There are 6 questions, one at a time\. It takes 15 minutes at most\./);
  assert.match(text, /You cannot record it again/);
  assert.match(text, /It is free for you/);
  assert.match(text, /Start by /);
  assert.doesNotMatch(text, /photo|picture|frame|snapshot/i);
});

test('agreeing comes before the camera, and the camera before starting', async () => {
  const page = await openPage();
  await page.press('Get ready');
  assert.equal(page.log.consent.consent.version, 'VIDEO-1');
  assert.deepEqual(page.log.asked, []);
  await page.act(() => page.log.consent.onAgree());
  assert.deepEqual(page.log.asked, ['camera']);
  assert.deepEqual(page.log.started, []);
  const live = await page.act(() => page.room().onStart());
  assert.equal(live.state, 'STARTED');
  assert.deepEqual(page.log.started, [[ID, 'VIDEO', 'VIDEO-1']]);
});

test('someone under 18, or without a camera, can answer in audio', async () => {
  const page = await openPage();
  await page.press('Get ready');
  assert.equal(page.log.consent.canChooseAudio, true);
  await page.act(() => page.log.consent.onChooseAudio());
  assert.equal(page.log.consent.consent.version, 'AUDIO-1');
  assert.equal(page.log.consent.canChooseAudio, false);
  await page.act(() => page.log.consent.onAgree());
  assert.deepEqual(page.log.asked, []);
  assert.equal(page.room().kind, 'AUDIO');
  await page.act(() => page.room().onStart());
  assert.deepEqual(page.log.started, [[ID, 'AUDIO', 'AUDIO-1']]);
});

test('a camera that will not work can be left for audio, only before starting', async () => {
  const page = await openPage();
  await page.press('Get ready');
  await page.act(() => page.log.consent.onAgree());
  await page.act(() => page.room().onUseAudio());
  assert.equal(page.log.consent.consent.kind, 'AUDIO');

  const again = await openPage({ interview: started() });
  await again.press('Continue interview');
  assert.equal(again.room().onUseAudio, undefined);
});

test('words that changed are read and agreed to again', async () => {
  const page = await openPage({ start: () => { throw refusal('ai_interview_consent_changed'); } });
  await page.press('Get ready');
  await page.act(() => page.log.consent.onAgree());
  assert.equal(await page.act(() => page.room().onStart()), null);
  assert.match(page.log.consent.notice, /words have changed/);
  assert.equal(page.log.loaded, 2);
});

test('an invitation that closed meanwhile says so, and a lost connection can be tried again', async () => {
  const page = await openPage({ start: () => { page.server.interview = invited({ state: 'CANCELLED' }); throw refusal('ai_interview_not_open'); } });
  await page.press('Get ready');
  await page.act(() => page.log.consent.onAgree());
  await page.act(() => page.room().onStart());
  assert.match(page.text(), /This invitation was closed/);

  const offline = await openPage({ start: () => { throw new Error('offline'); } });
  await offline.press('Get ready');
  await offline.act(() => offline.log.consent.onAgree());
  await offline.act(() => offline.room().onStart());
  assert.match(offline.room().error, /could not be started/);
});

test('coming back goes straight on, with nothing to agree to twice', async () => {
  const page = await openPage({ interview: started() });
  assert.match(page.text(), /Continue your interview with Asha Textiles/);
  assert.match(page.text(), /1 of 6 questions answered/);
  assert.doesNotMatch(page.text(), /Decline/);
  await page.press('Continue interview');
  assert.deepEqual(page.log.asked, ['camera']);
  assert.equal((await page.act(() => page.room().onStart())).id, ID);
  assert.deepEqual(page.log.started, []);
});

test('declining is asked about first, and cannot be undone', async () => {
  const page = await openPage();
  await page.press('Decline invitation');
  assert.equal(page.log.declined, 0);
  const [title, message, buttons] = page.log.alerts[0];
  assert.match(title, /Decline this interview\?/);
  assert.match(message, /Asha Textiles will be told.*You cannot undo this\./);
  await page.act(() => buttons.find((button) => button.text === 'Decline').onPress());
  assert.equal(page.log.declined, 1);
  assert.match(page.text(), /You declined this interview/);
});

test('an interview that was sent says so and leads to the application', async () => {
  const page = await openPage({ interview: invited({ state: 'SUBMITTED', kind: 'VIDEO', questions: [{ index: 0, prompt: 'Q', state: 'STORED' }] }) });
  assert.match(page.text(), /Your interview was sent to Asha Textiles/);
  assert.match(page.text(), /You answered 1 of 6 questions/);
  await page.press('See my applications');
  assert.deepEqual(page.log.went, [{ pathname: '/board', params: { view: 'applications' } }]);
});

test('the end of the interview is read from the server', async () => {
  const page = await openPage({ interview: started() });
  await page.press('Continue interview');
  page.server.interview = invited({ state: 'SUBMITTED' });
  await page.act(() => page.room().onOver());
  assert.equal(page.room(), undefined);
  assert.match(page.text(), /Your interview was sent to Asha Textiles/);
});

test('swiping back never closes an interview that is running', async () => {
  const page = await openPage({ interview: started() });
  const swipe = () => page.nodes().find((node) => node.type === 'StackScreen').props.options.gestureEnabled;
  assert.equal(swipe(), true);
  await page.press('Continue interview');
  assert.equal(swipe(), false);
});

test('an interview that could not be opened can be tried again', async () => {
  const page = await openPage();
  const broken = await openPage({ interview: null });
  assert.ok(broken.nodes().some((node) => node.type === 'ActivityIndicator'));
  page.server.error = new Error('offline');
  await page.act(() => page.log.comeBack());
  assert.match(page.text(), /invites you/, 'what was read stays on the screen');
});

test('no box is ticked beforehand, and every box is needed', async () => {
  const { ConsentStep } = await openPage();
  let agreed = 0;
  const app = mount(() => Step({ consent: consent('VIDEO'), company: 'Asha Textiles', canChooseAudio: true, notice: null, onAgree: () => { agreed += 1; }, onChooseAudio() {}, onBack() {} }));
  const own = (file, more) => load(file, { react: app.React, 'react-native': { ...native, BackHandler: { addEventListener: () => ({ remove() {} }) } }, 'phosphor-react-native': names, 'react-native-safe-area-context': names, '@/theme/tokens': tokens, 'expo-router': { Stack: { Screen: 'StackScreen' } }, ...more });
  const { ConsentStep: Step } = own('components/ai-interview/ConsentStep.tsx', { './SetupPage': own('components/ai-interview/SetupPage.tsx', {}) });
  assert.equal(typeof ConsentStep, 'function');
  app.draw();
  const nodes = () => open(app.out);
  const boxes = () => nodes().filter((node) => node.props.accessibilityRole === 'checkbox');
  assert.match(textOf(nodes()), /What Asha Textiles will receive/);
  assert.deepEqual(boxes().map((box) => box.props.accessibilityState.checked), [false, false]);
  pressIn(nodes(), 'Agree and continue'); app.draw();
  assert.equal(agreed, 0);
  assert.match(textOf(nodes()), /Tick every box to continue\./);
  boxes()[0].props.onPress(); app.draw();
  boxes()[1].props.onPress(); app.draw();
  pressIn(nodes(), 'Agree and continue');
  assert.equal(agreed, 1);
});

// Getting ready ---------------------------------------------------------------

async function openCheck({ levels, granted = true, canAskAgain = true, prepare } = {}) {
  const log = { deleted: [], calls: [], on: true };
  let reading = 0;
  const recorder = {
    uri: 'file:///sample.m4a', recording: false,
    prepareToRecordAsync: async () => { log.calls.push('prepare'); if (prepare) prepare(); },
    record() { recorder.recording = true; },
    stop: async () => { log.calls.push('stop'); recorder.recording = false; },
    getStatus: () => ({ isRecording: recorder.recording, metering: typeof levels === 'function' ? levels(reading++) : levels }),
  };
  let hook;
  const app = mount(() => hook(recorder, log.on));
  hook = load('hooks/useMicrophoneCheck.ts', {
    react: app.React, 'react-native': { AppState: { addEventListener: (_, cb) => { log.goes = cb; return { remove() {} }; } } },
    'expo-audio': { setAudioModeAsync: async () => {}, requestRecordingPermissionsAsync: async () => ({ granted: log.granted ?? granted, canAskAgain }) },
    '@/screens/interview/voiceRecording': { VOICE_RECORDING: {} },
    '@/utils/interviewTake': { deleteRecording: (uri) => log.deleted.push(uri) },
  }, { setTimeout: (fn) => setTimeout(fn, 0) }).useMicrophoneCheck;
  const look = async (times = 1) => { for (let i = 0; i < times * 12; i += 1) { app.draw(); await new Promise((done) => setTimeout(done, 2)); } app.draw(); };
  return { app, log, recorder, look };
}

test('a voice is heard, and what was recorded to hear it is deleted', async () => {
  const { app, log, look } = await openCheck({ levels: -20 });
  await look();
  assert.equal(app.out.heard, true);
  assert.deepEqual(log.calls, ['prepare', 'stop']);
  assert.deepEqual(log.deleted, ['file:///sample.m4a']);
});

test('a quiet room or one knock on the table is not a voice', async () => {
  for (const levels of [-70, (n) => (n === 2 ? -10 : -70)]) {
    const { app, look } = await openCheck({ levels });
    await look();
    assert.equal(app.out.heard, false);
    app.close();
  }
});

test('a phone that cannot measure sound does not lock the student out', async () => {
  const { app, look } = await openCheck({ levels: undefined });
  await look(4);
  assert.equal(app.out.heard, true);
});

test('a microphone switched off in Settings is said, and noticed when it is allowed', async () => {
  const { app, log, look } = await openCheck({ levels: -20, granted: false, canAskAgain: false });
  await look();
  assert.equal(app.out.access, 'off');
  assert.equal(app.out.settings, true);
  log.granted = true;
  log.goes('active');
  await look();
  assert.equal(app.out.heard, true);
});

test('a microphone another app holds can be tried again', async () => {
  let busy = true;
  const { app, look } = await openCheck({ levels: -20, prepare: () => { if (busy) throw new Error('busy'); } });
  await look();
  assert.equal(app.out.access, 'failed');
  busy = false;
  app.out.retry();
  await look();
  assert.equal(app.out.heard, true);
});

function ready(props) {
  const log = [];
  const app = mount(() => GetReady({ kind: 'VIDEO', level: () => -60, resuming: false, busy: false, error: null, onStart: () => log.push('start'), onBack: () => log.push('back'),
    ...props, check: { heard: false, access: 'on', settings: false, retry: () => log.push('retry'), ...props?.check } }));
  const { GetReady } = load('components/ai-interview/GetReady.tsx', {
    react: app.React, 'react-native': { ...native, Linking: { openSettings: async () => log.push('settings') } }, 'phosphor-react-native': names, ...glass,
    './VoiceRings': { VoiceRings: 'VoiceRings' },
  });
  app.draw();
  return { app, log, nodes: () => open(app.out), text: () => textOf(open(app.out)) };
}

test('it does not start until the microphone has heard them', () => {
  const quiet = ready();
  assert.match(quiet.text(), /Say hello, so we know your microphone works\./);
  pressIn(quiet.nodes(), 'Start interview'); quiet.app.draw();
  assert.deepEqual(quiet.log, []);
  assert.match(quiet.text(), /We have not heard you yet/);
  const heard = ready({ check: { heard: true }, kind: 'AUDIO', resuming: true });
  assert.match(heard.text(), /Check your microphone\n[^]*We can hear you\./);
  pressIn(heard.nodes(), 'Continue interview');
  assert.deepEqual(heard.log, ['start']);
});

test('a microphone that is off leads to the way to allow it', () => {
  const off = ready({ check: { access: 'off', settings: true } });
  assert.match(off.text(), /Microphone access is off/);
  pressIn(off.nodes(), 'Open settings');
  const ask = ready({ check: { access: 'off' } });
  pressIn(ask.nodes(), 'Allow microphone');
  const failed = ready({ check: { access: 'failed' } });
  assert.match(failed.text(), /did not start/);
  pressIn(failed.nodes(), 'Try again');
  assert.deepEqual([off.log, ask.log, failed.log], [['settings'], ['retry'], ['retry']]);
});

// The interview ---------------------------------------------------------------

function stage(view, more = {}) {
  const log = [];
  const app = mount(() => QuestionStage({
    kind: 'VIDEO', interview: started(), level: () => -60, onLeave: () => log.push('leave'), ...more,
    run: { leftMs: 100_000, wholeMs: 120_000, canFinish: true, speaking: false, notice: null, startNow: async () => log.push('start'), finish: () => log.push('finish'), ...more.run,
      view: { phase: 'answering', question: { index: 1, prompt: 'Why this job?', state: 'ASKED' }, turn: 1, redo: false, stored: 1, unsent: [], waiting: false, ...view } },
  }));
  const { QuestionStage } = load('components/ai-interview/QuestionStage.tsx', {
    react: app.React, 'react-native': native, 'phosphor-react-native': names, ...glass,
    '@/components/interview/QuestionAudioPlayer': { QuestionAudioPlayer: 'QuestionAudioPlayer' },
    '@/services/api/aiInterviews': { getQuestionVoice: 'voice' }, '@/utils/interviewWords': interviewWords,
    './TimeRing': { TimeRing: 'TimeRing' }, './VoiceRings': { VoiceRings: 'VoiceRings' },
  });
  app.draw();
  const nodes = open(app.out);
  return { log, nodes, text: textOf(nodes), voice: nodes.find((node) => node.type === 'QuestionAudioPlayer')?.props };
}

test('reading, answering and hurrying each say what comes next', () => {
  const reading = stage({ phase: 'reading' }, { run: { speaking: true } });
  assert.match(reading.text, /Question 2 of 6/);
  assert.match(reading.text, /Why this job\?/);
  assert.match(reading.text, /Read the question\nRecording starts by itself when the time is up\./);
  pressIn(reading.nodes, 'Start answering now');
  const answering = stage({});
  assert.match(answering.text, /Recording your answer\nThe next question comes when you finish or the time runs out\./);
  pressIn(answering.nodes, 'I have finished');
  assert.match(stage({}, { run: { leftMs: 20_000 } }).text, /Less than 30 seconds left\./);
  assert.deepEqual([reading.log, answering.log], [['start'], ['finish']]);
});

test('the question is read aloud only while it is being read', () => {
  const video = stage({ phase: 'reading' }, { run: { speaking: true } }).voice;
  assert.deepEqual([video.load, video.index, video.keepMicrophone], ['voice', 1, true]);
  assert.equal(stage({ phase: 'reading' }, { kind: 'AUDIO', run: { speaking: true } }).voice.keepMicrophone, false);
  assert.equal(stage({ phase: 'reading' }).voice, undefined);
  assert.equal(stage({}).voice, undefined);
});

test('an answer that has not arrived is said to be safe', () => {
  assert.match(stage({ unsent: [0], waiting: true }).text, /Answer 1 has not reached us yet\. It is safe on this phone and we keep trying\./);
  assert.match(stage({ unsent: [0] }).text, /Sending answer 1/);
  const last = stage({ phase: 'sending', question: null, stored: 4, unsent: [4, 5] }).text;
  assert.match(last, /Sending your last answers to Asha Textiles\nKeep the app open until it is done\./);
  assert.match(stage({ phase: 'preparing', question: null, stored: 0 }).text, /Preparing your first question/);
  assert.match(stage({ phase: 'preparing', question: null }).text, /Preparing your next question/);
});

test('why a question came back is said', () => {
  assert.match(stage({ phase: 'reading', redo: true }).text, /could not be used\. Please answer it once more\./);
  assert.match(stage({ phase: 'reading' }, { run: { notice: 'You left.' } }).text, /You left\./);
});

test('nothing in the interview speaks of pictures, or judges how they look', () => {
  for (const file of ['components/ai-interview/QuestionStage.tsx', 'components/ai-interview/GetReady.tsx', 'components/ai-interview/InterviewRoom.tsx', 'components/ai-interview/ConsentStep.tsx', 'screens/ai-interview/AiInterviewScreen.tsx']) {
    const shown = read(file).replace(/\/\*[^]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(shown, /\b(photo|snapshot|posture|eye contact|cheat)/i, file);
  }
});

async function openRoom({ kind = 'VIDEO', view = { phase: 'answering', unsent: [] }, start = async () => started() } = {}) {
  const log = { alerts: [], back: 0, took: [] };
  const app = mount(() => InterviewRoom({ interview: invited(), kind, error: null, onStart: start, onBack: () => { log.back += 1; }, onOver() {}, onUseAudio() {} }));
  const camera = { isCamera: true };
  const { InterviewRoom } = load('components/ai-interview/InterviewRoom.tsx', {
    react: app.React,
    'react-native': { ...native, BackHandler: { addEventListener: (_, cb) => { log.hardware = cb; return { remove() {} }; } } },
    'expo-audio': { useAudioRecorder: () => ({ getStatus: () => ({ metering: -30 }) }) },
    'expo-linear-gradient': names, 'expo-status-bar': names, 'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (...args) => log.alerts.push(args) } },
    '@/components/interview/CameraStage': { CameraStage: 'CameraStage' },
    '@/hooks/useAiInterviewRun': { useAiInterviewRun: (options) => { log.run = options; return { view }; } },
    '@/hooks/useMicrophoneCheck': { useMicrophoneCheck: (_, on) => { log.checking = on; return { heard: true }; } },
    '@/screens/interview/voiceRecording': { VOICE_RECORDING: {} },
    '@/utils/interviewTake': { cameraTake: async (cam) => log.took.push(cam === camera ? 'camera' : 'nothing'), voiceTake: async () => log.took.push('voice') },
    '@/utils/interviewWords': interviewWords,
    './GetReady': { GetReady: 'GetReady' }, './QuestionStage': { QuestionStage: 'QuestionStage' },
  });
  app.draw();
  const find = (type) => open(app.out).find((node) => node.type === type)?.props;
  if (kind === 'VIDEO') { find('CameraStage').cameraRef.current = camera; find('CameraStage').recording.onReady(); app.draw(); }
  return { app, log, find, go: async () => { await find('GetReady').onStart(); await app.settle(); } };
}

test('the microphone joins the camera before the interview starts, not at the first answer', async () => {
  let answer;
  const room = await openRoom({ start: () => new Promise((done) => { answer = done; }) });
  assert.equal(room.find('CameraStage').recording.muted, true, 'the sound check has it');
  assert.equal(room.log.checking, true);
  void room.find('GetReady').onStart();
  await room.app.settle();
  assert.equal(room.find('CameraStage').recording.muted, false);
  assert.equal(room.log.checking, false);
  answer(started());
  await room.app.settle();
  assert.ok(room.find('QuestionStage'));
  await room.log.run.take(120_000, {});
  assert.deepEqual(room.log.took, ['camera']);
});

test('a camera that stops holds the reading time until it is back', async () => {
  const room = await openRoom();
  await room.go();
  assert.equal(room.log.run.ready, true);
  room.find('CameraStage').recording.onLost(); room.app.draw();
  assert.equal(room.log.run.ready, false);
  assert.equal(room.find('CameraStage').onUseAudio, undefined, 'a started interview keeps its kind');
});

test('audio needs no camera', async () => {
  const room = await openRoom({ kind: 'AUDIO' });
  assert.equal(room.find('CameraStage'), undefined);
  await room.go();
  assert.equal(room.log.run.ready, true);
  await room.log.run.take(120_000, {});
  assert.deepEqual(room.log.took, ['voice']);
});

test('leaving says exactly what is lost, and the back button asks too', async () => {
  const room = await openRoom({ view: { phase: 'answering', unsent: [0] } });
  assert.equal(room.log.hardware(), true);
  assert.equal(room.log.back, 1, 'nothing to lose before it starts');
  await room.go();
  assert.equal(room.log.hardware(), true);
  assert.equal(room.log.back, 1);
  const [title, message, buttons] = room.log.alerts[0];
  assert.equal(title, 'Leave this interview?');
  assert.match(message, /This answer is lost\. You will be asked the question again, and Asha Textiles can see that you started it twice\./);
  assert.match(message, /Answer 1 has not been sent yet\. If you leave now, you will be asked again\./);
  assert.match(message, /You can come back until /);
  buttons.find((button) => button.text === 'Leave').onPress();
  assert.equal(room.log.back, 2);
});

// Asking the server -----------------------------------------------------------

function service({ reply, put } = {}) {
  const asked = [];
  const sent = [];
  class ApiError extends Error { constructor(code, status = 409) { super(code); this.code = code; this.status = status; this.problem = { title: `title ${code}` }; } }
  const api = load('services/api/aiInterviews.ts', {
    'react-native': native,
    './client': { ApiError, apiRequest: async (url, options = {}) => { asked.push([options.method ?? 'GET', url, options.body && plain(options.body)]); return reply ? reply(url, ApiError) : { url: 'https://store/x', max_bytes: 1 }; } },
    './interview': { putInterviewAudio: async (...args) => { sent.push(plain(args)); if (put) put(); } },
    '@/utils/interviewWords': interviewWords,
  });
  return { api, asked, sent, ApiError };
}

test('an answer is stored first and then declared, as sound or as video', async () => {
  for (const [kind, mime] of [['VIDEO', 'video/mp4'], ['AUDIO', 'audio/mp4']]) {
    const { api, asked, sent } = service();
    await api.sendAnswer(ID, { index: 2, uri: 'file:///a', durationMs: 9_000, kind });
    assert.deepEqual(asked, [
      ['POST', `/candidate/ai-interviews/${ID}/questions/2/upload`, undefined],
      ['PUT', `/candidate/ai-interviews/${ID}/questions/2`, { duration_ms: 9_000 }],
    ]);
    assert.deepEqual(sent, [[{ url: 'https://store/x', max_bytes: 1 }, 'file:///a', mime]]);
  }
  const broken = service({ put: () => { throw new Error('refused'); } });
  await assert.rejects(() => broken.api.sendAnswer(ID, { index: 2, uri: 'a', durationMs: 9_000, kind: 'AUDIO' }));
  assert.equal(broken.asked.length, 1, 'never declared without arriving');
});

test('a refusal is understood by its code, and anything unknown is tried again', () => {
  const { api, ApiError } = service();
  assert.equal(api.whyItFailed(new ApiError('ai_interview_not_open')), 'closed');
  assert.equal(api.whyItFailed(new ApiError('answer_too_large')), 'redo');
  assert.equal(api.whyItFailed(new ApiError('ai_interview_answer_already_stored')), 'stored');
  assert.equal(api.whyItFailed(new Error('Network request failed')), 'again');
});

test('a question that cannot be read aloud is only shown', async () => {
  const quiet = service({ reply: (_, ApiError) => { throw new ApiError('interview_question_audio_unavailable', 503); } });
  assert.equal(await quiet.api.getQuestionVoice(ID, 0), null);
});

// Jobs ------------------------------------------------------------------------

test('a job with an interview says so on its card and its page', () => {
  const parts = load('components/ai-interview/AiInterviewLabel.tsx', { react: { __esModule: true, default: {} }, 'react-native': native, 'phosphor-react-native': names, '@/theme/tokens': tokens });
  const notice = (kind) => textOf(open(parts.AiInterviewNotice({ kind })));
  assert.match(notice('VIDEO'), /^AI Interview\nOnly shortlisted applicants will be invited\. It has 6 questions, and you answer each one on camera or in your own voice, for up to 2 minutes\. It is free for you/);
  assert.match(notice('AUDIO'), /you answer each one in your own voice, for up to 2 minutes/);
  assert.match(read('components/jobs/JobCard.tsx'), /job\.ai_interview \?/);
  assert.match(read('screens/profile/SavedJobsScreen.tsx'), /job\.ai_interview \?/);
  assert.match(read('screens/jobs/JobDetailScreen.tsx'), /<AiInterviewNotice kind=\{job\.ai_interview\} \/>/);
});

test('the phone asks for the microphone and camera in words that cover both kinds of interview', () => {
  const { expo } = JSON.parse(read('app.json'));
  const audio = expo.plugins.find((plugin) => plugin[0] === 'expo-audio')[1].microphonePermission;
  for (const text of [expo.ios.infoPlist.NSMicrophoneUsageDescription, expo.ios.infoPlist.NSCameraUsageDescription, audio]) {
    assert.match(text, /employer/, text);
    assert.match(text, /mock interview/, text);
  }
});


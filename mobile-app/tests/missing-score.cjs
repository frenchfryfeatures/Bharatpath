/* global __dirname */
// No score to show (2026-12-22). Three people have none, and each was told the
// same thing, "being prepared":
//   - one whose score is on its way;
//   - one who saved a resume and never asked for a score, or whose request
//     failed for good -- nothing was coming, and nobody can apply without one;
//   - one whose plan had ended.
// The app also sent the last two back to sign-up every time they opened it.
// The website's own modules are loaded here, so the two cannot drift apart.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const web = path.resolve(root, '../frontend');

function load(relative, dependencies = {}, base = root) {
  const filename = path.resolve(base, relative);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const loaded = new Module(filename, module);
  loaded.require = (name) => (name in dependencies ? dependencies[name] : require(name));
  loaded._compile(compiled, filename);
  return loaded.exports;
}
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const signUp = load('services/profile/signUpProgress.ts');
const app = load('screens/score/score-view.ts');
const site = load('features/student/score/missing-score.ts', {}, web);
const siteSignUp = load('features/student/onboarding/onboarding-status.ts', {}, web);

const saved = { current: true, confirmed: false };
const scored = { current: true, confirmed: true };
const draft = { current: false, confirmed: false };

test('who has finished signing up is the same question on the website and in the app', () => {
  for (const completed of [true, false]) {
    for (const versions of [[], [draft], [saved], [scored], [draft, { current: false, confirmed: true }]]) {
      assert.equal(
        signUp.finishedSignUp({ completed }, versions),
        siteSignUp.isStudentOnboardingComplete({ fullName: 'Asha' }, { completed }, versions),
        JSON.stringify({ completed, versions }),
      );
    }
  }
});

test('nobody who has signed up is sent back to sign-up for having no score', () => {
  const profile = { completed: true };
  assert.equal(signUp.opensHome(profile, [saved], { status: 'NOT_REQUESTED' }), true, 'saved a resume, no score asked for');
  assert.equal(signUp.opensHome(profile, [scored], null), true, 'the plan ended, or the score could not be read');
  assert.equal(signUp.opensHome(profile, [scored], { status: 'NOT_REQUESTED' }), true, 'the request failed for good');
  assert.equal(signUp.opensHome(profile, [scored], { status: 'READY' }), true);
  // A score that is on its way is waited for where it will be revealed.
  assert.equal(signUp.opensHome(profile, [scored], { status: 'PENDING' }), false);
  assert.equal(signUp.opensHome(profile, [draft], null), false, 'nothing saved yet');
  assert.equal(signUp.opensHome({ completed: false }, [scored], null), false);
});

test('a failed request says nothing about the person', () => {
  for (const status of [0, 408, 429, 500, 502, 503]) assert.equal(signUp.isTemporaryFailure({ status }), true, String(status));
  for (const status of [400, 401, 402, 403, 404, 409, 422]) assert.equal(signUp.isTemporaryFailure({ status }), false, String(status));
  assert.equal(signUp.isTemporaryFailure(new TypeError('x is not a function')), false);
  assert.equal(signUp.isTemporaryFailure(null), false);
});

/** Runs the real home route: where it sent the person, and what the page was given. */
async function openHome({ score, profile = { completed: true }, versions = [saved], cached = null }) {
  const moved = [];
  const state = [];
  let cursor = 0;
  let focus;
  let candidateScore = cached;
  const answer = (value) => async () => {
    if (value instanceof Error) throw value;
    return value;
  };
  const element = (type, props) => props;
  const router = { push: (to) => moved.push(to), replace: (to) => moved.push(to) };
  const route = load('app/home.tsx', {
    react: {
      useState: (initial) => {
        const at = cursor++;
        if (!(at in state)) state[at] = initial;
        return [state[at], (value) => { state[at] = value; }];
      },
      useCallback: (fn) => fn,
    },
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'expo-router': { useRouter: () => router, useFocusEffect: (fn) => { focus = fn; } },
    '@/services/storage/authStorage': { saveStoredCandidateScore: () => undefined },
    '@/utils/tabNavigation': { navigateToTab: () => undefined },
    '@/screens/home/HomeScreen': { HomeScreen: 'HomeScreen' },
    '@/context/AuthContext': {
      useAuthContext: () => ({
        session: { userId: 'u1' },
        candidateScore,
        refreshPhoto: async () => null,
        setCandidateScore: (value) => { candidateScore = value; },
      }),
    },
    '@/hooks/useScoreChange': { useScoreChange: () => 12 },
    '@/services/api/scoring': {
      getMyScore: answer(score), bandIndex: () => 3, bandLabel: (band) => band && 'Solid', UI_SCORE_MAX: 1000,
    },
    '@/services/api/career': { getCareerProfile: answer(profile) },
    '@/services/api/resume': { listResumeVersions: answer(versions) },
    '@/services/profile/signUpProgress': signUp,
    '@/screens/score/score-view': app,
  });
  const render = () => { cursor = 0; return route.default(); };
  render();
  focus();
  await new Promise((resolve) => setTimeout(resolve, 5));
  const page = render();
  page.onScorePress();
  return { moved: moved.slice(0, -1), page, pressed: moved.at(-1) };
}
const failure = (status) => Object.assign(new Error(String(status)), { status });
const ready = { status: 'READY', value: 827, band: 'SOLID', computed_at: '2026-12-20T00:00:00Z' };

test('the home page opens for a member, with or without a score', async () => {
  const scoredMember = await openHome({ score: ready });
  assert.deepEqual(scoredMember.moved, []);
  assert.equal(scoredMember.page.score, 827);
  assert.equal(scoredMember.page.missingScore, null);
  assert.equal(scoredMember.pressed, '/score');

  const unasked = await openHome({ score: { status: 'NOT_REQUESTED', value: null, band: null } });
  assert.deepEqual(unasked.moved, []);
  assert.equal(unasked.page.missingScore.kind, 'ask');
  assert.equal(unasked.page.bandName, undefined, 'no band without a score');
  assert.equal(unasked.pressed, '/resume-details');
});

test('a plan that has ended shows no old score, and leads to the plans', async () => {
  const ended = await openHome({ score: failure(402), cached: ready, versions: [scored] });
  assert.deepEqual(ended.moved, []);
  assert.equal(ended.page.score, undefined);
  assert.equal(ended.page.scoreGain, null);
  assert.equal(ended.page.missingScore.kind, 'membership');
  assert.equal(ended.pressed, '/subscription');
});

test('a server that is down moves nobody, and keeps the score the phone has', async () => {
  const down = await openHome({ score: failure(503), profile: failure(503), cached: ready });
  assert.deepEqual(down.moved, []);
  assert.equal(down.page.score, 827);
  assert.deepEqual((await openHome({ score: failure(0), profile: failure(0) })).moved, []);
});

test('only somebody who has not finished, or is signed out, is sent back', async () => {
  const unfinished = await openHome({ score: failure(402), profile: { completed: false }, versions: [] });
  assert.deepEqual(unfinished.moved, ['/?step=review']);
  const signedOut = await openHome({ score: failure(401), profile: failure(401), cached: ready });
  assert.deepEqual(signedOut.moved, ['/?step=review']);
});

test('opening the app follows that rule', () => {
  const index = read('app/index.tsx');
  const restore = index.split('const restoreOnboarding = async')[1].split('\n  };\n')[0];
  const home = restore.indexOf('if (opensHome(profile, versions, score))');
  assert.ok(home > 0, 'the home page is decided by opensHome');
  assert.ok(home < restore.indexOf("if (!profile.resume_file_id)"), 'before asking for another file');
  assert.ok(home < restore.indexOf("setStep('scoring')", home), 'and before waiting for a score');

  const failed = restore.split('catch (restoreErr)')[1];
  assert.ok(failed.indexOf('isTemporaryFailure(restoreErr)') > 0);
  assert.ok(
    failed.indexOf('isTemporaryFailure(restoreErr)') < failed.indexOf("setStep('review')"),
    'a server that is down never sends anyone to sign-up',
  );
  assert.match(failed, /status === 401[\s\S]*setStep\('login'\)[\s\S]*setStep\('review'\)/, 'an expired login is asked to log in');
  assert.match(failed, /Try again/);
  assert.match(failed, /Log out/, 'nobody is left on a page with no way out');

  // Home only sends back somebody who has not finished; they carry on from the
  // step they stopped at, not from the first form.
  const param = index.split("if (params.step === 'review') {")[1].split('return;')[0];
  assert.match(param, /setStep\('splash'\)/);
});

test('each missing score says what is true, and what to do about it', () => {
  assert.equal(app.missingScore('PENDING').kind, 'pending');
  assert.equal(app.missingScore('PENDING').action, null, 'there is nothing to press while it is prepared');

  const ask = app.missingScore('NOT_REQUESTED');
  assert.equal(ask.kind, 'ask');
  assert.ok(!/being prepared|on its way|soon/i.test(ask.title + ask.message), 'nothing is coming');
  assert.match(ask.message, /apply/, 'it says why a score matters');
  assert.ok(ask.action);

  const ended = app.missingScore(null, { status: 402 });
  assert.equal(ended.kind, 'membership');
  assert.ok(ended.action);

  const failed = app.missingScore(undefined, { status: 503 });
  assert.equal(failed.kind, 'unavailable');
  assert.ok(!/being prepared/i.test(failed.title + failed.message));
});

test('the website says the same words', () => {
  for (const [status, error] of [['PENDING'], ['NOT_REQUESTED'], [null, { status: 402 }], [undefined, { status: 503 }]]) {
    const { kind, title, message, action } = site.missingScore(status, error);
    assert.deepEqual({ kind, title, message, action }, { ...app.missingScore(status, error) });
  }
});

test('the paid step asks for the score people paid for, and says what it costs', () => {
  const day = '2027-01-22T10:09:03Z';
  const free = { interval_days: 0, can_confirm_now: true, next_scoring_at: null, remaining: 10, resets_at: day };
  const { paidStep, PAID_STEP } = load('services/profile/resumeStatus.ts');
  const first = paidStep(free);
  assert.equal(first.canScore, true);
  assert.match(first.note, /uses 1 of your 10 score updates/i, 'no update is spent without saying so');
  assert.match(paidStep({ ...free, remaining: 3 }).note, /1 of your 3 score updates/i);
  assert.match(paidStep({ ...free, remaining: 1 }).note, /last score update/i);
  // Not known yet, or the request failed: the server still decides.
  assert.equal(paidStep(null).canScore, true);
  assert.equal(paidStep(undefined).note, 'This uses 1 score update.');

  const none = { ...free, remaining: 0, can_confirm_now: false, next_scoring_at: day };
  assert.equal(paidStep(none).canScore, false);
  assert.match(paidStep(none).note, /22 Jan 2027/);
  assert.doesNotMatch(paidStep({ ...none, next_scoring_at: null }).note, /null|undefined|Invalid/);

  for (const window of [free, null, { ...free, remaining: 3 }, { ...free, remaining: 1 }, none, { ...none, next_scoring_at: null }]) {
    const sent = window && {
      remaining: window.remaining, canConfirmNow: window.can_confirm_now, nextScoringAt: window.next_scoring_at,
    };
    assert.deepEqual({ ...site.paidStep(sent) }, { ...paidStep(window) }, 'the website says the same');
  }
  assert.deepEqual({ ...site.PAID_STEP }, { ...PAID_STEP });
});

test('asking for the score is the main button on both, and saving alone stays a choice', () => {
  const screen = read('screens/onboarding/PaidScoringScreen.tsx');
  const page = fs.readFileSync(path.join(web, 'features/student/onboarding/components/paid-scoring-step.tsx'), 'utf8');
  assert.match(screen, /styles\.primary\b[\s\S]{0,260}start\(offer\.canScore\)/);
  assert.match(page.split('<PillButton')[1], /finish\(offer\.canScore\)/, 'the first button');
  assert.doesNotMatch(page.split('<PillButton')[1], /variant=/, 'and the filled one');
  for (const source of [screen, page]) {
    assert.match(source, /PAID_STEP\.skip\b/);
    assert.doesNotMatch(source, /Save your primary resume/);
  }
});

const site_ = (relative) => fs.readFileSync(path.join(web, relative), 'utf8');

test('a job page says why you cannot apply yet, and what to do', () => {
  const ask = app.scoreForJob('NOT_REQUESTED');
  assert.ok(ask.action, 'nothing is coming, so there is a button');
  assert.doesNotMatch(ask.title + ask.message, /being prepared|check back/i);
  assert.match(app.scoreForJob('PENDING').title, /being prepared/);
  assert.equal(app.scoreForJob('PENDING').action, null);
  // Its status could not be read: say only what is certain.
  assert.doesNotMatch(app.scoreForJob(undefined).title + app.scoreForJob(undefined).message, /being prepared|has not been scored/i);
  for (const status of ['PENDING', 'NOT_REQUESTED', undefined]) {
    assert.deepEqual({ ...site.scoreForJob(status) }, { ...app.scoreForJob(status) });
  }
  const screen = read('screens/jobs/JobDetailScreen.tsx');
  assert.match(screen, /scoreForJob\(/);
  // The page opens on the copy the phone kept, then reads the job again: a
  // score that has arrived since must open the Apply button.
  assert.match(screen, /useEffect\(\(\) => \{\s*setEligibility\(job\.eligibility\);\s*\}, \[job\]\)/);
  assert.match(site_('features/student/jobs/job-detail.tsx'), /scoreForJob\(/);
});

test('no page says a score is coming, or that we will write, when neither is known', () => {
  assert.equal(site.SCORE_NEEDED_LABEL, app.SCORE_NEEDED_LABEL);
  const pages = {
    'the app job page': read('screens/jobs/JobDetailScreen.tsx'),
    'the app job card': read('utils/jobApplicationStatus.ts'),
    'the app assistant': read('components/assistant/CareerAssistantModal.tsx'),
    'the website job page': site_('features/student/jobs/job-detail.tsx'),
    'the website job banner': site_('features/student/jobs/job-hero.tsx'),
    'the website job card': site_('features/student/components/job-card.tsx'),
  };
  for (const [name, source] of Object.entries(pages)) {
    assert.doesNotMatch(source, /notify you|let you know|still reading your resume|Score updating|Score pending|Score being prepared/i, name);
  }
  for (const name of ['the app job card', 'the app assistant', 'the website job card']) {
    assert.match(pages[name], /SCORE_NEEDED_LABEL/, name);
  }
});

test('every page that shows the score uses the same words when there is none', () => {
  for (const file of ['screens/score/ScoreScreen.tsx', 'app/you.tsx']) assert.match(read(file), /missingScore\(/, file);
  for (const file of ['features/student/home/student-home.tsx', 'features/student/profile/student-profile.tsx', 'features/student/score/score-reveal.tsx']) {
    assert.match(site_(file), /missingScore\(/, file);
    assert.doesNotMatch(site_(file), /being prepared/, file);
  }
});

test('a score that failed for good stops the waiting page and says what happened', () => {
  assert.equal(site.SCORE_FAILED, app.SCORE_FAILED);
  assert.match(app.SCORE_FAILED, /given back/, 'the update was not used up');
  for (const source of [read('screens/onboarding/ScoringScreen.tsx'), site_('features/student/onboarding/components/computing-step.tsx')]) {
    assert.match(source, /=== ['"]NOT_REQUESTED['"]/);
    assert.match(source, /SCORE_FAILED/);
  }
});

test('signing up without a score opens no score reveal and no card to share', () => {
  const index = read('app/index.tsx');
  assert.match(index, /onContinueWithoutScore=\{\(\) => setStep\('notifications'\)\}/);
  assert.match(index, /const afterNotifications = \(\) => \{\s*if \(candidateScore\?\.value != null\) setStep\('share'\);\s*else router\.replace\('\/home'\);/);
});

test('the score reveal draws no dial, and says nothing about the next band', () => {
  const reveal = read('screens/onboarding/ScoreRevealScreen.tsx');
  assert.doesNotMatch(reveal, /react-native-svg|gauge|strokeDash/i, 'design-system: no gauge, dial or arc');
  assert.doesNotMatch(reveal + read('services/api/scoring.ts'), /pointsToNextBand|nextBandLabel/);
  assert.doesNotMatch(reveal, /moves you up|\bPOINTS\b|\/ 100\b|fixes left/i, 'made-up numbers');
});

test('the home screen invents nothing about the score', () => {
  const home = read('screens/home/HomeScreen.tsx') + read('app/home.tsx');
  // "Do not show N points to next band": it explains the score (R11), and with
  // no score, or in the top band, the number was made up.
  assert.ok(!/to next band/i.test(home));
  assert.ok(!/\b28\b/.test(home.replace(/(?:[A-Za-z]+): 28,?/g, '')), 'a made-up number of points');
  assert.ok(!/\|\| 'Emerging'/.test(home), 'a band nobody has');
});

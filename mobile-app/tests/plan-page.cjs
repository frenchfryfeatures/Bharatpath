/* global __dirname */
// What the two plan pages and the score page tell a student (2026-12-24).
//
// A free order opened a payment window for ₹0. A plan that could not be read
// was called "No plan", even to a member. A member was not told that buying
// again adds to what they have. And one dropped connection took the score away.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, screen, reactNative } = require('./support/screen.cjs');

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const PLAN_ENDED = new ApiError(402, 'subscription_required', 'An active subscription is required');
const LOST = new ApiError(0, 'network_error', 'Cannot reach BharatPath. Check your connection and try again.');
const refuses = (error) => () => { throw error; };

const PLANS = [
  { code: 'ONE', period: 'MONTHLY', months: 1, price_minor: 14900, currency: 'INR' },
  { code: 'THREE', period: 'QUARTERLY', months: 3, price_minor: 39900, currency: 'INR' },
];
const NONE = { state: 'NONE', has_access: false, through_college: false, plan_code: null, current_period_end: null };
const MEMBER = { state: 'ACTIVE', has_access: true, through_college: false, plan_code: 'ONE', current_period_end: new Date(Date.now() + 10 * 86_400_000).toISOString() };
// Their own plan ended, and then their college gave them a seat.
const SEAT = { ...MEMBER, state: 'LAPSED', through_college: true };
const PLAN = 'GET /candidate/subscription';
const CHECKOUT = 'POST /candidate/subscription/checkout';

const SIGN_UP = ['screens/subscription/SubscribeScreen.tsx', 'SubscribeScreen'];
// The same page inside sign-up, where nobody has a Home to go back to (2026-12-28).
const BEFORE_HOME = [...SIGN_UP, { signUp: true }];
const PLAN_PAGE = ['screens/subscription/SubscriptionManagementScreen.tsx', 'SubscriptionManagementScreen'];
const SCORE_PAGE = ['screens/score/ScoreScreen.tsx', 'ScoreScreen'];

/** One page, on a server where the only code takes off the whole price. */
async function open([file, name, props = {}], answers = {}) {
  const server = {
    plan: NONE,
    [PLAN]: () => server.plan,
    'GET /candidate/subscription/plans': () => PLANS,
    [`${CHECKOUT}/discount-preview`]: () => ({ list_amount_minor: 14900, discount_minor: 14900, amount_minor: 0 }),
    // Nothing to pay, so the server settles it at once and there is no bank page.
    [CHECKOUT]: () => { server.plan = MEMBER; return { payment_id: 'p1', status: 'SUCCEEDED', amount_minor: 0, list_amount_minor: 14900, currency: 'INR', redirect_url: null }; },
    'GET /candidate/score/me': () => ({ status: 'READY', value: 812, band: 'STRONG', computed_at: '2026-12-01T05:00:00Z' }),
    ...answers,
  };
  const sent = [];
  const alerts = [];
  const opened = [];
  const went = [];
  const focused = new Set();
  const page = screen(() => view[name]({ onSubscribed() { opened.push('home'); }, ...props }));
  const client = {
    ApiError,
    apiRequest: async (where, { method = 'GET' } = {}) => {
      sent.push(`${method} ${where}`);
      const answer = server[`${method} ${where}`];
      assert.ok(answer, `asked for ${method} ${where}`);
      return answer();
    },
  };
  const shared = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    './CandidateCard': { CandidateCard: 'CandidateCard' },
    'react-native': reactNative,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@/hooks/useLogout': { useLogout: () => async () => { went.push('log out'); } },
    'expo-router': { useRouter: () => ({ push: (to) => went.push(typeof to === 'string' ? to : `${to.pathname}?${new URLSearchParams(to.params)}`) }), useFocusEffect: (run) => page.react.useEffect(() => { focused.add(run); run(); }, [run]) },
    '@/hooks/useScreenRefresh': { useScreenRefresh: () => ({ refreshing: false, onRefresh() {} }) },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/utils/discountCode': load('utils/discountCode.ts'),
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title, message) => alerts.push(`${title}. ${message}`) } },
    '@/services/profile/planStatus': load('services/profile/planStatus.ts'),
    '@/services/profile/signUpProgress': load('services/profile/signUpProgress.ts'),
    './score-view': load('screens/score/score-view.ts'),
    './client': client,
    '@/services/api/client': client,
  };
  shared['@/services/api/subscription'] = load('services/api/subscription.ts', shared);
  shared['@/services/api/scoring'] = { ...load('services/api/scoring.ts', shared) };
  if (props.signUp) shared['./SignUpLinks'] = load('screens/subscription/SignUpLinks.tsx', shared);
  shared['@/services/api/referrals'] = load('services/api/referrals.ts', shared);
  shared['@/screens/onboarding/CollegeReferralConsentScreen'] = load('screens/onboarding/CollegeReferralConsentScreen.tsx', shared);
  shared['@/components/layout/AppModal'] = { AppModal: 'AppModal' };
  shared['./PlanCodes'] = load('screens/subscription/PlanCodes.tsx', shared);
  const view = load(file, shared);
  await page.settle();
  return {
    page, server, sent, alerts, opened, went,
    async applyCode() {
      if (page.shows('Have a code?')) await page.press('Have a code?');
      page.all().find((node) => node.type === 'TextInput').props.onChangeText('FREE100');
      await page.settle();
      await page.press('Apply');
    },
    async pull() {
      page.all().find((node) => node.props.refreshControl).props.refreshControl.props.onRefresh();
      await page.settle();
    },
    async comeBack() { [...focused].forEach((run) => run()); await page.settle(); },
  };
}
const asMember = (answers) => ({ [PLAN]: () => MEMBER, ...answers });
const paymentWindow = (page) => page.all().find((node) => node.type === 'PaymentSheet');
const words = (node) => (Array.isArray(node) ? node.map(words).join('') : node?.props ? words(node.props.children) : ['string', 'number'].includes(typeof node) ? String(node) : '');
/** What is on the card that sells one plan, its button included. */
const card = (page, length) => page.all().filter((node) => node.type === 'View').map(words).filter((said) => said.includes(length) && said.includes(' · ₹')).at(-1);

test('signing up: a payment opens Home by itself, once', async () => {
  const { page, opened, applyCode, comeBack } = await open(BEFORE_HOME);
  assert.deepEqual(opened, []);
  await applyCode();
  await page.press('Start now');
  assert.deepEqual(opened, ['home']);
  assert.doesNotMatch(page.text(), /Start resume scoring|Choose your path/i);
  await comeBack();
  assert.deepEqual(opened, ['home']);
});

test('signing up: a seat their college gave them meanwhile opens Home when they come back', async () => {
  const { page, server, opened, sent, comeBack } = await open(BEFORE_HOME);
  const plans = () => sent.filter((request) => request.endsWith('/plans')).length;
  server.plan = SEAT;
  await comeBack();
  assert.deepEqual(opened, ['home'], page.text());
  assert.equal(plans(), 1, 'the prices were not loaded again');
  const lost = await open(BEFORE_HOME);
  lost.server[PLAN] = refuses(LOST);
  await lost.comeBack();
  assert.ok(lost.page.shows('CHOOSE YOUR PATH'), 'a check that failed changes nothing');
});

test('signing up: everything somebody who cannot reach Home may need is one press away', async () => {
  const { page, went } = await open(BEFORE_HOME);
  for (const label of ['My college is paying', 'Help and support', 'Privacy policy', 'Delete my account', 'Log out']) await page.press(label);
  assert.deepEqual(went, ['/college', '/support', '/privacy-policy', '/privacy-policy?section=your-data', 'log out']);
  const member = await open(SIGN_UP);
  assert.doesNotMatch(member.page.text(), /Log out|My college is paying/);
});

for (const [what, where, opened] of [['Signing up', SIGN_UP, 'You\'re a member'], ['The plan page', PLAN_PAGE, 'Access active']]) {
  test(`${what}: a code worth the whole price leaves nothing to pay, and the button says so`, async () => {
    const { page, applyCode } = await open(where);
    await applyCode();
    assert.ok(page.shows('Start now, nothing to pay'), page.text());
  });

  test(`${what}: a free order opens the membership without a payment window`, async () => {
    const { page, sent, applyCode } = await open(where);
    await applyCode();
    await page.press(page.shows('Start now') ? 'Start now' : 'Continue');
    assert.ok(!paymentWindow(page), 'a window to pay ₹0');
    assert.ok(page.shows(opened), page.text());
    assert.ok(!page.shows('Start now'), 'and the code is not offered again');
    assert.equal(sent.filter((request) => request === CHECKOUT).length, 1);
  });

  test(`${what}: a free order is not called a failure when the plan cannot be read after it`, async () => {
    const { page, server, sent, applyCode } = await open(where);
    await applyCode();
    const settle = server[CHECKOUT];
    server[CHECKOUT] = () => { const order = settle(); server[PLAN] = refuses(LOST); return order; };
    await page.press(page.shows('Start now') ? 'Start now' : 'Continue');
    assert.ok(!paymentWindow(page));
    assert.doesNotMatch(page.text(), /could not start|could not be started|Start now|No plan|No active/i);
    server[PLAN] = () => server.plan;
    await page.press(page.shows('Try again') ? 'Try again' : 'Retry');
    assert.ok(page.shows(opened), page.text());
    assert.equal(sent.filter((request) => request === CHECKOUT).length, 1, 'ordered once');
  });
}

for (const [what, where, opened] of [['Signing up', SIGN_UP, 'You\'re a member'], ['The plan page', PLAN_PAGE, 'Access active']]) {
  test(`${what}: closing the payment window reads the plan again, and leaves the page where it is`, async () => {
    // The bank may have answered in the seconds before they closed it.
    const { page, server } = await open(where, { [CHECKOUT]: () => ({ payment_id: 'p1', status: 'PENDING', amount_minor: 14900, list_amount_minor: null, currency: 'INR', redirect_url: 'https://bank.example/p1' }) });
    await page.press('Continue');
    let answer;
    server[PLAN] = () => new Promise((resolve) => { answer = resolve; });
    paymentWindow(page).props.onClose();
    await page.settle();
    assert.ok(!paymentWindow(page));
    assert.doesNotMatch(page.text(), /Loading/, 'nothing they were reading goes away');
    assert.ok(page.shows('3 months'), page.text());
    answer(MEMBER);
    await page.settle();
    assert.ok(page.shows(opened), page.text());
  });
}

test('a code that makes one plan free promises nothing about another', async () => {
  const signUp = await open(SIGN_UP);
  await signUp.applyCode();
  signUp.server[`${CHECKOUT}/discount-preview`] = () => new Promise(() => {}); // Its price is still being asked for.
  await signUp.page.press('3 months');
  assert.doesNotMatch(signUp.page.text(), /nothing to pay|you pay ₹0/);
  const planPage = await open(PLAN_PAGE);
  await planPage.applyCode();
  assert.match(card(planPage.page, '3 months'), /Continue · ₹399/);
});

// The codes Create your account used to ask for (2026-12-29).
const box = (page, label) => page.all().find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label);
async function type(page, label, value) {
  box(page, label).props.onChangeText(value);
  await page.settle();
}

test('signing up: the codes are behind one question, and a friend’s code is added there', async () => {
  let refused = true;
  const CLAIM = 'POST /candidate/referrals/claim';
  const closed = "A friend's code can only be added once, before your first payment.";
  const { page, sent } = await open(BEFORE_HOME, { [CLAIM]: () => { if (refused) throw new ApiError(409, 'referral_closed', closed); } });
  assert.equal(box(page, 'Friend’s referral code'), undefined);
  assert.equal(box(page, 'Discount code'), undefined);
  await page.press('Have a code?');
  assert.ok(box(page, 'Discount code') && box(page, 'College code'));
  await type(page, 'Friend’s referral code', 'bp-abcd');
  await page.press('Add');
  assert.ok(page.shows(closed), page.text());
  refused = false;
  await page.press('Add');
  assert.ok(page.shows('Your friend earns points after your first payment.'), page.text());
  assert.equal(sent.filter((request) => request === CLAIM).length, 2);
});

test('signing up: a college is linked from the plans once they agree, and its seat opens Home', async () => {
  const TERMS = 'GET /candidate/colleges/consent-terms?scope=ROSTER';
  const LINK = 'POST /candidate/colleges/link';
  const { page, server, sent, opened } = await open(BEFORE_HOME, { [TERMS]: () => ({ consent_version: 'v1', text: 'Your college may count you.' }) });
  server[LINK] = () => { server.plan = SEAT; };
  await page.press('Have a code?');
  await type(page, 'College code', 'pune24');
  await page.press('Link');
  assert.ok(page.shows('Your college may count you.'), page.text());
  await page.press('Back');
  assert.ok(!page.shows('Your college may count you.'));
  assert.ok(!sent.includes(LINK), 'nothing is linked without their yes');
  await page.press('Link');
  await page.press('I agree to these terms');
  await page.press('Link college');
  assert.deepEqual(opened, ['home'], page.text());
});

test('signing up: a friend’s or college code typed and not added holds the payment back', async () => {
  // Paying first would lose a friend their points, or pay for what a college covers.
  const { page, sent, opened } = await open(BEFORE_HOME);
  await page.press('Have a code?');
  await type(page, 'Friend’s referral code', 'BP-ABCD');
  await type(page, 'College code', 'PUNE24');
  await page.press('Continue');
  assert.ok(!sent.includes(CHECKOUT), 'nothing was ordered');
  assert.ok(page.shows('Tap Add, or clear the box, to continue.'), page.text());
  assert.ok(page.shows('Tap Link, or clear the box, to continue.'), page.text());
  await type(page, 'Friend’s referral code', '');
  await type(page, 'College code', '');
  await page.press('Continue');
  assert.equal(sent.filter((request) => request === CHECKOUT).length, 1);
  assert.deepEqual(opened, ['home'], 'the order goes through once the boxes are clear');
});

test('signing up: a code the server refused holds the payment back until it is cleared', async () => {
  const closed = "A friend's code can only be added once, before your first payment.";
  const { page, sent } = await open(BEFORE_HOME, { 'POST /candidate/referrals/claim': () => { throw new ApiError(409, 'referral_closed', closed); } });
  await page.press('Have a code?');
  await type(page, 'Friend’s referral code', 'BP-ABCD');
  await page.press('Add');
  await page.press('Continue');
  assert.ok(!sent.includes(CHECKOUT));
  assert.ok(page.shows(`${closed} Clear the box to continue.`), page.text());
});

test('an order with something to pay still opens the payment window', async () => {
  const pending = () => ({ payment_id: 'p1', status: 'PENDING', amount_minor: 14900, list_amount_minor: null, currency: 'INR', redirect_url: 'https://bank.example/p1' });
  for (const where of [SIGN_UP, PLAN_PAGE]) {
    const { page } = await open(where, { [CHECKOUT]: pending });
    await page.press('Continue');
    assert.ok(paymentWindow(page), where[1]);
  }
});

const PROMISE = 'Membership opens your Bharatpath Score and the jobs you can apply for.';

test('what a membership opens is said in one sentence, the same as on the website', async () => {
  const website = fs.readFileSync(path.resolve(__dirname, '../../frontend/features/student/onboarding/components/plans-step.tsx'), 'utf8');
  assert.ok(website.includes(PROMISE));
  const signUp = await open(SIGN_UP);
  assert.ok(signUp.page.shows(PROMISE), signUp.page.text());
  assert.ok(!signUp.page.shows('everything that builds on them'));
});

test('after paying, nobody is told that courses and interviews are included', async () => {
  const { page, alerts } = await open(PLAN_PAGE, { [CHECKOUT]: () => ({ payment_id: 'p1', status: 'PENDING', amount_minor: 14900, currency: 'INR', redirect_url: 'https://bank.example/p1' }) });
  await page.press('Continue');
  paymentWindow(page).props.onPaid(MEMBER);
  await page.settle();
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].includes(PROMISE), alerts[0]);
  assert.doesNotMatch(alerts[0], /course|interview|full access/i);
});

test('a plan that could not be read is not called no plan', async () => {
  const { page, server } = await open(PLAN_PAGE, { [PLAN]: refuses(LOST) });
  assert.ok(page.shows('We could not load your plan.'), page.text());
  assert.doesNotMatch(page.text(), /No plan|No active membership/);
  assert.ok(!page.shows('Retry'), 'one button to try again, not two');
  server[PLAN] = () => MEMBER;
  await page.press('Try again');
  assert.ok(page.shows('Access active'), page.text());
  assert.ok(!page.shows('We could not load your plan.'));
});

test('someone without a plan is still told so', async () => {
  const { page } = await open(PLAN_PAGE);
  assert.ok(page.shows('No plan') && page.shows('No active membership'), page.text());
});

test('a plan already on the page stays when a refresh cannot reach the server', async () => {
  const { page, server, pull } = await open(PLAN_PAGE, asMember());
  server[PLAN] = refuses(LOST);
  await pull();
  assert.ok(page.shows('Access active') && page.shows('Until '), page.text());
  assert.ok(page.shows('Cannot reach BharatPath'), 'and they are told');
  assert.doesNotMatch(page.text(), /No plan|We could not load your plan/);
});

const ADDS = 'Buying a plan while one is active adds its length to your current end date.';

test('a member is told that buying again adds to the plan they have, as on the website', async () => {
  const website = fs.readFileSync(path.resolve(__dirname, '../../frontend/app/(portal)/student/subscription/page.tsx'), 'utf8');
  for (const words of [ADDS, 'Current plan', '"Extend"']) assert.ok(website.includes(words), words);
  const { page } = await open(PLAN_PAGE, asMember());
  assert.ok(page.shows(ADDS), page.text());
  assert.match(card(page, '1 month'), /Current plan.*Extend · ₹149/s);
  assert.match(card(page, '3 months'), /Continue · ₹399/);
  assert.doesNotMatch(card(page, '3 months'), /Current plan|Extend/);
});

test('without a plan of their own, nothing is said to extend', async () => {
  for (const plan of [NONE, SEAT]) {
    const { page } = await open(PLAN_PAGE, { [PLAN]: () => plan });
    assert.ok(page.shows('Continue · ₹149'), page.text());
    assert.doesNotMatch(page.text(), /adds its length|Current plan|Extend/);
  }
});

const preview = (page) => page.all().find((node) => node.type === 'CandidateCard')?.props;

test('a ready score opens the card without an extra sharing step', async () => {
  const { page } = await open(SCORE_PAGE);
  assert.equal(preview(page)?.scoreNum, 812);
  assert.ok(preview(page)?.band);
  assert.equal(page.all().filter((node) => node.type === 'Pressable').length, 0);
  assert.doesNotMatch(page.text(), /point-by-point|Last computed|Continue to home|Bharatpath Score details|Update your resume/i);
});

test('the score stays when coming back to it cannot reach the server', async () => {
  const { page, server, comeBack } = await open(SCORE_PAGE);
  assert.ok((preview(page)?.scoreNum === 812), page.text());
  for (const failure of [LOST, new ApiError(503, 'unavailable', 'The server is busy')]) {
    server['GET /candidate/score/me'] = refuses(failure);
    await comeBack();
    assert.ok((preview(page)?.scoreNum === 812), page.text());
  }
});

test('the score gives way when the plan has ended', async () => {
  const { page, server, comeBack } = await open(SCORE_PAGE);
  server['GET /candidate/score/me'] = refuses(PLAN_ENDED);
  await comeBack();
  assert.ok(page.shows('See membership plans') && !(preview(page)?.scoreNum === 812), page.text());
});

test('a first visit to the score that cannot reach the server can be tried again', async () => {
  const { page, server } = await open(SCORE_PAGE, { 'GET /candidate/score/me': refuses(LOST) });
  server['GET /candidate/score/me'] = () => ({ status: 'READY', value: 812, band: 'STRONG', computed_at: null });
  await page.press('Try again');
  assert.ok((preview(page)?.scoreNum === 812), page.text());
});

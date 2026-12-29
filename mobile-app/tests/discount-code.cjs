/* global __dirname */
// A discount code that was typed but never applied. Paying used to go through
// at the full price without a word (launch test, flag 16).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
function helper() {
  const code = ts.transpileModule(read('utils/discountCode.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports });
  return module.exports;
}

test('a typed code waits until it is applied or cleared', () => {
  const { codeNotApplied } = helper();
  assert.equal(codeNotApplied('SAVE50', null), true);
  assert.equal(codeNotApplied('SAVE50', 'SAVE50'), false);
  assert.equal(codeNotApplied('   ', null), false);
  assert.equal(codeNotApplied('', null), false);
});

test('both payment screens stop before the checkout and say what to do', () => {
  assert.match(helper().APPLY_CODE_FIRST, /Tap Apply/);
  for (const [file, handler] of [['screens/subscription/SubscribeScreen.tsx', 'const handleCheckout = async'], ['screens/subscription/SubscriptionManagementScreen.tsx', 'const handleBuy = async']]) {
    const source = read(file);
    const body = source.slice(source.indexOf(handler));
    const guard = body.indexOf('codeNotApplied(discountInput, appliedCode)');
    assert.ok(guard > 0 && guard < body.indexOf('checkoutSubscription('), file);
    assert.match(body.slice(guard, guard + 160), /setDiscountError\(APPLY_CODE_FIRST\);\s*return;/, file);
  }
});

test('the discounted price names the plan it is for', () => {
  // Four plans, one code box: a bare "you pay" is wrong for three of them.
  const source = read('screens/subscription/SubscriptionManagementScreen.tsx');
  const shown = source.slice(source.indexOf('styles.discountSuccessText'), source.indexOf('styles.discountErrorText'));
  assert.match(shown, /previewPlan\.months/);
  assert.match(shown, /before you pay/);
});

/** One of the two plan pages, on a server that takes no payments, only free orders. */
async function openPlans(file, name) {
  const { load, screen, reactNative } = require('./support/screen.cjs');
  const plans = [{ code: 'MONTHLY', months: 1, price_minor: 14900 }];
  const page = screen(() => view[name]({ onSubscribed() {} }));
  const shared = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
  };
  const codes = load('screens/subscription/PlanCodes.tsx', { ...shared, '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }), '@/components/layout/AppModal': { AppModal: 'AppModal' } });
  const view = load(file, {
    './PlanCodes': codes,
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/services/api/client': { ApiError: class extends Error {} },
    '@/services/profile/planStatus': { planStatus: () => ({ open: false }), formatPlanDate: String },
    '@/utils/discountCode': helper(),
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
    '@/services/api/subscription': {
      listCandidatePlans: async () => plans,
      getCandidateSubscription: async () => ({ has_access: false }),
      previewDiscount: async () => ({ amount_minor: 0, discount_minor: 14900 }),
      checkoutSubscription: async () => { throw new Error('Payments are unavailable right now.'); },
      billingErrorMessage: (error) => error.message,
      formatMinor: (minor) => `₹${minor / 100}`,
      formatPeriodEnd: String, perMonthMinor: () => 14900, periodLabel: () => 'Monthly',
    },
  });
  await page.settle();
  return page;
}

test('a message about the last attempt goes once a code changes the price', async () => {
  for (const [file, name] of [
    ['screens/subscription/SubscribeScreen.tsx', 'SubscribeScreen'],
    ['screens/subscription/SubscriptionManagementScreen.tsx', 'SubscriptionManagementScreen'],
  ]) {
    const page = await openPlans(file, name);
    await page.press('Continue');
    assert.ok(page.shows('Payments are unavailable right now.'), `${name} says why it stopped`);

    if (page.shows('Have a code?')) await page.press('Have a code?');
    page.all().find((node) => node.type === 'TextInput').props.onChangeText('FREE');
    await page.settle();
    await page.press('Apply');
    assert.ok(!page.shows('Payments are unavailable right now.'), `${name}: the order is free now, so nothing is unavailable`);
  }
});

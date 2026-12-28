// The preferred salary on Job preferences is read the way onboarding reads it,
// once the box is left, and the amount understood is shown before it is saved.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

class ApiError extends Error {}
const SAVED = {
  profile_completed: true, updated_at: '1', preferred_roles: [], preferred_industries: [], work_modes: [], job_types: [],
  shifts: [], preferred_locations: [], preferred_salary: null, preferred_salary_currency: 'INR',
};

/** The preferences as somebody who has saved `saved` finds them. */
async function open(saved = {}) {
  const sent = [];
  const page = screen(() => view.JobPreferencesPanel({}));
  const view = load('screens/profile/JobPreferencesPanel.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    'expo-router': { useFocusEffect: (run) => page.react.useEffect(run, [run]) },
    '@/utils/salaryInput': load('utils/salaryInput.ts'),
    '@/screens/onboarding/conversationValidation': load('screens/onboarding/conversationValidation.ts'),
    '@/services/api/client': { ApiError },
    '@/components/feedback/AppAlert': { AppAlert: { alert() {} } },
    '@/services/api/career': {
      getJobPreferences: async () => ({ ...SAVED, ...saved }),
      getJobPreferenceOptions: async () => new Proxy({}, { get: () => [] }),
      // The connection drops, so what was typed is still on the page to look at.
      saveJobPreferences: async (preferences) => { sent.push(preferences); throw new Error('offline'); },
    },
  });
  await page.settle();
  const box = () => page.all().find((node) => node.props.accessibilityLabel === 'Preferred annual salary');
  return {
    page, sent, box,
    async type(text) { box().props.onChangeText(text); await page.settle(); },
    async leave() { box().props.onBlur?.(); await page.settle(); },
    async save() { await page.press('Save preferences'); },
    async currency(value) { page.all().find((node) => node.props.modalTitle === 'Salary currency').props.onChange(value); await page.settle(); },
  };
}

for (const [typed, amount, shown] of [
  ['12 LPA', 1_200_000, '₹12,00,000 / year'],
  ['600000.50', 600_001, '₹6,00,001 / year'],
  ['₹6,00,000', 600_000, '₹6,00,000 / year'],
  ['50k/month', 600_000, '₹6,00,000 / year'],
  ['12', 12, '₹12 / year'],
]) {
  test(`"${typed}" is ${shown}, on the page and in what is saved`, async () => {
    const form = await open();
    await form.type(typed);
    await form.leave();
    await form.save();
    assert.equal(form.sent[0].preferred_salary, amount);
    assert.ok(form.page.shows(shown), form.page.text());
  });
}

test('it opens whatever the profile still lacks, and what is chosen is sent', async () => {
  const form = await open({ profile_completed: false });
  assert.doesNotMatch(form.page.text(), /finish your profile|complete profile/i);
  await form.type('600000');
  await form.leave();
  await form.save();
  assert.equal(form.sent[0].preferred_salary, 600_000);
});

test('it is read when the box is left, not on each key', async () => {
  const { page, type, leave, box } = await open();
  for (const typed of ['1', '12', '12 ', '12 L', '12 LP']) {
    await type(typed);
    assert.equal(box().props.value, typed);
    assert.ok(!page.shows('/ year') && !page.shows('standard format'), typed);
  }
  assert.notEqual(box().props.keyboardType, 'number-pad', 'letters can be typed');
  await type('12 LPA');
  await leave();
  assert.equal(box().props.value, '12 LPA', 'what was typed stays');
  assert.ok(page.shows('₹12,00,000 / year'));
});

test('saving straight from the box saves what is in it', async () => {
  const { sent, type, save } = await open({ preferred_salary: 500_000 });
  await type('7.5 LPA');
  await save();
  assert.equal(sent[0].preferred_salary, 750_000);
});

test('an amount that cannot be read is said beside the box, and nothing is saved or lost', async () => {
  const { page, sent, box, type, save } = await open({ preferred_salary: 500_000 });
  await type('about twelve');
  await save();
  assert.deepEqual(sent, []);
  assert.ok(page.shows('for example: 12 LPA'), page.text());
  assert.equal(box().props.value, 'about twelve');
  await type('12 lakhs');
  await save();
  assert.equal(sent[0].preferred_salary, 1_200_000);
});

test('the amount follows the currency chosen after it', async () => {
  const { page, sent, type, leave, save, currency } = await open();
  await type('$75,000');
  await leave();
  assert.ok(page.shows('Select USD'));
  await currency('USD');
  assert.ok(page.shows('$75,000 / year'));
  await save();
  assert.deepEqual([sent[0].preferred_salary, sent[0].preferred_salary_currency], [75_000, 'USD']);
});

test('an empty box is no preference, and discarding brings the saved amount back', async () => {
  const { page, sent, box, type, leave, save } = await open({ preferred_salary: 1_200_000 });
  assert.equal(box().props.value, '12,00,000');
  assert.ok(!page.shows('Discard changes'), 'nothing has changed yet');
  await type('');
  await leave();
  await save();
  assert.equal(sent[0].preferred_salary, null);
  await page.press('Discard changes');
  assert.equal(box().props.value, '12,00,000');
  assert.ok(!page.shows('Discard changes'));
});

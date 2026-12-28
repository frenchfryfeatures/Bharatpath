// Every box a form is filled in with has one slim shape (2026-12-28): the user found 52 tall "not smart and sharp".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, reactNative } = require('./support/screen.cjs');

const tokens = load('theme/tokens.ts', { 'react-native': reactNative });
/** The styles a file draws with. */
function stylesOf(file) {
  const made = {};
  const native = new Proxy({}, { get: (_, name) => (name === 'StyleSheet' ? { create: (styles) => Object.assign(made, styles), hairlineWidth: 1, absoluteFillObject: {} } : reactNative[name]) });
  load(file, { 'react-native': native, '@/theme/tokens': tokens, 'libphonenumber-js': require('libphonenumber-js'), '@/utils/resumeDate': load('utils/resumeDate.ts') });
  return made;
}
const BOXES = {
  'components/inputs/DropdownSelect.tsx': ['trigger'], 'components/inputs/MonthYearPicker.tsx': ['trigger'], 'components/inputs/IndianCityDropdown.tsx': ['trigger'],
  'components/inputs/TaxonomyField.tsx': ['input'], 'components/inputs/EducationField.tsx': ['input'], 'components/inputs/PhoneNumberInput.tsx': ['inputContainer'],
  'components/resume-builder/BuilderFields.tsx': ['input'], 'screens/onboarding/quick/QuickParts.tsx': ['input'],
  'screens/auth/SignUpScreen.tsx': ['inputWrapper'], 'screens/auth/LoginScreen.tsx': ['inputWrapper'], 'screens/auth/ForgotPasswordScreen.tsx': ['inputWrapper'],
  'screens/profile/CareerDetailsScreen.tsx': ['input', 'disabledInputWrapper'], 'screens/profile/JobPreferencesPanel.tsx': ['input'],
};
const WORDS = { DropdownSelect: 'triggerText', MonthYearPicker: 'triggerText', IndianCityDropdown: 'triggerText', PhoneNumberInput: 'textInput', SignUpScreen: 'textInput', LoginScreen: 'textInput', ForgotPasswordScreen: 'textInput' };

test('a text box, a dropdown and a date are the same height, with the same corners and words', () => {
  for (const [file, names] of Object.entries(BOXES)) {
    const styles = stylesOf(file);
    for (const name of names) {
      const { minHeight, borderRadius, height } = styles[name];
      assert.deepEqual([minHeight, borderRadius, height], [44, 10, undefined], `${file} ${name}`);
    }
    const words = styles[WORDS[file.split('/').at(-1).replace('.tsx', '')] ?? names[0]];
    assert.equal(words.fontSize, 15, `${file} words`);
    assert.ok((words.minHeight ?? 0) <= 44, `${file}: nothing inside pushes it taller`);
  }
});

test('the Yes or No switch and the tabs are slimmer than a box, and still easy to press', () => {
  for (const [file, part] of [['components/ui/Segmented.tsx', 'part'], ['components/ui/SlidingTabs.tsx', 'tab']]) {
    const styles = stylesOf(file);
    assert.equal(styles[part].minHeight + 2 * styles.track.padding + 2 * styles.track.borderWidth, 42, file);
    assert.match(require('node:fs').readFileSync(require('node:path').resolve(__dirname, '..', file), 'utf8'), /hitSlop=\{\{ top: 5, bottom: 5 \}\}/, file);
  }
});

test('the button under the skill box is no taller than the box', () => {
  const step = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../screens/onboarding/quick/SkillsStep.tsx'), 'utf8');
  assert.match(step, /<SecondaryButton label="Add" style=\{\{ paddingVertical: FormBox\.paddingVertical \}\}/);
});

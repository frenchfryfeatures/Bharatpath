/* global __dirname */
// The words people agree to when they create an account. The app named the
// Terms and the Privacy Policy without a way to open either, and had no Terms
// page at all (launch test, 2026-12-22).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&apos;/g, "'").replace(/\s+/g, ' ').trim();

/** The website's page as [heading, ...paragraphs], one per section. */
function website() {
  const page = read('../frontend/app/(marketing)/terms/page.tsx');
  const email = read('../frontend/lib/site.ts').match(/CONTACT_EMAIL = [^"]*"([^"]+)"/)[1];
  const sections = [...page.matchAll(/<section>([\s\S]*?)<\/section>/g)].map(([, body]) =>
    [...body.matchAll(/<(h2|p|li)>([\s\S]*?)<\/\1>/g)].map(([, , text]) => plain(text.replace(/\{CONTACT_EMAIL\}/g, email))));
  return { updated: page.match(/updated="([^"]+)"/)[1], sections };
}
function app() {
  const load = (file) => {
    const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(code, { module, exports: module.exports, process: { env: {} }, require: () => load('utils/contact.ts') });
    return module.exports;
  };
  return load('utils/termsOfUse.ts');
}

test("the app's terms are the website's, word for word", () => {
  const site = website();
  assert.ok(site.sections.length >= 5);
  const { TERMS_UPDATED, TERMS } = app();
  assert.equal(TERMS_UPDATED, site.updated);
  assert.deepEqual(Array.from(TERMS, (section) => [section.title, ...section.text]), site.sections);
});

test('the sign-up notice opens both pages', () => {
  const screen = read('screens/auth/SignUpScreen.tsx');
  const notice = screen.slice(screen.indexOf('I have read and agree'), screen.indexOf('I have read and agree') + 900);
  for (const [route, words] of [['/terms', 'Terms of use'], ['/privacy-policy', 'Privacy Policy']]) {
    assert.match(notice, new RegExp(`accessibilityRole="link" onPress=\\{\\(\\) => router\\.push\\('${route}'[^<]{0,60}>${words}<`), route);
    assert.ok(fs.existsSync(path.join(root, `app${route}.tsx`)), `${route} is a page`);
    assert.ok(read('app/_layout.tsx').includes(`name="${route.slice(1)}"`), `${route} is registered`);
  }
});

test('the box names the AI companies, in the same words on the website', () => {
  // The user, 2026-12-29: permission for AI is asked on the sign-up screen itself.
  const words = ', and I allow BharatPath to share my resume, profile, messages and interview recordings with AI companies (OpenAI, outside India, and Sarvam AI) to run its features.';
  assert.ok(read('screens/auth/SignUpScreen.tsx').includes(words));
  assert.ok(read('../frontend/components/auth/sign-up-terms.tsx').includes(words));
  assert.doesNotMatch(read('screens/auth/SignUpScreen.tsx'), /data is protected|DPDP/i);
});

test('someone signed in can still find the terms', () => {
  assert.match(read('screens/profile/PrivacyPolicyScreen.tsx'), /router\.push\('\/terms'/);
});

test('a title shrinks on a narrow phone instead of being cut short', () => {
  // "Complete your pro..." at 375 points wide.
  for (const file of ['screens/profile/CareerDetailsScreen.tsx', 'screens/onboarding/ResumeUploadRequiredScreen.tsx']) {
    const title = read(file).match(/<Text\b[^>]*accessibilityRole="header"[^>]*(?:Profile details|Your resume)/)[0];
    assert.match(title, /adjustsFontSizeToFit/, file);
  }
});

test('the builder does not say details are ready when there may be none', () => {
  assert.doesNotMatch(read('screens/onboarding/ResumeBuilderScreen.tsx'), /existing resume details are ready/);
});

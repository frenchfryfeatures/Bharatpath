/* global __dirname */
// One check stands in front of every page (2026-12-28). It used to be Home's
// alone; `onboarding-flow.cjs` runs it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (relative) => fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');
const index = read('app/index.tsx');

assert.match(index, /if \(!splashDone \|\| authLoading \|\| step !== 'splash'\) return;[\s\S]*await openAccount\(activeSession\.email\)/,
  'the opening logo waits for the session, then the server says where to go');
assert.match(read('app/_layout.tsx'), /<AuthProvider>[\s\S]*<OnboardingGate \/>[\s\S]*<Stack /, 'the check stands in front of every page');

// Nothing works the answer out by itself again.
for (const file of ['app/index.tsx', 'app/home.tsx', 'services/profile/onboarding.ts', 'services/profile/signUpProgress.ts']) {
  assert.doesNotMatch(read(file), /nextAfterProfile|opensHome|onboardingDestination|finishedSignUp|\.completed\b/, file);
}
assert.doesNotMatch(index, /, true, /, 'signing up never says the profile is complete');
for (const file of ['services/api/onboarding.ts', 'hooks/useOnboarding.ts']) {
  assert.equal(fs.existsSync(path.resolve(__dirname, '..', file)), false, file);
}
console.log('Sign-up gate checks passed.');

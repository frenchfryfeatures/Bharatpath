const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const route = fs.readFileSync(path.resolve(__dirname, '../app/index.tsx'), 'utf8');
const profile = fs.readFileSync(path.resolve(__dirname, '../screens/profile/CareerDetailsScreen.tsx'), 'utf8');

assert.doesNotMatch(route, /setOnboardingSection\(3\)/,
  'Returning from payment must not reopen the final profile section');
assert.match(route, /if \(step === 'subscribe'\)[\s\S]*?onBack=\{\(\) => \{\s*setOnboardingSection\(1\);\s*setStep\('review'\);/,
  'Membership Back must open review at its starting section');
// The mode-choice condition moved into `shouldOfferOnboardingMode` (it is
// `step > 0 && mode === null`, among others); its Back still goes to step 0.
const modeHelper = fs.readFileSync(path.resolve(__dirname, '../services/storage/onboardingMode.ts'), 'utf8');
assert.match(modeHelper, /onboarding && editing && step > 0 && restored && mode === null/,
  'Mode choice is offered only past basic details and before a mode is chosen');
assert.match(profile, /if \(shouldOfferOnboardingMode\(\{[\s\S]*?onPress=\{\(\) => setStep\(0\)\}/,
  'Back from mode choice must go to basic details without repeating mode choice');
assert.match(route, /setStep\(reviewFromParsing \? 'parsing' : 'signup'\)/,
  'Back from basic details must return to the previous intake path');
console.log('Profile and payment Back navigation checks passed.');

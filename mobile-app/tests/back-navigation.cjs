const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const route = fs.readFileSync(path.resolve(__dirname, '../app/index.tsx'), 'utf8');

// Plans -> Check your details -> Your resume, so a wrong file can be replaced.
assert.match(route, /<SubscribeScreen[\s\S]*?onBack=\{\(\) => setStep\('check-details'\)\}/,
  'Back from the plans is the resume they approved');
assert.match(route, /if \(step === 'check-details'\)[\s\S]*?onBack=\{\(\) => setStep\('your-resume'\)\}/,
  'and Back from there is another resume');
assert.match(route, /<ResumeUploadRequiredScreen\s+onBack=\{onboarding\?\.next_step === 'HOME' \? \(\) => router\.replace\('\/home'\) : undefined\}/,
  'only a member, who came from Home, has a page behind it');
assert.match(route, /<ParsingScreen[\s\S]*?onBack=\{goOnWithoutCv\}/);
console.log('Sign-up and payment Back navigation checks passed.');

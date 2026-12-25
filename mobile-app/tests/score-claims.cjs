/* global __dirname */
// What the app may promise (2026-12-22). Since 2026-12-04 the Bharatpath Score
// is read from the resume alone: a course and a mock interview add nothing, and
// the score is never explained (R11). The app still sold courses on "+30 SCORE",
// promised "the fixes worth the most points", and drew the score as a
// speedometer, which docs/design-system.md forbids.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const web = path.resolve(root, '../frontend');
const read = (relative, base = root) => fs.readFileSync(path.join(base, relative), 'utf8');

function files(base, dirs, extensions) {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); }
      else if (extensions.includes(path.extname(entry.name).toLowerCase())) found.push(full);
    }
  };
  for (const dir of dirs) if (fs.existsSync(path.join(base, dir))) walk(path.join(base, dir));
  return found;
}
const source = [
  ...files(root, ['app', 'screens', 'components', 'services', 'utils'], ['.ts', '.tsx']),
  ...files(web, ['app', 'features', 'components', 'content', 'lib'], ['.ts', '.tsx']),
];
const said = (pattern) => source
  .filter((file) => pattern.test(fs.readFileSync(file, 'utf8')))
  .map((file) => path.relative(path.resolve(root, '..'), file).replace(/\\/g, '/'));

test('a course or an interview is never sold as score points', () => {
  // The rule this rests on. If the server starts counting them again, so may we.
  assert.match(read('../backend/app/modules/interview/domain.py'), /def purchase_earns_points[\s\S]{0,900}?return False/);
  for (const claim of [
    /\+ ?(20|30|60) (Bharatpath )?(score|points)/i, /up to \+?30\b(?! days)/i, /Adds? to your Bharatpath Score/i, /adds to the Bharatpath Score/i,
    /Score (advantage|calibration)/i, /next readiness band/i, /grow your Bharatpath Score/i,
  ]) assert.deepEqual(said(claim), [], String(claim));
});

test('nobody is promised an explanation of the score', () => {
  for (const claim of [/worth the most points/i, /each explained/i, /Score and gaps/i, /where you can improve/i])
    assert.deepEqual(said(claim), [], String(claim));
});

test('a course is not called certified: no certificate is given', () => {
  assert.deepEqual(said(/certified (skill |video )?(course|module|add-on)|short certified|certification access/i), []);
});

test('an interview is not said to judge pace or keywords, which it never does', () => {
  // interview/bank.py: speed, pauses, vocabulary and accent are not assessed.
  assert.deepEqual(said(/pacing, clarity|keyword analysis/i), []);
});

test('a course buyer is told, before paying, what the course will not do', () => {
  const words = (text) => text.replace(/\s+/g, ' ');
  for (const page of [read('screens/courses/CourseDetailScreen.tsx'), read('app/(portal)/student/courses/[courseId]/page.tsx', web)]) {
    assert.match(words(page), /A course does not change your Bharatpath Score\./);
    // The API answers 402 to a buyer whose plan has ended (R13).
    assert.match(words(page), /while your BharatPath plan is active/);
  }
});

test('the score is not drawn as a speedometer', () => {
  // The two old pictures, by content, so a copy under another name is caught.
  const dials = new Set(['e3fec5de83569d9e468cbb52217eabcbe84872430cf86259421504a7f918ddef', '61eea4dfb3f8635c2ed10055d7d98581cf2344632f674d92f5a02726bf9dfb95']);
  const shipped = [...files(root, ['assets'], ['.png', '.jpg', '.webp']), ...files(web, ['public'], ['.png', '.jpg', '.webp'])];
  assert.ok(shipped.length > 10);
  assert.deepEqual(shipped.filter((file) => dials.has(createHash('sha256').update(fs.readFileSync(file)).digest('hex'))), []);
});

test('"skip payment" exists only in a developer build', () => {
  const screen = read('screens/subscription/SubscribeScreen.tsx');
  assert.match(screen, /const skipPayment = __DEV__ \? onSkip : undefined;/);
  // Both buttons go through it; neither reads the prop directly.
  assert.equal((screen.match(/skipPayment && \(/g) ?? []).length, 2);
  assert.doesNotMatch(screen, /\{onSkip && \(|!hasAccess && onSkip|onPress=\{onSkip\}/);
});

test('iPhone users are told what the camera and photos are really for', () => {
  const plist = JSON.parse(read('app.json')).expo.ios.infoPlist;
  assert.match(plist.NSCameraUsageDescription, /profile photo/);
  assert.match(plist.NSPhotoLibraryUsageDescription, /profile photo/);
});

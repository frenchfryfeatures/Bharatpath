// The photo window said "Employers and colleges cannot see your photo", and the
// resume builder, which opens the same window, then switched the photo on in the
// resume employers open (launch test, 2026-12-23). A photo is printed only when
// the candidate switches it on, and the window says so.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

const parts = (page) => ({
  react: page.react,
  'react/jsx-runtime': page.jsx,
  'react-native': reactNative,
  'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
  '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
});

/** The builder on its template page, with a draft whose photo switch is `on`. */
async function builder(on) {
  const saved = [];
  let photoAvailable = on;
  const draft = { template_key: 'modern', content: { full_name: 'Kavya Nair' }, style: { font: null, accent: null, show_photo: on } };
  const page = screen(() => view.ResumeBuilderScreen({ onDone() {}, onBack() {}, api: {} }));
  const view = load('screens/onboarding/ResumeBuilderScreen.tsx', {
    ...parts(page),
    './resume-builder/model': load('screens/onboarding/resume-builder/model.ts', { '@/utils/indianMobile': load('utils/indianMobile.ts') }),
    './resume-builder/useResumeBuilderDraft': { useResumeBuilderDraft: () => ({
      draft, templates: [{ key: 'modern', name: 'Modern', supports_photo: true }], fonts: [], accents: [], styleSupported: true, conflicts: [], loading: false, status: 'saved',
      photoAvailable, setPhotoAvailable: (now) => { photoAvailable = now; },
      getLatest: () => draft, update: (next) => saved.push(next.style.show_photo), load() {}, flush: async () => {}, hasChanges: () => false,
    }) },
  });
  await page.settle();
  const panel = page.all().find((node) => node.type === 'ResumeStylePanel');
  assert.ok(panel, 'the look of the resume is on the page');
  return { panel, saved, available: () => photoAvailable };
}

test('adding a photo in the builder leaves the resume without it until the candidate switches it on', async () => {
  const { panel, saved, available } = await builder(false);
  panel.props.onPhotoChanged(true);
  assert.equal(available(), true, 'the switch can now be used');
  assert.ok(!saved.includes(true), 'the photo was printed on the resume without being asked for');
});

test('a photo that has been removed is taken off the resume', async () => {
  const { panel, saved } = await builder(true);
  panel.props.onPhotoChanged(false);
  assert.deepEqual(saved, [false]);
});

test('the photo window says when employers and colleges can see the photo', async () => {
  const page = screen(() => view.ProfilePhotoModal({ visible: true, onClose() {}, candidateName: 'Kavya Nair', initials: 'KN', onPhotoUpdated() {} }));
  const view = load('components/profile/ProfilePhotoModal.tsx', parts(page));
  await page.settle();
  assert.ok(!/cannot see your photo/.test(page.text()), page.text());
  assert.match(page.text(), /Employers and\s+colleges see it only if you choose to show it on a resume you build/);
});

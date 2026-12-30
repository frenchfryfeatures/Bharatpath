// After a new resume is saved, one line leads to the answers a resume never holds (2026-12-29).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

async function saved(details) {
  const pushed = [];
  const VERSION = { resume_version_id: 'v1', confirmed: true, superseded: false, current: true, source: 'UPLOAD', parsed: {} };
  const page = screen(() => view.default({}));
  const field = (section, key) => ({ section, key, label: key, type: 'text', required: true, options: [], rules: { required_when: 'ALWAYS', visible_when: 'ALWAYS' } });
  const shared = {
    '@/components/feedback/AppToast': { AppToast: { success() {}, error() {} } },
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    'expo-router': { useRouter: () => ({ push: (to) => pushed.push(to), back() {}, replace() {}, canGoBack: () => true }), useLocalSearchParams: () => ({}), useFocusEffect: (run) => page.react.useEffect(() => run(), [run]) },
    '@/context/AuthContext': { useAuthContext: () => ({ session: { userId: 'u1' }, candidateScore: null, setCandidateScore() {}, refreshScore() {} }) },
    '@/screens/onboarding/ReviewDetailsScreen': { ReviewDetailsScreen: 'ReviewDetailsScreen' },
    '@/services/api/resume': { listResumeVersions: async () => [VERSION], getResumeVersionDetails: async () => VERSION, listResumeFiles: async () => [], getResumeScoringWindow: async () => ({}) },
    '@/services/api/resumeBuilder': { getResumeDraft: async () => null, getResumeTemplates: async () => ({ templates: [] }) },
    '@/services/api/scoring': { getMyScore: async () => ({ status: 'NOT_REQUESTED' }) },
    '@/services/api/subscription': { getCandidateSubscription: async () => ({ has_access: true }) },
    '@/services/profile/resumeStatus': load('services/profile/resumeStatus.ts'),
    '@/services/profile/profileProgress': { lacks: (each, kept) => !kept[each.key] },
    '@/services/profile/structuredResume': { describeChange: String, readyStructuredResume: () => null },
    '@/services/api/career': { describeFact: String, getResumeImport: async () => ({ readable: true, changes: {}, revision: 'r1' }),
      getCareerFields: async () => [field('basic', 'phone'), field('employment', 'annual_salary')], savePrimaryResume: async () => ({ details }) },
  };
  const view = load('app/resume-details.tsx', shared);
  await page.settle();
  const review = () => page.all().find((node) => node.type === 'ReviewDetailsScreen');
  assert.ok(review(), page.text());
  review().props.onVersionUpdated('v2', { ...VERSION, resume_version_id: 'v2' });
  await page.settle();
  await review().props.onSavePrimary();
  await page.settle();
  const said = JSON.stringify(review().props.notices, (key, value) => (key === '_owner' ? undefined : value)) ?? '';
  return { said, pushed };
}

test('a new job without its salary is asked about, and a missing phone is not', async () => {
  assert.match((await saved({ phone: '+919820011223' })).said, /A few answers about it are still missing/);
  assert.doesNotMatch((await saved({ annual_salary: 420000 })).said, /still missing/);
});

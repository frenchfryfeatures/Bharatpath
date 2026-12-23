/* global __dirname */
// Small things a first user would notice (launch test, 2026-12-23).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const { load, reactNative, screen } = require('./support/screen.cjs');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const files = (folder) => fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
  const file = `${folder}/${entry.name}`;
  return entry.isDirectory() ? files(file) : /\.tsx?$/.test(entry.name) ? [file] : [];
});

test('a button that is only an icon says what it does', () => {
  // A screen reader called these "button", or nothing at all.
  const found = [];
  for (const file of ['app', 'components', 'screens'].flatMap(files).filter((name) => name.endsWith('.tsx'))) {
    const code = read(file);
    const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const icons = (code.match(/import \{([^}]*)\} from ['"]phosphor-react-native['"]/)?.[1] ?? '').split(',').map((name) => name.trim());
    const wordless = new Set([...icons, 'View', 'Animated.View', 'Image', 'ActivityIndicator']);
    /** Everything drawn inside, or null when some of it may be words. */
    const silent = (node) => {
      if (ts.isJsxText(node)) return !node.text.trim();
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = (node.openingElement ?? node).tagName.getText();
        return wordless.has(tag) && (node.children ?? []).every(silent);
      }
      if (ts.isJsxExpression(node)) return !node.expression || silent(node.expression);
      if (ts.isParenthesizedExpression(node)) return silent(node.expression);
      if (ts.isConditionalExpression(node)) return silent(node.whenTrue) && silent(node.whenFalse);
      if (ts.isBinaryExpression(node)) return silent(node.right);
      return node.kind === ts.SyntaxKind.NullKeyword;
    };
    const visit = (node) => {
      ts.forEachChild(node, visit);
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      if (!/^(Pressable|TouchableOpacity)$/.test(node.tagName.getText())) return;
      if (ts.isJsxOpeningElement(node) && !node.parent.children.every(silent)) return;
      const given = node.attributes.getText();
      if (/accessible=\{false\}/.test(given)) return;
      if (/accessibilityLabel=/.test(given) && /accessibilityRole=/.test(given)) return;
      found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    };
    visit(source);
  }
  assert.deepEqual(found, []);
});

test('a notification is drawn with a bell when it has no picture of its own', async () => {
  const icons = async (template_code) => {
    const view = screen(() => notifications.NotificationScreen({ initialEnabled: true }));
    const notifications = load('screens/notifications/NotificationScreen.tsx', {
      react: view.react, 'react/jsx-runtime': view.jsx, 'react-native': reactNative,
      '@/services/api/notifications': {
        getInbox: async () => ({ items: [{ id: '1', template_code, body: 'words', created_at: '2026-12-23T00:00:00Z', read_at: null }], unread: 0, next_cursor: null }),
        getNotificationPreferences: async () => ({ push_enabled: true }), noteUnreadCount() {},
      },
      '@/services/notifications/device': { getDeviceNotificationStatus: async () => 'granted', thisPhoneDisabled: async () => false },
    });
    await view.settle();
    const row = view.all().find((node) => node.type === 'Pressable' && JSON.stringify(node.props.children).includes('words'));
    return JSON.stringify(row.props.children);
  };
  assert.match(await icons('new-jobs-01'), /"BellSimple"/);
  assert.match(await icons('IN_APP_DAILY_REMINDER'), /"BellSimple"/);
  assert.match(await icons('IN_APP_SHORTLIST_INVITED'), /"ChatCircleText"/);
  assert.match(await icons('IN_APP_STAGE_SHORTLISTED'), /"ChatCircleText"/);
  assert.match(await icons('IN_APP_ACCESS_GRANTED'), /"CreditCard"/);
});

test('a link that leads nowhere says so in plain words, and leads home', async () => {
  const went = [];
  const view = screen(() => page.default());
  const page = load('app/+not-found.tsx', {
    react: view.react, 'react/jsx-runtime': view.jsx, 'react-native': reactNative,
    'expo-router': { useRouter: () => ({ replace: (route) => went.push(route) }) },
    '@/theme/tokens': load('theme/tokens.ts'),
  });
  await view.settle();
  assert.ok(view.shows('find that page'));
  assert.doesNotMatch(view.text(), /screen does not exist|!/i);
  const button = view.all().find((node) => /Button$/.test(String(node.type)) || node.type === 'Pressable');
  button.props.onPress();
  assert.deepEqual(went, ['/']);
});

test('the address people write to is set in one place', () => {
  const named = ['app', 'components', 'screens', 'services', 'utils'].flatMap(files).filter((file) => /@bharatpath\.com/.test(read(file)));
  assert.deepEqual(named, ['utils/contact.ts']);
  const site = read('../frontend/lib/site.ts').match(/CONTACT_EMAIL = [^"]*"([^"]+)"/)[1];
  assert.equal(load('utils/contact.ts').CONTACT_EMAIL, site);
});

test('the app asks the phone for nothing it does not use', () => {
  // Nothing unlocks with a face, and nothing is drawn over other apps.
  const { expo } = JSON.parse(read('app.json'));
  const store = expo.plugins.find((plugin) => [plugin].flat()[0] === 'expo-secure-store');
  assert.equal(store[1]?.faceIDPermission, false);
  assert.ok(expo.android.blockedPermissions?.includes('android.permission.SYSTEM_ALERT_WINDOW'));
  const code = ['app', 'components', 'screens', 'services', 'utils'].flatMap(files).map(read).join('\n');
  assert.doesNotMatch(code, /requireAuthentication|canUseBiometricAuthentication|SYSTEM_ALERT_WINDOW/);
});

test('pressing Complete too soon says how long to wait, as the server counts it', async () => {
  const [, seconds] = /^MIN_WATCH_SECONDS: Final = (\d+)/m.exec(read('../backend/app/modules/courses/domain.py'));
  const lesson = { id: 'l1', title: 'Welcome', duration_seconds: 120, position_seconds: 0, completed: false, media_kind: 'YOUTUBE', media_url: null };
  const course = {
    id: 'c1', title: 'Tally basics', price_minor: 100, locked: false, completed: false, percent_complete: 0, lessons_total: 1, lessons_completed: 0,
    assessments_total: 0, assessments_passed: 0, course_assessments: [], modules: [{ id: 'm1', title: 'Start', lessons: [lesson], assessments: [] }],
  };
  const said = [];
  const view = screen(() => page.CourseDetailScreen({ courseId: 'c1' }));
  const page = load('screens/courses/CourseDetailScreen.tsx', {
    react: view.react, 'react/jsx-runtime': view.jsx, 'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/components/feedback/AppAlert': { AppAlert: { alert: (...words) => said.push(...words) } },
    '@/hooks/useScreenRefresh': { useScreenRefresh: () => ({ refreshing: false, onRefresh() {} }) },
    '@/services/api/courses': {
      getCourseDetail: async () => course, recordLessonProgress: async () => ({ completed: false }),
      formatPriceINR: String, formatTimerSeconds: String, coursesErrorMessage: (_, words) => words,
    },
  });
  await view.settle();
  await view.press('Complete');
  assert.ok(said.join(' ').includes(`${seconds} seconds after opening it`), said.join(' '));
});

test('the button at the top of a page does not touch the edge of the screen', () => {
  const view = screen(() => null);
  const { TopBar } = load('components/navigation/TopBar.tsx', {
    react: view.react, 'react/jsx-runtime': view.jsx, 'react-native': reactNative, '@/theme/tokens': load('theme/tokens.ts'),
  });
  const style = Object.assign({}, ...[TopBar({ title: 'Your score', showBack: true }).props.style].flat().filter(Boolean));
  assert.ok(style.paddingHorizontal >= 12, JSON.stringify(style));
});

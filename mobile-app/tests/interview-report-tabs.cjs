// Interview reports has a tab for audio and a tab for video interviews (2026-12-26).
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, screen, reactNative } = require('./support/screen.cjs');

const session = (number, mode, state = 'EVALUATED') => ({
  id: `s${number}`, session_number: number, state, created_at: '2026-12-24T05:00:00Z', ...(mode && { mode }),
});

async function open(...answers) {
  const went = [];
  let refresh;
  const page = screen(() => view.InterviewSessionsScreen({}));
  const shared = { react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative };
  const view = load('screens/interview/InterviewSessionsScreen.tsx', {
    ...shared,
    'expo-router': { useRouter: () => ({ push: (to) => went.push(to) }) },
    '@/hooks/useScreenRefresh': { useScreenRefresh: (load_) => { refresh = load_; return { refreshing: false }; } },
    '@/components/navigation/TabSwitch': load('components/navigation/TabSwitch.tsx', { ...shared, '@/components/AppText': { Text: 'Text' } }),
    '@/services/api/interview': { listInterviewSessions: async () => (answers.length > 1 ? answers.shift() : answers[0]) },
  });
  await page.settle();
  const tabs = () => page.all().filter((node) => node.props.accessibilityRole === 'tab');
  return {
    page, went,
    tabs: () => tabs().map((tab) => tab.props.accessibilityLabel),
    selected: () => tabs().filter((tab) => tab.props.accessibilityState.selected).map((tab) => tab.props.accessibilityLabel),
    refresh: async () => { await refresh(); await page.settle(); },
  };
}

test('each tab lists its own kind, newest kind first', async () => {
  const { page, went, tabs, selected } = await open([session(4, 'AUDIO'), session(3, 'VIDEO'), session(2), session(1, 'VIDEO', 'ABANDONED')]);
  assert.deepEqual(tabs(), ['Audio', 'Video']);
  assert.deepEqual(selected(), ['Audio']);
  assert.ok(page.shows('Mock interview #4'));
  assert.ok(page.shows('Mock interview #2'), 'one from before there was video is audio');
  assert.ok(!page.shows('Video interview'), page.text());

  await page.press('Video');
  assert.deepEqual(selected(), ['Video']);
  assert.ok(page.shows('Video interview #3') && page.shows('Video interview #1'));
  assert.ok(!page.shows('Mock interview'), page.text());
  await page.press('Video interview #3');
  assert.deepEqual(went, [{ pathname: '/interview-report', params: { sessionId: 's3' } }]);
});

test('it opens on the kind of the latest interview, and stays where the person put it', async () => {
  const { page, selected, refresh } = await open([session(2, 'VIDEO'), session(1, 'AUDIO')], [session(3, 'VIDEO'), session(2, 'VIDEO'), session(1, 'AUDIO')]);
  assert.deepEqual(selected(), ['Video']);
  await page.press('Audio');
  await refresh();
  assert.deepEqual(selected(), ['Audio']);
});

test('a tab with nothing in it says so and offers an interview', async () => {
  for (const sessions of [[session(1, 'AUDIO')], []]) {
    const { page, went, tabs } = await open(sessions);
    assert.deepEqual(tabs(), ['Audio', 'Video']);
    await page.press('Video');
    assert.ok(page.shows('No video interviews yet'), page.text());
    await page.press('Start a mock interview');
    assert.deepEqual(went, ['/mock-interview']);
  }
  const { page } = await open([]);
  assert.ok(page.shows('No audio interviews yet'), page.text());
});

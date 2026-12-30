// Profile Insights on a narrow phone (2026-12-18): dates that are not cut short,
// quiet days that still show, one line per fact and a short application list.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const compile = (relative) =>
  ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
const load = (relative, imports) => {
  const exports = {};
  vm.runInNewContext(compile(relative), {
    exports,
    Intl,
    Date,
    Math,
    require: (name) => {
      if (!(name in imports)) throw new Error(`no stub for ${name}`);
      return imports[name];
    },
  });
  return exports;
};

const onDay = (day) => Array.from({ length: 30 }, (_, i) => (i === day ? 1 : 0));
const counter = (current, previous) => ({ current, previous, change: current - previous, percent_change: null });
const sample = {
  enabled: true,
  days: 30,
  metrics: {},
  period_start: '2026-11-19T00:00:00+05:30',
  period_end: '2026-12-18T00:00:00+05:30',
  aggregated_at: '2026-12-04T10:19:00Z',
  search: counter(1, 0),
  views: counter(1, 0),
  actions: counter(0, 0),
  daily: { search: onDay(6), views: onDay(6), actions: onDay(-1) },
  keywords: [{ keyword: 'React', count: 1 }],
  strength: {
    score: 75,
    earned_weight: 75,
    total_weight: 100,
    next_steps: [{ key: 'key_skills', label: 'Add your skills', benefit: 'Describe the work you can do.', gain: 0 }],
  },
  applications: {
    next_offset: null,
    items: ['One', 'Two', 'Three', 'Four', 'Five'].map((title) => ({
      id: title, title: `${title} Engineer`, company: 'Acme', current_stage: 'SUBMITTED', timeline: [],
    })),
  },
};

const visited = [];
function openScreen(data = sample) {
  const cells = new Map();
  let scope = '';
  let cursor = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: 'fragment',
    useState(initial) {
      const key = `${scope}:${cursor++}`;
      if (!cells.has(key)) cells.set(key, initial);
      return [cells.get(key), (next) => cells.set(key, typeof next === 'function' ? next(cells.get(key)) : next)];
    },
  };
  const types = load('services/profile/insightTypes.ts', {});
  const screen = load('screens/profile/ProfileInsightsScreen.tsx', {
    react: { __esModule: true, default: React, ...React },
    'react-native': {
      ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', RefreshControl: 'RefreshControl',
      ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: (styles) => styles },
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { useRouter: () => ({ push: (to) => visited.push(to), back() {}, replace() {}, canGoBack: () => true }) },
    'phosphor-react-native': new Proxy({}, { get: (_, name) => name }),
    '@/hooks/useScreenRefresh': { useScreenRefresh() {} },
    '@/services/profile/useProfileInsights': { useProfileInsights: () => ({ data, loading: false, error: null, refresh() {} }) },
    '@/services/api/insights': { getInsightApplications: async () => ({ items: [], next_offset: null }) },
    '@/services/profile/insightTypes': types,
  });

  // Draws function components in place, each with its own state.
  const draw = (node, at) => {
    if (Array.isArray(node)) return node.map((child, i) => draw(child, `${at}.${i}`));
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      scope = `${at}/${node.type.name}`;
      cursor = 0;
      return draw(node.type(node.props), scope);
    }
    return { type: node.type, props: { ...node.props, children: draw(node.props.children, `${at}>`) } };
  };
  const view = {
    tree: null,
    render() { view.tree = draw({ type: screen.ProfileInsightsScreen, props: {} }, 'root'); },
  };
  view.render();
  return view;
}

function all(node, matches, found = []) {
  if (Array.isArray(node)) { node.forEach((child) => all(child, matches, found)); return found; }
  if (!node || typeof node !== 'object') return found;
  if (matches(node)) found.push(node);
  all(node.props.children, matches, found);
  return found;
}
const textOf = (node) => {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object') return textOf(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
};
const style = (node) => Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));
const texts = (view) => all(view.tree, (node) => node.type === 'Text').map(textOf);
const chart = (view) => all(view.tree, (node) => node.props.accessibilityRole === 'adjustable')[0];
const press = (view, label) => {
  const [button] = all(view.tree, (node) => node.type === 'Pressable' && textOf(node) === label);
  assert.ok(button, `a button reading "${label}"`);
  button.props.onPress();
  view.render();
};

test('each date under the chart has its own third of the width, so none is cut short', () => {
  const view = openScreen();
  const dates = all(view.tree, (node) => node.type === 'Text' && ['19 Nov', '4 Dec', '18 Dec'].includes(textOf(node)));
  assert.deepEqual(dates.map(textOf), ['19 Nov', '4 Dec', '18 Dec']);
  assert.deepEqual(dates.map((node) => style(node).flex), [1, 1, 1]);
  assert.deepEqual(dates.map((node) => style(node).textAlign), ['left', 'center', 'right']);
});

test('every day is drawn, and one appearance does not fill the chart', () => {
  const view = openScreen();
  const slots = chart(view).props.children.flat(Infinity);
  assert.equal(slots.length, 30);
  const bars = slots.map((slot) => style(all(slot.props.children, (node) => node.type === 'View')[0]));
  assert.equal(bars.filter((bar) => bar.height === 3).length, 29, 'a quiet day is a mark on the baseline');
  assert.equal(bars[6].height, '25%');
});

test('the chosen day is said in words', () => {
  const view = openScreen();
  assert.ok(texts(view).includes('25 Nov: 1 search appearance'));
  chart(view).props.onLayout({ nativeEvent: { layout: { width: 300 } } });
  view.render();
  chart(view).props.onPress({ nativeEvent: { locationX: 95 } });
  view.render();
  assert.ok(texts(view).includes('28 Nov: 0 search appearances'));
});

test('each measure says its change once, and picking one changes the chart', () => {
  const view = openScreen();
  assert.equal(texts(view).filter((text) => text === 'Up 1').length, 2);
  assert.ok(texts(view).includes('No change'));
  assert.ok(!texts(view).some((text) => text.startsWith('Was ')));
  const [views] = all(view.tree, (node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Profile views: 1, Up 1');
  views.props.onPress();
  view.render();
  assert.equal(chart(view).props.accessibilityLabel, 'Profile views');
  assert.ok(texts(view).includes('25 Nov: 1 profile view'));
});

test('a next step is one line without a percentage promise', () => {
  const view = openScreen();
  assert.ok(texts(view).includes('Add your skills'));
  assert.ok(!texts(view).some(label => /\+\d+%/.test(label)));
  assert.ok(!texts(view).includes('Describe the work you can do.'));
  assert.ok(texts(view).includes('Not part of your Bharatpath Score.'));
});

test('search terms are short labels, not bars', () => {
  const view = openScreen();
  assert.ok(texts(view).includes('React · 1'));
});

test('application history shows three, then the rest when asked', () => {
  const view = openScreen();
  const rows = () => texts(view).filter((text) => text.endsWith(' Engineer')).length;
  assert.equal(rows(), 3);
  press(view, 'Show all 5');
  assert.equal(rows(), 5);
  press(view, 'Show fewer');
  assert.equal(rows(), 3);
});

test('a missing answer opens the page where it is asked', () => {
  press(openScreen(), 'Add your skills');
  assert.equal(JSON.stringify(visited.at(-1)), JSON.stringify({ pathname: '/profile-details', params: { field: 'key_skills' } }));
});

// The interview report on a phone: a header with no empty row under the tick,
// and the same wording around the evaluator's text as the website.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const load = (relative, imports) => {
  const code = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: (name) => {
      if (!(name in imports)) throw new Error(`no stub for ${name}`);
      return imports[name];
    },
    setTimeout,
    clearTimeout,
    Math,
  });
  return exports;
};

const REPORT = {
  session_id: 's',
  status: 'READY',
  failure_reason: null,
  dimensions: [{ code: 'CLARITY', label: 'Being followed', level: 'DEVELOPING', what_good_looks_like: 'Easy to follow.' }],
  strengths: [],
  focus_areas: [],
  questions: [{
    index: 0, code: 'S1Q1', prompt: 'Tell me about a project.', spoken: true, comment: 'Clear.',
    looking_for: 'A strong answer should explain your part.', transcript: 'I built it.', levels: {},
  }],
  coaching: {
    summary: 'Good start.', strengths: [], priorities: [], practice_plan: ['One', 'Two', 'Three'],
    dimensions: { CLARITY: { observation: 'Shorter sentences in Q1.', question_codes: ['S1Q1'] } },
    answers: [{
      question_code: 'S1Q1', evidence: null, strength: null, gap: null, interviewer_perspective: 'Fine.',
      next_step: 'Add a result.', improved_answer: 'I built it.', follow_up: 'What changed?', star: null,
      role_skills: [{ name: 'performance tuning', level: 'DEVELOPING', reasoning: 'Partly shown.' }],
    }],
  },
};

// The screen's state in the order it declares it; every panel below it is open.
function render() {
  const states = [null, REPORT, false, null, false];
  let inScreen = true;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: 'fragment',
    useState: (initial) => [inScreen ? states.shift() : initial === false ? true : initial, () => {}],
    useEffect: () => {},
    useCallback: (callback) => callback,
    useRef: (current) => ({ current }),
  };
  const screen = load('screens/interview/InterviewReportScreen.tsx', {
    react: { __esModule: true, default: React, ...React },
    'react-native': {
      ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', RefreshControl: 'RefreshControl',
      ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: (styles) => styles },
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { useRouter: () => ({}), useFocusEffect: () => {} },
    'phosphor-react-native': { ArrowLeft: 'ArrowLeft', CheckCircle: 'CheckCircle', Lightbulb: 'Lightbulb', WarningCircle: 'WarningCircle' },
    './PracticeAnswer': { PracticeAnswer: 'PracticeAnswer' },
    '@/components/interview/LevelBadge': { LevelBadge: 'LevelBadge' },
    '@/components/interview/OnCameraReport': { OnCameraReport: 'OnCameraReport' },
    '@/utils/interviewText': { formatQuestionPrompt: (prompt) => prompt },
    '@/theme/tokens': { Radii: { card: 16, pill: 999 } },
    '@/services/api/courses': { isSubscriptionRequiredError: () => false },
    '@/services/api/interview': { getInterviewReport: async () => REPORT, interviewErrorMessage: () => '' },
  });
  const root = screen.InterviewReportScreen({ sessionId: 's' });
  inScreen = false;
  const expand = (node) => {
    if (node === null || node === undefined || typeof node === 'boolean') return [];
    if (Array.isArray(node)) return node.flatMap(expand);
    if (typeof node !== 'object') return [String(node)];
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return [{ type: node.type, style: Object.assign({}, ...[node.props.style].flat().filter(Boolean)), children: expand(node.props.children) }];
  };
  return expand(root);
}

const textOf = (node) => (typeof node === 'string' ? node : node.children.map(textOf).join(''));
const all = (nodes) => nodes.flatMap((node) => (typeof node === 'string' ? [] : [node, ...all(node.children)]));

test('the tick sits beside the title, not on a row of its own', () => {
  const rows = all(render()).filter(
    (node) => node.style.flexDirection === 'row' && node.children.some((child) => child.type === 'CheckCircle'),
  );
  assert.equal(rows.length, 1);
  assert.match(textOf(rows[0]), /Your practice feedback/);
});

test('the guidance under a question does not say "a strong answer" twice', () => {
  const text = render().map(textOf).join('');
  assert.match(text, /What we looked for: A strong answer should explain your part\./);
  assert.doesNotMatch(text, /A strong answer includes/);
});

test('a skill heading starts with a capital', () => {
  assert.ok(all(render()).some((node) => node.type === 'Text' && textOf(node) === 'Performance tuning'));
});

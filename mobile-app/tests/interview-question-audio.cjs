const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, imports, globals = {}) {
  const source = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
    esModuleInterop: true,
  } });
  const context = { exports: {}, require: (name) => imports[name] ?? {}, ...globals };
  vm.runInNewContext(outputText, context);
  return context.exports;
}

test('mobile loads interviewer audio only for offered questions', () => {
  const jsx = (type, props) => ({ type, props });
  let values;
  const shared = {
    react: {
      useState: (initial) => [values.length ? values.shift() : initial, () => {}],
      useCallback: (fn) => fn,
      useEffect() {},
      useMemo: (fn) => fn(),
      useRef: (current) => ({ current }),
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Animated: { Value: class {} }, Platform: { OS: 'android' }, StyleSheet: { create: (styles) => styles } },
    'expo-router': { useRouter: () => ({}) },
    'expo-audio': { useAudioRecorder: () => ({}), useAudioRecorderState: () => ({ durationMillis: 0 }) },
    '@/services/api/courses': { isSubscriptionRequiredError: () => false },
  };
  const { InterviewSessionScreen } = load('screens/interview/InterviewSessionScreen.tsx', {
    ...shared,
    '@/hooks/useInterviewSession': load('hooks/useInterviewSession.ts', shared),
    '@/utils/interviewText': load('utils/interviewText.ts', {}),
    '@/components/interview/QuestionAudioPlayer': { QuestionAudioPlayer: 'QuestionAudioPlayer' },
    '@/theme/tokens': { Radii: {} },
  });
  const contains = (node, matches) => {
    if (Array.isArray(node)) return node.some((child) => contains(child, matches));
    return Boolean(node && (matches(node) || contains(node.props?.children, matches)));
  };

  for (const [setCode, fields, expected] of [
    ['LEGACY', { key: null }, false],
    ['ADAPTIVE', { key: 'bank.question' }, false],
    ['ADAPTIVE', { key: null }, true],
    ['ADAPTIVE', {}, true],
    ['ADAPTIVE', { key: null, audio_offered: false }, false],
    ['LEGACY', { key: 'bank.question', audio_offered: true }, true],
  ]) {
    const prompt = 'Tell me about your work.';
    values = [{
      question_set_code: setCode,
      questions: [{ index: 0, prompt, preparation_seconds: 30, answer_seconds: 120, ...fields }],
      answers: [],
    }, false];
    const tree = InterviewSessionScreen({ sessionId: 'session' });
    assert.equal(contains(tree, (node) => node.type === 'QuestionAudioPlayer'), expected);
    assert.ok(contains(tree, (node) => node === prompt));
  }
});

test('only exact optional voice responses fall back without an error log', async () => {
  let status, body;
  const levels = [];
  const client = load('services/api/client.ts', {
    'react-native': { Platform: { OS: 'android' } },
    '@/utils/logger': {
      logger: Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, () => levels.push(level)])),
      sanitizeForLog: (value) => value,
    },
    './errorMessages': load('services/api/errorMessages.ts'),
  }, {
    AbortController, FormData, setTimeout, clearTimeout, process,
    fetch: async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  });
  const { getInterviewQuestionAudio } = load('services/api/interview.ts', { './client': client });

  for ([status, body] of [
    [409, { code: 'interview_question_audio_not_offered' }],
    [503, { code: 'interview_question_audio_unavailable' }],
  ]) {
    assert.equal(await getInterviewQuestionAudio('session', 0), null);
    assert.deepEqual(levels.splice(0), ['info', 'info']);
  }

  status = 409;
  body = { code: 'interview_question_not_ready' };
  await assert.rejects(() => getInterviewQuestionAudio('session', 0), { code: body.code, status });
  assert.deepEqual(levels.splice(0), ['info', 'error']);

  body = { code: 'interview_question_audio_not_offered' };
  await assert.rejects(() => client.apiRequest('/another-endpoint'), { code: body.code, status });
  assert.deepEqual(levels.splice(0), ['info', 'error']);

  status = 500;
  await assert.rejects(() => getInterviewQuestionAudio('session', 0), { code: body.code, status });
  assert.deepEqual(levels.splice(0), ['info', 'error']);

  status = 200;
  body = { url: 'https://example.com/question.wav' };
  assert.equal((await getInterviewQuestionAudio('session', 0)).url, body.url);
});

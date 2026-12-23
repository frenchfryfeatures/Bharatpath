// An interview question on a phone is the server's own words. The screen used
// to cut "Stub question 1 (...):" off the front, so a question nobody wrote
// for the candidate looked like a real one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, reactNative } = require('./support/screen.cjs');

const { formatQuestionPrompt } = load('screens/interview/InterviewSessionScreen.tsx', {
  'react-native': reactNative, '@/theme/tokens': load('theme/tokens.ts'),
});

test('a question keeps every word the server sent', () => {
  for (const words of ['Tell me about the warehouse you ran in Pune.', 'Stub question 1 (d8d30bf0a0): describe some of your work.']) {
    assert.equal(formatQuestionPrompt(words), words);
  }
});

test('only the first letter is raised', () => {
  assert.equal(formatQuestionPrompt('  tell me about your last job. '), 'Tell me about your last job.');
  assert.equal(formatQuestionPrompt(''), '');
});

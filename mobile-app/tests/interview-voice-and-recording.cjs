// The interviewer's voice and the candidate's answer share one phone (launch
// test, 2026-12-23). On an iPhone, playing the question turns recording off
// and cuts the answer short (expo-audio, AudioModule.swift, setAudioMode); on
// Android the question is recorded over the answer.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, screen, reactNative } = require('./support/screen.cjs');

const question = { index: 0, key: null, prompt: 'Tell me about a spreadsheet you built.', preparation_seconds: 30, answer_seconds: 120, audio_offered: true };

function interview(voice = async () => ({ url: 'https://files.test/question.wav' })) {
  const phone = { recording: false, playing: false, cutShort: false, timesPlayed: 0 };
  const player = {
    replace() {},
    play() { phone.playing = true; phone.timesPlayed += 1; },
    pause() { phone.playing = false; },
    seekTo: async () => {},
  };
  const recorder = {
    uri: 'file:///answer.m4a',
    prepareToRecordAsync: async () => {},
    record() { phone.recording = true; },
    stop: async () => { phone.recording = false; },
    getStatus: () => ({}),
  };
  let view;
  const page = screen(() => view.InterviewSessionScreen({ sessionId: 's1' }));
  const shared = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    'expo-audio': {
      setAudioModeAsync: async ({ allowsRecording }) => {
        if (!allowsRecording && phone.recording) Object.assign(phone, { recording: false, cutShort: true });
      },
      useAudioRecorder: () => recorder,
      useAudioRecorderState: () => ({ isRecording: phone.recording, durationMillis: 5000 }),
      useAudioPlayer: () => player,
      useAudioPlayerStatus: () => ({ playing: phone.playing, duration: 4, currentTime: 0 }),
    },
    '@/theme/tokens': load('theme/tokens.ts'),
    '@/components/AppText': { Text: 'Text' },
    '@/services/api/interview': {
      getInterviewSession: async () => ({ id: 's1', state: 'CREATED', questions_total: 6, questions: [question], answers: [] }),
      getInterviewQuestionAudio: voice,
      interviewErrorMessage: (_, fallback) => fallback,
    },
  };
  shared['expo-keep-awake'] = { activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} };
  shared['@/utils/interviewText'] = load('utils/interviewText.ts');
  shared['@/hooks/useInterviewSession'] = load('hooks/useInterviewSession.ts', shared);
  shared['@/components/interview/QuestionAudioPlayer'] = load('components/interview/QuestionAudioPlayer.tsx', shared);
  view = load('screens/interview/InterviewSessionScreen.tsx', shared);
  const voiceButtons = () => page.all().filter((node) => /question/i.test(node.props.accessibilityLabel ?? '')).length;
  return { ...page, phone, voiceButtons };
}

test('the question is read out when it appears', async () => {
  const { settle, phone, voiceButtons } = interview();
  await settle();
  assert.equal(phone.timesPlayed, 1);
  assert.equal(voiceButtons(), 2, 'play and replay');
});

test('the interviewer falls silent when recording starts, and cannot be started again', async () => {
  const { settle, press, phone, voiceButtons } = interview();
  await settle();
  await press('Record answer');
  assert.equal(phone.recording, true);
  assert.equal(phone.playing, false, 'the question is not recorded into the answer');
  assert.equal(voiceButtons(), 0);
});

test('a voice that arrives late neither cuts the answer short nor speaks over it', async () => {
  let arrive;
  const { settle, press, phone } = interview(() => new Promise((resolve) => { arrive = resolve; }));
  await settle();
  await press('Record answer');
  arrive({ url: 'https://files.test/question.wav' });
  await settle();
  assert.equal(phone.cutShort, false);
  assert.equal(phone.recording, true);
  assert.equal(phone.playing, false);
});

test('after an answer the question can be played again, but does not start by itself', async () => {
  const { settle, press, phone, shows, voiceButtons } = interview();
  await settle();
  await press('Record answer');
  await settle();
  await press('Stop recording');
  await settle();
  assert.equal(shows('Happy with it? Save, or record again.'), true);
  assert.equal(phone.timesPlayed, 1);
  assert.equal(voiceButtons(), 2);
});

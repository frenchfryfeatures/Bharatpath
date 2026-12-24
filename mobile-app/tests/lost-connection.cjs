// What a candidate reads when the connection drops while a file is on its way
// (launch test, flag 42). These go straight to file storage, not through
// `apiRequest`, so the phone's own words came out: "Unable to resolve host
// bharatpath-resumes.s3.ap-south-1.amazonaws.com".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

const HOST_GONE = 'Unable to resolve host "bharatpath-resumes.s3.ap-south-1.amazonaws.com": No address associated with hostname';
const silent = { info() {}, warn() {}, error() {}, step() {}, debug() {} };
const lost = async () => { throw new Error(HOST_GONE); };

/** The app's own calls, on a phone or in a browser whose connection has gone. */
function api(platform, storage = {}) {
  const files = {
    cacheDirectory: 'file:///cache/', FileSystemUploadType: { BINARY_CONTENT: 0 },
    uploadAsync: lost, downloadAsync: lost, createUploadTask: () => ({ uploadAsync: lost, cancelAsync: async () => {} }),
    writeAsStringAsync: async () => {}, deleteAsync: async () => {}, ...storage,
  };
  const shared = {
    'react-native': { ...reactNative, Platform: { OS: platform } },
    '@/utils/logger': { logger: silent },
    'expo-file-system/legacy': files,
    'expo-modules-core': { uuid: { v4: () => 'id' } },
    'expo-constants': { __esModule: true, default: {} },
    './errorMessages': load('services/api/errorMessages.ts'),
  };
  const client = load('services/api/client.ts', shared);
  const ticket = { id: 'p1', url: 'http://store.invalid/p1', size_bytes: 1024 };
  const withClient = { ...shared, './client': { ...client, apiRequest: async () => ticket } };
  global.fetch = async (url) => {
    if (String(url).startsWith('file:')) return new Response(new Blob(['a']));
    throw new TypeError('Failed to fetch');
  };
  const interview = load('services/api/interview.ts', withClient);
  const photo = load('services/api/profilePhoto.ts', withClient);
  return {
    'a resume': () => load('services/api/resume.ts', withClient).uploadFileToPresignedUrl(ticket.url, 'file:///cv.pdf', 'application/pdf'),
    'a photo': () => photo.uploadPhotoBinary(ticket.url, 'file:///me.jpg', 'image/jpeg'),
    'an interview answer': () => interview.putInterviewAudio({ url: ticket.url }, 'file:///a.m4a', 'audio/m4a'),
    'the device check': () => interview.testInterviewUpload(),
    'a saved resume': () => load('services/api/resume.ts', withClient).downloadResumeVersion('v1'),
  };
}
const failureOf = (send) => send().then(() => assert.fail('it was sent'), (error) => error);

for (const platform of ['android', 'web']) {
  for (const what of ['a resume', 'a photo', 'an interview answer', 'the device check']) {
    test(`sending ${what} without a connection says to check it (${platform})`, async () => {
      const failure = await failureOf(api(platform)[what]);
      assert.match(failure.message, /check your connection and try again/i);
      assert.doesNotMatch(failure.message, /host|fetch|amazonaws/i);
      assert.equal(failure.code, 'network_error', 'a screen that goes by the code knows it too');
    });
  }
}

test('a resume that cannot be downloaded says to check the connection', async () => {
  const failure = await failureOf(api('android')['a saved resume']);
  assert.match(failure.message, /could not be downloaded.*check your connection/i);
  assert.doesNotMatch(failure.message, /host|amazonaws/i);
});

test('a photo storage refuses is said in plain words, and the log keeps the answer', async () => {
  const refused = '<Error><Code>AccessDenied</Code></Error>';
  const failure = await failureOf(api('android', { uploadAsync: async () => ({ status: 403, body: refused }) })['a photo']);
  assert.match(failure.message, /photo could not be sent.*try again/i);
  assert.doesNotMatch(failure.message, /AccessDenied|403|storage/);
  assert.deepEqual([failure.status, failure.body], [403, refused]);
});

/** The first step of the device check, when the microphone answers with `fault`. */
async function microphone(fault) {
  class ApiError extends Error {}
  const page = screen(() => view.DeviceCheckScreen({}));
  const view = load('screens/interview/DeviceCheckScreen.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/services/api/client': { ApiError },
    '@/services/api/interview': { recordDeviceCheck: async () => ({}) },
    './deviceCheckAudio': { useDeviceCheckAudio: () => ({ sampleAudio: async () => { throw fault; } }), discardSample: async () => {} },
  });
  await page.settle();
  await page.press('Test microphone');
  return page.text();
}

test('the device check never shows what the phone itself said', async () => {
  const fault = Object.assign(new Error('The audio session could not be activated: OSStatus 561015905'), { code: 'ERR_AUDIO' });
  const said = await microphone(fault);
  assert.match(said, /Allow microphone access and try recording again/);
  assert.doesNotMatch(said, /OSStatus/);
});

test('the device check still gives its own advice', async () => {
  assert.match(await microphone(new Error('Move somewhere quieter, then try again.')), /Move somewhere quieter/);
});

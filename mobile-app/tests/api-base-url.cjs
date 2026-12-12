/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies = {}, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = { exports: {}, URL, require: (name) => dependencies[name] ?? {}, ...globals };
  vm.runInNewContext(code, context);
  return context.exports;
}

const messages = load('services/api/errorMessages.ts');

function loadClient({ os = 'android', hostUri, envUrl }) {
  const warnings = [];
  const mod = load(
    'services/api/client.ts',
    {
      'react-native': { Platform: { OS: os } },
      'expo-constants': { __esModule: true, default: { expoConfig: hostUri ? { hostUri } : {} } },
      './errorMessages': messages,
      '@/utils/logger': {
        logger: { info() {}, warn: (...args) => warnings.push(args), error() {} },
        sanitizeForLog: (v) => v,
      },
    },
    {
      process: { env: envUrl ? { EXPO_PUBLIC_API_BASE_URL: envUrl } : {} },
      AbortController,
      FormData,
      setTimeout,
      clearTimeout,
      fetch: async () => new Response('{}', { status: 200 }),
    },
  );
  return { client: mod, warnings };
}

// 1. LAN IPv4 hostUri resolves to LAN :8099
{
  const { client, warnings } = loadClient({ os: 'android', hostUri: '192.168.1.10:8081' });
  assert.equal(client.getBaseUrl(), 'http://192.168.1.10:8099/api/v1');
  assert.equal(warnings.length, 0);
}

// 2. Expo tunnel hostUri (<prefix>-8081.exp.direct) maps to companion HTTPS -8099.exp.direct tunnel, never :8099
{
  const { client, warnings } = loadClient({
    os: 'android',
    hostUri: 'llzlfyu-rdrishabh-8081.exp.direct',
  });
  assert.notEqual(client.getBaseUrl(), 'http://llzlfyu-rdrishabh-8081.exp.direct:8099/api/v1');
  assert.equal(client.getBaseUrl(), 'https://llzlfyu-rdrishabh-8099.exp.direct/api/v1');
  assert.equal(warnings.length, 0);
}

// 3. Generic non-IPv4 tunnel hostname warns and never appends :8099
{
  const { client, warnings } = loadClient({
    os: 'android',
    hostUri: 'custom-metro.ngrok-free.app',
  });
  assert.notEqual(client.getBaseUrl(), 'http://custom-metro.ngrok-free.app:8099/api/v1');
  assert.equal(client.getBaseUrl(), 'http://10.0.2.2:8099/api/v1');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0][1], /EXPO_PUBLIC_API_BASE_URL/);
}

// 4. Explicit EXPO_PUBLIC_API_BASE_URL overrides tunnel hostUri and strips trailing slashes
{
  const { client, warnings } = loadClient({
    os: 'android',
    hostUri: 'llzlfyu-rdrishabh-8081.exp.direct',
    envUrl: 'https://bharatpath-uat.duckdns.org/api/v1///',
  });
  assert.equal(client.getBaseUrl(), 'https://bharatpath-uat.duckdns.org/api/v1');
  assert.equal(warnings.length, 0);
}

// 5. Presigned storage URLs only rewrite localhost when backendHost is an IPv4 address, never onto a tunnel/domain
{
  const { client: lanClient } = loadClient({ os: 'android', hostUri: '192.168.1.10:8081' });
  const lanPhoto = load('services/api/profilePhoto.ts', {
    'react-native': { Platform: { OS: 'android' } },
    'expo-file-system/legacy': {},
    './client': lanClient,
  });
  assert.equal(
    lanPhoto.reachableStorageUrl('http://localhost:4566/bucket/key?X-Amz-Signature=abc'),
    'http://192.168.1.10:4566/bucket/key?X-Amz-Signature=abc',
  );

  const { client: tunnelClient } = loadClient({
    os: 'android',
    hostUri: 'llzlfyu-rdrishabh-8081.exp.direct',
  });
  const tunnelPhoto = load('services/api/profilePhoto.ts', {
    'react-native': { Platform: { OS: 'android' } },
    'expo-file-system/legacy': {},
    './client': tunnelClient,
  });
  assert.equal(
    tunnelPhoto.reachableStorageUrl('http://192.168.1.10:54566/bucket/key?X-Amz-Signature=abc'),
    'http://192.168.1.10:54566/bucket/key?X-Amz-Signature=abc',
  );
}

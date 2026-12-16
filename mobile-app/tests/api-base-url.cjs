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

function loadClient({ os = 'android', hostUri, envUrl, fetchImpl }) {
  const warnings = [];
  const errors = [];
  const mod = load(
    'services/api/client.ts',
    {
      'react-native': { Platform: { OS: os } },
      'expo-constants': { __esModule: true, default: { expoConfig: hostUri ? { hostUri } : {} } },
      './errorMessages': messages,
      '@/utils/logger': {
        logger: {
          info() {},
          warn: (...args) => warnings.push(args),
          error: (...args) => errors.push(args),
        },
        sanitizeForLog: (v) => v,
      },
    },
    {
      process: { env: envUrl ? { EXPO_PUBLIC_API_BASE_URL: envUrl } : {} },
      AbortController,
      FormData,
      setTimeout,
      clearTimeout,
      fetch: fetchImpl || (async () => new Response('{}', { status: 200 })),
    },
  );
  return { client: mod, warnings, errors };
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
  assert.equal(
    tunnelPhoto.reachableStorageUrl('http://localhost:54566/bucket/key?X-Amz-Signature=abc'),
    'https://llzlfyu-rdrishabh-54566.exp.direct/bucket/key?X-Amz-Signature=abc',
  );
}

// 6. Missing ngrok tunnel 404 (ERR_NGROK_3200) is surfaced as network_error via warn, never http_404 error
(async () => {
  const { client, warnings, errors } = loadClient({
    os: 'android',
    hostUri: 'llzlfyu-rdrishabh-8081.exp.direct',
    fetchImpl: async () =>
      new Response('Tunnel llzlfyu-rdrishabh-8099.exp.direct not found', {
        status: 404,
        headers: {
          'content-type': 'text/plain',
          'ngrok-error-code': 'ERR_NGROK_3200',
        },
      }),
  });

  await assert.rejects(
    client.apiRequest('/auth/me'),
    (err) =>
      err instanceof client.ApiError &&
      err.code === 'network_error' &&
      err.status === 0 &&
      /Expo tunnel/.test(err.message),
  );
  assert.equal(errors.length, 0);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0][1], /TUNNEL GATEWAY ERROR 404 \(ERR_NGROK_3200\)/);

  // 7. Companion tunnel helper registers <prefix>-8099.exp.direct from <prefix>-8081.exp.direct
  const { ensureCompanionApiTunnel } = require('../scripts/companion-tunnel.cjs');
  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, init) => {
    calls.push({ url, method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : null });
    if (url === 'http://127.0.0.1:4040/api/tunnels' && (!init || !init.method)) {
      return new Response(
        JSON.stringify({
          tunnels: [
            { name: 'metro', public_url: 'https://llzlfyu-rdrishabh-8081.exp.direct' },
            { name: 'bharatpath-api-8099', public_url: 'https://stale-prefix-8099.exp.direct' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('{}', { status: 201, headers: { 'content-type': 'application/json' } });
  };
  try {
    const ok = await ensureCompanionApiTunnel({
      apiPort: 8099,
      storagePorts: [54566],
      checkLocalPort: async () => false,
      label: 'test',
      state: {},
    });
    assert.equal(ok, true);
    assert.equal(
      calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/bharatpath-api-8099')),
      true,
    );
    const post = calls.find((c) => c.method === 'POST');
    assert.ok(post);
    assert.equal(post.body.hostname, 'llzlfyu-rdrishabh-8099.exp.direct');
    assert.equal(post.body.addr, 8099);
    assert.equal(post.body.bind_tls, true);
  } finally {
    global.fetch = originalFetch;
  }

  // 8. previewResumeVersion falls back to /render?format=png without logger.error when /document answers 404 resume_upload_not_found
  {
    const { client: resumeClient, errors: resumeErrors } = loadClient({
      os: 'android',
      hostUri: 'llzlfyu-rdrishabh-8081.exp.direct',
      fetchImpl: async (url) => {
        if (url.endsWith('/preview')) {
          return new Response(JSON.stringify({ pages: [], has_file: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.endsWith('/document')) {
          return new Response(
            JSON.stringify({ status: 404, code: 'resume_upload_not_found', title: 'Upload not found' }),
            { status: 404, headers: { 'content-type': 'application/problem+json' } },
          );
        }
        if (url.includes('/render?format=png')) {
          return new Response(JSON.stringify({ pages: ['png-base64'], truncated: false }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('{}', { status: 200 });
      },
    });
    const resumeMod = load('services/api/resume.ts', {
      'react-native': { Platform: { OS: 'android' } },
      'expo-file-system/legacy': {},
      '@/services/files/saveToDevice': {},
      './client': resumeClient,
      '@/utils/logger': { logger: { info() {}, warn() {}, error() {}, step() {} } },
    });
    const preview = await resumeMod.previewResumeVersion('720de253-0d1c-4b83-8948-92dd895b8ce5');
    assert.deepEqual(JSON.parse(JSON.stringify(preview)), {
      pages: ['png-base64'],
      truncated: false,
      original: false,
    });
    assert.equal(resumeErrors.length, 0);
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

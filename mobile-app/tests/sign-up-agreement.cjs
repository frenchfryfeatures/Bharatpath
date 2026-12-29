/* global __dirname */
// The box ticked at sign-up reaches the server: who, when and which words.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./support/screen.cjs');

const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

/** The module on one phone, with a server that can be switched off. */
function phone() {
  const kept = {};
  const server = { down: false, sent: [] };
  const module = load('services/api/signUpAgreement.ts', {
    '@react-native-async-storage/async-storage': {
      __esModule: true,
      default: {
        getItem: async (key) => kept[key] ?? null,
        setItem: async (key, value) => { kept[key] = value; },
        removeItem: async (key) => { delete kept[key]; },
      },
    },
    './client': {
      apiRequest: async (url, options) => {
        if (server.down) throw new Error('offline');
        server.sent.push({ url, ...options });
      },
    },
  });
  return { ...module, kept, server };
}

test('a tick is sent once, with when it was made, for the account that made it', async () => {
  const app = phone();
  await app.rememberAgreement('asha@example.com');

  await app.sendAgreement('token', 'ravi@example.com');
  assert.equal(app.server.sent.length, 0, 'somebody else’s sign-in sends nothing');

  await app.sendAgreement('token', 'asha@example.com');
  await app.sendAgreement('token', 'asha@example.com');

  const [sent, ...more] = app.server.sent;
  assert.equal(more.length, 0);
  assert.equal(sent.url, '/auth/sign-up-agreement');
  assert.equal(sent.token, 'token');
  assert.equal(sent.body.version, app.SIGN_UP_AGREEMENT);
  assert.equal(sent.body.surface, 'APP');
  assert.ok(!Number.isNaN(Date.parse(sent.body.ticked_at)));
});

test('a tick that could not be sent is kept, and nothing is thrown', async () => {
  const app = phone();
  await app.rememberAgreement('asha@example.com');

  app.server.down = true;
  await app.sendAgreement('token', 'asha@example.com');
  app.server.down = false;
  await app.sendAgreement('token', 'asha@example.com');

  assert.equal(app.server.sent.length, 1);
  assert.deepEqual(app.kept, {});
});

test('the screen says the words the server records under that version', () => {
  const server = read('../backend/app/modules/identity/sign_up_agreement.py');
  const version = phone().SIGN_UP_AGREEMENT;
  const block = server.slice(server.indexOf(`"${version}": {`), server.indexOf('"BUSINESS"'));
  const recorded = [...block.slice(block.indexOf('"CANDIDATE"') + 11).matchAll(/"([^"]*)"/g)]
    .map((found) => found[1]).join('');

  const screen = read('screens/auth/SignUpScreen.tsx');
  const shown = screen
    .slice(screen.indexOf('<Text style={styles.agreeText}'), screen.indexOf("invalidField === 'terms' && errorMsg"))
    .replaceAll("{' '}", ' ')
    .replace(/=\{[^{}]*\}/g, '') // handlers hold a ">" of their own
    .replace(/<[^<>]*>/g, '')
    .replace(/\s+/g, ' ')
    .replaceAll(' ,', ',')
    .trim();

  assert.ok(recorded.startsWith('I have read and agree'), recorded);
  assert.ok(shown.startsWith(recorded), `screen: ${shown}\nserver: ${recorded}`);
});

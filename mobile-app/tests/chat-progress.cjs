/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../services/storage/chatProgress.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const stored = new Map();
const phone = {
  getItem: async (key) => stored.get(key) ?? null,
  setItem: async (key, value) => { stored.set(key, value); },
  removeItem: async (key) => { stored.delete(key); },
};
function restart(storage = phone) {
  const context = { exports: {}, require: () => ({ __esModule: true, default: storage }) };
  vm.runInNewContext(compiled, context);
  return context.exports;
}

async function main() {
  const progress = {
    account: 'asha', revision: 'r1', step: 2,
    details: { work_status: 'EXPERIENCED', experience_years: 3 },
    history: [{ key: 'experience_years', step: 1, questionIndex: 1, question: 'How many full years?', answer: '3' }],
  };
  await restart().saveChatProgress(progress);
  const back = await restart().getChatProgress('asha', 'r1');
  assert.equal(JSON.stringify(back), JSON.stringify(progress), 'answers are there after the app is closed');

  assert.equal(await restart().getChatProgress('ravi', 'r1'), null, 'never another account\'s answers');
  assert.equal(await restart().getChatProgress('asha', 'r2'), null, 'the profile was changed elsewhere since: that one wins');
  assert.equal(await restart().getChatProgress('', 'r1'), null);

  for (const broken of ['{', 'null', '{"account":"asha","revision":"r1"}']) {
    for (const key of stored.keys()) stored.set(key, broken);
    assert.equal(await restart().getChatProgress('asha', 'r1'), null, broken);
  }
  await restart().saveChatProgress(progress);
  await restart().clearChatProgress();
  assert.equal(stored.size, 0, 'nothing is left on a shared phone');

  const fail = async () => { throw new Error('storage is full'); };
  const failing = restart({ getItem: fail, setItem: fail, removeItem: fail });
  await failing.saveChatProgress(progress);
  assert.equal(await failing.getChatProgress('asha', 'r1'), null);
  await failing.clearChatProgress();

  const signOut = fs.readFileSync(path.join(__dirname, '../services/api/auth.ts'), 'utf8')
    .split('export async function signOut')[1].split('\n}')[0];
  assert.match(signOut, /clearChatProgress\(\)/, 'signing out removes them');
  console.log('Chat answers survive closing the app, stay with their account, and go at sign-out.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });

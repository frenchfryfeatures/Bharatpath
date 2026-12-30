// Sign-up could not be left by anyone whose work status was not already saved
// (2026-12-23): the button saved, the page jumped up, and nothing said why.
// "Check your details" took the place of that form (2026-12-28), and keeps the
// promise: what is not known is asked for in its own place and stops nobody.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TO_CHECK, newPhone, openApp } = require('./support/sign-up.cjs');

async function checking(missing_fields) {
  const phone = newPhone({ ...TO_CHECK, missing_fields }).signIn();
  Object.assign(phone.server.draft, { content: { full_name: 'Meena Kulkarni', skills: ['Tally'] }, saved: true, rev: 1 });
  const app = await openApp(phone, {}, { real: true });
  return { app, page: app.page, server: phone.server };
}

test('somebody whose work status is not known yet is asked for it, and can go on without it', async () => {
  const { app, page, server } = await checking([{ key: 'work_status', label: 'Work status', held_by: 'DETAILS' }]);
  const words = page.text();
  assert.ok(words.indexOf('A few more details') < words.indexOf('Work status'), words);
  await page.press('This is right, continue');
  assert.equal(server.approved.length, 1);
  assert.ok(app.find('SubscribeScreen'), 'the next page opens');
});

test('a missing phone and city are named in their own section, and nowhere else', async () => {
  const { page } = await checking([
    { key: 'phone', label: 'Mobile number', held_by: 'RESUME' }, { key: 'current_city', label: 'Current city', held_by: 'RESUME' },
  ]);
  const words = page.text();
  assert.match(words, /About you Still needed: Mobile number, Current city/);
  assert.equal(words.split('Still needed').length, 2);
  assert.doesNotMatch(words, /A few more details/);
});

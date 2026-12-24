const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.resolve(__dirname, '../services/notifications/device.ts');
const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const stored = new Map();
const calls = [];
let permission = { granted: false, canAskAgain: true };
const Notifications = {
  AndroidImportance: { HIGH: 4 },
  setNotificationHandler: () => undefined,
  setNotificationChannelAsync: async (id) => { calls.push(['channel', id]); },
  getPermissionsAsync: async () => permission,
  requestPermissionsAsync: async () => { permission = { granted: true, canAskAgain: true }; return permission; },
  getExpoPushTokenAsync: async ({ projectId }) => {
    calls.push(['token', projectId]);
    return { data: 'ExpoPushToken[abcdefghijklmnop]' };
  },
};
const dependencies = {
  'react-native': { Platform: { OS: 'android' } },
  'expo-constants': { __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'project-1' } } } }, ExecutionEnvironment: { StoreClient: 'store' } },
  'expo': { isRunningInExpoGo: () => false },
  'expo-notifications': Notifications,
  '@react-native-async-storage/async-storage': { __esModule: true, default: {
    getItem: async (key) => stored.get(key) ?? null,
    setItem: async (key, value) => { stored.set(key, value); },
    removeItem: async (key) => { stored.delete(key); },
  } },
  '@/services/api/notifications': {
    registerPushDevice: async (token, platform) => { calls.push(['register', token, platform]); },
    unregisterPushDevice: async (token) => { calls.push(['unregister', token]); },
    updatePushPreference: async (enabled) => { calls.push(['preference', enabled]); },
  },
};
const loaded = new Module(filename, module);
loaded.require = (name) => dependencies[name] ?? require(name);
loaded._compile(code, filename);

(async () => {
  const device = loaded.exports;
  device.setPushOwner('alice');
  assert.equal((await device.getDeviceNotificationStatus()).status, 'denied');
  assert.equal((await device.enablePushNotifications()).status, 'granted');
  assert.ok(calls.some(([kind, id]) => kind === 'channel' && id === 'default'));
  assert.ok(calls.some(([kind, id]) => kind === 'token' && id === 'project-1'));
  assert.ok(calls.some(([kind, token, platform]) => kind === 'register' && token === 'ExpoPushToken[abcdefghijklmnop]' && platform === 'android'));
  assert.ok(calls.some(([kind, id]) => kind === 'channel' && id === 'optional'));
  assert.ok(calls.some(([kind, on]) => kind === 'preference' && on === true), 'Allow turns the account back on: an older "Not now" had turned it off');
  const api = dependencies['@/services/api/notifications'];
  let consent = 'jobs-v2';
  api.getNotificationPreferences = async () => ({
    push_enabled: true, options: {marketing: true, consent_version: consent, quiet_start: 24},
  });
  api.markPushForeground = async (token) => calls.push(['foreground',token]);
  await device.reportEveningActivity('alice', () => true);
  consent = 'jobs-v3';
  await device.reportEveningActivity('bob', () => true);
  await device.reportEveningActivity('alice', () => false);
  assert.equal(calls.filter(([kind]) => kind==='foreground').length, 0);
  await device.reportEveningActivity('alice', () => true);
  assert.equal(calls.filter(([kind]) => kind==='foreground').length, 1);
  await device.setPhoneDisabled(true);
  assert.equal(await device.syncPushDevice(), false);
  assert.equal(await device.thisPhoneDisabled(), true);
  await device.setPhoneDisabled(false);
  assert.equal(await device.syncPushDevice(), true);
  permission = { granted: false, canAskAgain: false };
  assert.equal(await device.syncPushDevice(), false);
  assert.ok(calls.some(([kind]) => kind === 'unregister'));
  dependencies['react-native'].Platform.OS = 'ios';
  permission = { granted: false, canAskAgain: true };
  calls.length = 0;
  assert.equal((await device.enablePushNotifications()).status, 'granted');
  assert.ok(calls.some(([kind, token, platform]) => kind === 'register' && token === 'ExpoPushToken[abcdefghijklmnop]' && platform === 'ios'));
  assert.equal(calls.some(([kind]) => kind === 'channel'), false);
  // A yes in the app while the phone says no. Allowing alerts later in the
  // phone's settings has to be enough, so nothing of ours may still say no.
  await device.setPhoneDisabled(true);
  const askPhone = Notifications.requestPermissionsAsync;
  Notifications.requestPermissionsAsync = async () => ({ granted: false, canAskAgain: false });
  permission = { granted: false, canAskAgain: false };
  calls.length = 0;
  assert.deepEqual(await device.enablePushNotifications(), { status: 'denied', canAskAgain: false });
  assert.equal(await device.thisPhoneDisabled(), false, 'the phone is no longer marked off');
  assert.deepEqual(calls, [['preference', true]], 'the account is back on, and nothing is registered');
  permission = { granted: true, canAskAgain: true };
  assert.equal(await device.syncPushDevice(), true, 'allowed in the phone settings');
  Notifications.requestPermissionsAsync = askPhone;
  // BP-10: student A signs out offline, student B signs in on the same phone.
  permission = { granted: true, canAskAgain: true };
  device.setPushOwner('student-a');
  calls.length = 0;
  assert.equal(await device.syncPushDevice(), true);
  assert.ok(calls.some(([kind]) => kind === 'register'), 'A registers');
  dependencies['@/services/api/notifications'].unregisterPushDevice = async () => { throw new Error('offline'); };
  await assert.rejects(device.unregisterCurrentPushDevice());
  device.setPushOwner('student-b');
  calls.length = 0;
  assert.equal(await device.syncPushDevice(), true);
  assert.ok(calls.some(([kind]) => kind === 'register'), 'B registers this phone even though A could not unregister offline');
  calls.length = 0;
  assert.equal(await device.syncPushDevice(), true);
  assert.equal(calls.some(([kind]) => kind === 'register'), false, "B's own fresh registration is reused");
  // BP-11: permission granted but registration failed is reported as such.
  dependencies['@/services/api/notifications'].registerPushDevice = async () => { throw new Error('offline'); };
  device.setPushOwner('student-c');
  const enabled = await device.enablePushNotifications();
  assert.equal(enabled.status, 'granted');
  assert.equal(enabled.registered, false, 'A failed registration is not reported as delivery');
  console.log('Android and iOS push permission, registration, and revocation checks passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });

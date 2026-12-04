/**
 * The session's tokens, kept in the OS credential store (BP-24).
 *
 * Native: `expo-secure-store` (iOS Keychain, Android Keystore-backed
 * EncryptedSharedPreferences). AsyncStorage is a plain file any backup or
 * rooted device reads, which is no place for a 30-day refresh token.
 *
 * SecureStore warns above ~2 KB a value, and a Cognito refresh token is
 * close to that, so each token is written in chunks under one manifest.
 *
 * Web has no credential store; there the browser's storage is all there is,
 * as it is for every web app, so this falls back to AsyncStorage
 * (localStorage).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export interface SessionTokens {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
}

const PREFIX = 'bharatpath.session';
const CHUNK = 1800;
const NAMES = ['accessToken', 'refreshToken', 'idToken'] as const;

type SecureStoreModule = typeof import('expo-secure-store');

let secureStore: SecureStoreModule | null | undefined;
function loadSecureStore(): SecureStoreModule | null {
  if (secureStore !== undefined) return secureStore;
  if (Platform.OS === 'web') {
    secureStore = null;
    return secureStore;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    secureStore = require('expo-secure-store') as SecureStoreModule;
  } catch {
    secureStore = null;
  }
  return secureStore;
}

async function setItem(key: string, value: string): Promise<void> {
  const store = loadSecureStore();
  if (store) await store.setItemAsync(key, value);
  else await AsyncStorage.setItem(key, value);
}

async function getItem(key: string): Promise<string | null> {
  const store = loadSecureStore();
  return store ? store.getItemAsync(key) : AsyncStorage.getItem(key);
}

async function removeItem(key: string): Promise<void> {
  const store = loadSecureStore();
  if (store) await store.deleteItemAsync(key);
  else await AsyncStorage.removeItem(key);
}

async function writeValue(name: string, value: string | undefined): Promise<void> {
  await removeValue(name);
  if (!value) return;
  const parts: string[] = [];
  for (let i = 0; i < value.length; i += CHUNK) parts.push(value.slice(i, i + CHUNK));
  for (let i = 0; i < parts.length; i += 1) await setItem(`${PREFIX}.${name}.${i}`, parts[i]);
  await setItem(`${PREFIX}.${name}.n`, String(parts.length));
}

async function readValue(name: string): Promise<string | undefined> {
  const count = Number(await getItem(`${PREFIX}.${name}.n`));
  if (!Number.isInteger(count) || count <= 0) return undefined;
  let value = '';
  for (let i = 0; i < count; i += 1) {
    const part = await getItem(`${PREFIX}.${name}.${i}`);
    if (part === null) return undefined; // torn write: treat as absent
    value += part;
  }
  return value;
}

async function removeValue(name: string): Promise<void> {
  const count = Number(await getItem(`${PREFIX}.${name}.n`));
  await removeItem(`${PREFIX}.${name}.n`);
  if (Number.isInteger(count) && count > 0) {
    for (let i = 0; i < count; i += 1) await removeItem(`${PREFIX}.${name}.${i}`);
  }
}

export async function saveSessionTokens(tokens: SessionTokens): Promise<void> {
  for (const name of NAMES) await writeValue(name, tokens[name]);
}

export async function readSessionTokens(): Promise<SessionTokens | null> {
  const accessToken = await readValue('accessToken');
  if (!accessToken) return null;
  return {
    accessToken,
    refreshToken: await readValue('refreshToken'),
    idToken: await readValue('idToken'),
  };
}

export async function clearSessionTokens(): Promise<void> {
  for (const name of NAMES) await removeValue(name);
}

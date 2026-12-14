/**
 * The language a student picked (BP-22, 2026-12-02).
 *
 * Picked before sign-up, so it is kept on the device first and written to
 * the account's `locale` (PATCH /notifications/preferences) once there is a
 * session. The account's value is what the server speaks in: notification
 * bodies and interview questions read aloud. A restored account keeps it,
 * because it lives on the account, not only here.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest } from '@/services/api/client';

/**
 * English only for now (2026-12-04): the "Pick your language" step and the
 * profile's Language row are hidden, and nothing saved on a device is written
 * to the account. Set to true to bring them back.
 */
export const LANGUAGE_CHOICE_ENABLED: boolean = false;

/** The server's `LocaleCode` (backend notifications/schemas.py). */
export const SUPPORTED_LOCALES = ['en', 'hi', 'bn', 'mr', 'pa', 'te', 'ta', 'gu', 'kn'] as const;
export type LocaleCode = (typeof SUPPORTED_LOCALES)[number];

const KEY = 'bp.locale.v1';
const PENDING_KEY = 'bp.locale.pendingSync.v1';

export function isLocaleCode(value: unknown): value is LocaleCode {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export async function getSavedLocale(): Promise<LocaleCode | null> {
  const value = await AsyncStorage.getItem(KEY);
  return isLocaleCode(value) ? value : null;
}

/** Remember the choice and mark it for the account. */
export async function saveLocale(locale: LocaleCode): Promise<void> {
  await AsyncStorage.multiSet([[KEY, locale], [PENDING_KEY, '1']]);
}

/**
 * Write a choice made on this device to the signed-in account. Call when a
 * session exists. A failure leaves it pending for the next call.
 */
export async function syncSavedLocale(): Promise<void> {
  if (!LANGUAGE_CHOICE_ENABLED) return;
  if ((await AsyncStorage.getItem(PENDING_KEY)) !== '1') return;
  const locale = await getSavedLocale();
  if (!locale) {
    await AsyncStorage.removeItem(PENDING_KEY);
    return;
  }
  await apiRequest('/notifications/preferences', { method: 'PATCH', body: { locale } });
  await AsyncStorage.removeItem(PENDING_KEY);
}

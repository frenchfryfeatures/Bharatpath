// The box ticked at sign-up, kept until there is an account to record it against.
// The first signed-in request sends it, and the server keeps who, when and which words.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest } from './client';

/** Names the words beside the box. The server holds them under this name. */
export const SIGN_UP_AGREEMENT = '2026-12-29';

const key = (email: string) => `@bharatpath:sign_up_agreement:${email}`;

export async function rememberAgreement(email: string): Promise<void> {
  const ticked = { version: SIGN_UP_AGREEMENT, ticked_at: new Date().toISOString() };
  await AsyncStorage.setItem(key(email), JSON.stringify(ticked)).catch(() => undefined);
}

/** Never fails a sign-in: what cannot be sent now is kept for the next one. */
export async function sendAgreement(token: string, email: string): Promise<void> {
  try {
    const ticked = JSON.parse((await AsyncStorage.getItem(key(email))) ?? 'null');
    if (!ticked) return;
    await apiRequest('/auth/sign-up-agreement', {
      method: 'POST',
      token,
      skipAuthRefresh: true,
      body: { ...ticked, surface: 'APP' },
    });
    await AsyncStorage.removeItem(key(email));
  } catch {
    // Kept.
  }
}

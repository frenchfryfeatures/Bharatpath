/**
 * Whether this account's first score has been revealed on this phone
 * (2026-12-28). `waiting`: they had none when Home first asked, so the next one
 * is their first. An account that already had one is `seen` from the start.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export type RevealMark = 'waiting' | 'seen';
const keyOf = (userId: string) => `@bharatpath:score_reveal:${userId}`;

export async function getRevealMark(userId: string): Promise<RevealMark | null> {
  const kept = await AsyncStorage.getItem(keyOf(userId)).catch(() => null);
  return kept === 'waiting' || kept === 'seen' ? kept : null;
}

export async function setRevealMark(userId: string | null | undefined, mark: RevealMark): Promise<void> {
  if (userId) await AsyncStorage.setItem(keyOf(userId), mark).catch(() => undefined);
}

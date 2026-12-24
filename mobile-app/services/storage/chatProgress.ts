import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ConversationAnswer } from '@/screens/onboarding/conversationQuestions';
import type { CareerDetails } from '@/services/api/career';

const KEY = '@bharatpath:chat_progress';

/**
 * Where a candidate is in the guided chat. The profile is saved only when a whole section has been answered, so
 * without this every answer since then was lost when the app closed.
 */
export interface ChatProgress {
  account: string;
  /** `details_revision` of the saved profile these answers continue from. */
  revision: string;
  step: number;
  details: CareerDetails;
  history: ConversationAnswer[];
}

export async function saveChatProgress(progress: ChatProgress): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // The chat still works; it just starts from the saved profile next time.
  }
}

/** Null for another account, and once the saved profile has changed: on the website, say, or by a new resume. */
export async function getChatProgress(account: string, revision: string | undefined): Promise<ChatProgress | null> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as ChatProgress | null;
    return saved && account && saved.account === account && saved.revision === revision &&
      saved.details && Array.isArray(saved.history) && Number.isInteger(saved.step) ? saved : null;
  } catch {
    return null;
  }
}

export async function clearChatProgress(): Promise<void> {
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
}

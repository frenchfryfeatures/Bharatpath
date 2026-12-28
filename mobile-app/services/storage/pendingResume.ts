import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import type { UploadedFileMeta } from '@/screens/onboarding/ResumeIntakeScreen';

const KEY = '@bharatpath:pending_resume';

export interface PendingResume {
  file: UploadedFileMeta;
  email?: string;
  versionId?: string;
}

const SIGN_UP_KEY = '@bharatpath:sign_up';

/**
 * What was typed on Sign Up, until the account has it (2026-12-28). It used to
 * be kept only beside a chosen file, so closing the app before the email code
 * lost the phone number and the college code. Never the password.
 */
export interface SignUpTyped {
  email: string;
  fullName: string;
  phone: string;
  referralCode: string;
}

export async function keepSignUp(typed: SignUpTyped): Promise<void> {
  await AsyncStorage.setItem(SIGN_UP_KEY, JSON.stringify({ ...typed, email: typed.email.trim().toLowerCase() }));
}

export async function getSignUp(): Promise<SignUpTyped | null> {
  try {
    const typed = JSON.parse((await AsyncStorage.getItem(SIGN_UP_KEY)) ?? 'null') as SignUpTyped | null;
    return typed?.email ? typed : null;
  } catch {
    return null;
  }
}

/** What `email` typed. Anyone else's is deleted: this may be a shared phone. */
export async function claimSignUp(email: string | null | undefined): Promise<SignUpTyped | null> {
  const typed = await getSignUp();
  if (!typed || typed.email === email?.trim().toLowerCase()) return typed;
  await clearSignUp();
  return null;
}

export async function clearSignUp(): Promise<void> {
  await AsyncStorage.removeItem(SIGN_UP_KEY);
}

/** Keep the actual bytes outside the picker cache until scoring has finished. */
export async function keepPendingResume(file: UploadedFileMeta): Promise<PendingResume> {
  if (!file.fileUri) throw new Error('The selected resume is unavailable. Choose it again.');
  const previous = await getPendingResume();
  let stored = file;
  if (Platform.OS !== 'web') {
    const source = new File(file.fileUri);
    if (!source.exists) throw new Error('The selected resume is unavailable. Choose it again.');
    const directory = new Directory(Paths.document, 'pending-resumes');
    directory.create({ idempotent: true, intermediates: true });
    const extension = file.fileName.toLowerCase().endsWith('.docx') ? '.docx' : '.pdf';
    const destination = new File(directory, `${Date.now()}-${Math.random().toString(36).slice(2)}${extension}`);
    source.copy(destination);
    stored = { ...file, fileUri: destination.uri };
  }
  const pending = { file: stored };
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(pending));
  } catch (error) {
    if (stored.fileUri !== file.fileUri) new File(stored.fileUri!).delete();
    throw error;
  }
  if (previous?.file.fileUri && previous.file.fileUri !== stored.fileUri) removeOwnedFile(previous.file.fileUri);
  return pending;
}

export async function getPendingResume(): Promise<PendingResume | null> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return null;
  try {
    const pending = JSON.parse(raw) as PendingResume;
    if (!pending.file?.fileUri) return null;
    if (Platform.OS !== 'web' && !new File(pending.file.fileUri).exists) return null;
    return pending;
  } catch {
    return null;
  }
}

/**
 * The pending resume, if it belongs to `email`; otherwise it is deleted
 * (BP-01). On a shared phone the next person to sign in is not its owner: it
 * used to be accepted for anyone and uploaded as their resume. The owner is
 * stamped as it is chosen (`updatePendingResume`).
 */
export async function claimPendingResume(email: string | null | undefined): Promise<PendingResume | null> {
  const pending = await getPendingResume();
  if (!pending) return null;
  const owner = pending.email?.trim().toLowerCase();
  if (owner && email && owner === email.trim().toLowerCase()) return pending;
  await clearPendingResume();
  return null;
}

export async function updatePendingResume(change: Partial<Omit<PendingResume, 'file'>>): Promise<void> {
  const pending = await getPendingResume();
  if (pending) await AsyncStorage.setItem(KEY, JSON.stringify({ ...pending, ...change }));
}

function removeOwnedFile(uri: string): void {
  if (Platform.OS === 'web') return;
  const directory = new Directory(Paths.document, 'pending-resumes');
  if (!uri.startsWith(`${directory.uri}/`)) return;
  const file = new File(uri);
  if (file.exists) file.delete();
}

export async function clearPendingResume(): Promise<void> {
  const pending = await getPendingResume();
  await AsyncStorage.removeItem(KEY);
  if (pending?.file.fileUri) removeOwnedFile(pending.file.fileUri);
}

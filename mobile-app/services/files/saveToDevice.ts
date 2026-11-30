/**
 * Save a downloaded file to the phone (2026-11-23, choice added 2026-11-27).
 *
 * Android asks every time, in the app's dialog:
 * - **Save to Downloads** -- written straight into the public Downloads
 *   collection through MediaStore (`react-native-blob-util`). No folder
 *   picker, no permission. This is the main button.
 * - **Choose a folder** -- Android's folder picker (Storage Access
 *   Framework). The folder is remembered and offered by name next time.
 *
 * Why not just the picker: since Android 11 the picker refuses the top of
 * `Download` ("Can't use this folder -- to protect your privacy"), and the
 * picker used to open exactly there, so the only folder it showed was the one
 * it would not accept. It now opens wherever Android chooses, and the dialog
 * says which folder cannot be picked.
 *
 * Android 9 and older have no MediaStore Downloads collection; there "Save to
 * Downloads" opens the picker, where the Download folder itself is allowed.
 *
 * iOS: apps cannot write to a "Downloads" folder; the system sheet's "Save to
 * Files" is the platform's save, so that is what opens.
 */
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppAlert, type AlertButton } from '@/components/feedback/AppAlert';

const SAVE_DIRECTORY_KEY = '@bharatpath:save_directory_uri';
/** Android 10, the first with a MediaStore Downloads collection. */
const ANDROID_Q = 29;

export type SaveOutcome =
  | { kind: 'saved'; where: string }
  | { kind: 'handed-to-system' }
  | { kind: 'cancelled' };

type Destination = 'downloads' | 'remembered' | 'choose' | 'cancel';

function baseName(filename: string): string {
  return filename.replace(/\.[^.]+$/, '');
}

/** "content://…/tree/primary%3ADownload%2FBharatPath" -> "BharatPath". */
export function folderLabel(directoryUri: string): string {
  const tree = directoryUri.split('/tree/')[1] ?? directoryUri;
  const decoded = decodeURIComponent(tree.split('/document/')[0]);
  const path = decoded.includes(':') ? decoded.slice(decoded.indexOf(':') + 1) : decoded;
  const last = path.split('/').filter(Boolean).pop();
  return last || 'your folder';
}

async function rememberedDirectory(): Promise<string | null> {
  const remembered = await AsyncStorage.getItem(SAVE_DIRECTORY_KEY);
  if (!remembered) return null;
  try {
    // Still writable? A revoked grant or a deleted folder throws here.
    await FileSystem.StorageAccessFramework.readDirectoryAsync(remembered);
    return remembered;
  } catch {
    await AsyncStorage.removeItem(SAVE_DIRECTORY_KEY);
    return null;
  }
}

/**
 * The app's own dialog (`AppAlert`), buttons stacked, Downloads first. Back,
 * the close button and Cancel all cancel.
 */
function askDestination(remembered: string | null): Promise<Destination> {
  return new Promise((resolve) => {
    let settled = false;
    const pick = (choice: Destination) => () => {
      if (settled) return;
      settled = true;
      resolve(choice);
    };
    const buttons: AlertButton[] = [{ text: 'Save to Downloads', onPress: pick('downloads') }];
    if (remembered) buttons.push({ text: `Save to ${folderLabel(remembered)}`, style: 'secondary', onPress: pick('remembered') });
    buttons.push(
      { text: remembered ? 'Choose another folder' : 'Choose a folder', style: 'secondary', onPress: pick('choose') },
      { text: 'Cancel', style: 'cancel', onPress: pick('cancel') },
    );
    AppAlert.alert(
      'Save your resume',
      "Save it in your phone's Downloads folder, or choose a folder. Android does not let apps "
        + 'use the main Download folder from the folder picker, so pick or create a folder inside it.',
      buttons,
      { stackActions: true, showCloseButton: true, closeButtonLabel: 'Cancel saving', onDismiss: pick('cancel') },
    );
  });
}

/** Opens Android's folder picker; null when the user backs out. */
async function chooseDirectory(): Promise<string | null> {
  const SAF = FileSystem.StorageAccessFramework;
  // No starting folder: opening at the top of Download showed only the
  // folder Android refuses.
  const permission = await SAF.requestDirectoryPermissionsAsync(null);
  if (!permission.granted) return null;
  await AsyncStorage.setItem(SAVE_DIRECTORY_KEY, permission.directoryUri);
  return permission.directoryUri;
}

async function writeIntoDirectory(directory: string, localUri: string, filename: string, mimeType: string) {
  const SAF = FileSystem.StorageAccessFramework;
  const target = await SAF.createFileAsync(directory, baseName(filename), mimeType);
  const data = await FileSystem.readAsStringAsync(localUri, { encoding: FileSystem.EncodingType.Base64 });
  await FileSystem.writeAsStringAsync(target, data, { encoding: FileSystem.EncodingType.Base64 });
}

async function writeIntoDownloads(localUri: string, filename: string, mimeType: string) {
  // Loaded here so web and iOS bundles never touch the native module.
  const { default: ReactNativeBlobUtil } = await import('react-native-blob-util');
  const path = decodeURI(localUri.replace(/^file:\/\//, ''));
  await ReactNativeBlobUtil.MediaCollection.copyToMediaStore(
    { name: filename, parentFolder: '', mimeType },
    'Download',
    path,
  );
}

async function saveOnAndroid(localUri: string, filename: string, mimeType: string): Promise<SaveOutcome> {
  const remembered = await rememberedDirectory();
  const choice = await askDestination(remembered);
  if (choice === 'cancel') return { kind: 'cancelled' };

  if (choice === 'downloads' && Number(Platform.Version) >= ANDROID_Q) {
    await writeIntoDownloads(localUri, filename, mimeType);
    return { kind: 'saved', where: 'Downloads' };
  }

  // "Downloads" on Android 9 and older also lands here: the picker accepts
  // the Download folder itself on those versions.
  const directory = choice === 'remembered' && remembered ? remembered : await chooseDirectory();
  if (!directory) return { kind: 'cancelled' };
  await writeIntoDirectory(directory, localUri, filename, mimeType);
  return { kind: 'saved', where: folderLabel(directory) };
}

/** `localUri` must be a file in the app's cache or document directory. */
export async function saveFileToDevice(
  localUri: string,
  filename: string,
  mimeType: string,
): Promise<SaveOutcome> {
  if (Platform.OS === 'android') return saveOnAndroid(localUri, filename, mimeType);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Saving files is not available on this device.');
  await Sharing.shareAsync(localUri, {
    mimeType,
    UTI: mimeType === 'application/pdf' ? 'com.adobe.pdf' : undefined,
    dialogTitle: 'Save your resume',
  });
  return { kind: 'handed-to-system' };
}

/** The toast after a save; null when there is nothing to say. */
export function savedMessage(outcome: SaveOutcome): string | null {
  return outcome.kind === 'saved' ? `Resume saved to ${outcome.where}.` : null;
}

/** Extension and MIME type for a file the server sent. */
export function describeDownload(contentType: string | undefined, fallbackName: string) {
  const type = (contentType || '').split(';')[0].trim().toLowerCase();
  if (type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return { mimeType: type, filename: `${baseName(fallbackName)}.docx` };
  }
  if (type === 'application/msword') return { mimeType: type, filename: `${baseName(fallbackName)}.doc` };
  return { mimeType: 'application/pdf', filename: `${baseName(fallbackName)}.pdf` };
}

/**
 * Save a downloaded file to the phone (2026-11-23, choice added 2026-11-27).
 *
 * Android asks every time, in the app's dialog:
 * - **Save to Downloads** -- written straight into the public Downloads
 *   collection through MediaStore (`react-native-blob-util`). No folder
 *   picker, no permission. This is the main button.
 * - **Choose a folder** -- Android's folder picker (Storage Access
 *   Framework), every time. The choice is not remembered: offering the last
 *   folder by name ("Save to DCIM") read as an option the app had made up
 *   (removed 2026-11-30). A grant saved by an older version is dropped.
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

type Destination = 'downloads' | 'choose' | 'cancel';

function baseName(filename: string): string {
  return filename.replace(/\.[^.]+$/, '');
}

/** "content://…/tree/primary%3ADownload%2FBharatPath" -> "BharatPath", for
 * the "Resume saved to …" message. */
export function folderLabel(directoryUri: string): string {
  const tree = directoryUri.split('/tree/')[1] ?? directoryUri;
  const decoded = decodeURIComponent(tree.split('/document/')[0]);
  const path = decoded.includes(':') ? decoded.slice(decoded.indexOf(':') + 1) : decoded;
  const last = path.split('/').filter(Boolean).pop();
  return last || 'your folder';
}

/** Drop a folder an older version of the app remembered. Best effort. */
async function forgetRememberedDirectory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SAVE_DIRECTORY_KEY);
  } catch {
    // Nothing to do: the key is never read any more.
  }
}

/**
 * The app's own dialog (`AppAlert`), buttons stacked, Downloads first. Back
 * and the close button cancel.
 */
function askDestination(): Promise<Destination> {
  return new Promise((resolve) => {
    let settled = false;
    const pick = (choice: Destination) => () => {
      if (settled) return;
      settled = true;
      resolve(choice);
    };
    const buttons: AlertButton[] = [
      { text: 'Save to Downloads', onPress: pick('downloads') },
      { text: 'Choose a folder', style: 'secondary', onPress: pick('choose') },
    ];
    AppAlert.alert(
      'Save your resume',
      'Save to Downloads, or pick a subfolder on your phone.',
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
  void forgetRememberedDirectory();
  const choice = await askDestination();
  if (choice === 'cancel') return { kind: 'cancelled' };

  if (choice === 'downloads' && Number(Platform.Version) >= ANDROID_Q) {
    await writeIntoDownloads(localUri, filename, mimeType);
    return { kind: 'saved', where: 'Downloads' };
  }

  // "Downloads" on Android 9 and older also lands here: the picker accepts
  // the Download folder itself on those versions.
  const directory = await chooseDirectory();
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
/**
 * `Priya_Sharma_BharatPath`, the name every resume download is saved under
 * (2026-11-30). The server sends it (`download_filename`, or the PDF's
 * Content-Disposition) and this is the same rule for when it does not:
 * first and last word, capitalised, ASCII only.
 */
export function resumeDownloadName(fullName?: string | null): string {
  const words = (fullName || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .match(/[A-Za-z0-9]+/g) ?? [];
  const parts = (words.length > 1 ? [...words.slice(0, 1), ...words.slice(-1)] : words)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return [...(parts.length ? parts : ['Resume']), 'BharatPath'].join('_');
}

/** The file name in a Content-Disposition header, or null. */
export function attachmentName(header: string | null | undefined): string | null {
  const match = /filename="?([^";]+)"?/i.exec(header || '');
  return match ? match[1].trim() : null;
}

export function describeDownload(contentType: string | undefined, fallbackName: string) {
  const type = (contentType || '').split(';')[0].trim().toLowerCase();
  if (type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return { mimeType: type, filename: `${baseName(fallbackName)}.docx` };
  }
  if (type === 'application/msword') return { mimeType: type, filename: `${baseName(fallbackName)}.doc` };
  return { mimeType: 'application/pdf', filename: `${baseName(fallbackName)}.pdf` };
}

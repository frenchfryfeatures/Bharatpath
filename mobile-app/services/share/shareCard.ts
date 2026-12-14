/**
 * Share the Bharatpath Card as an image (2026-12-01).
 *
 * The card is captured on screen (`ShareResultScreen`, react-native-view-shot)
 * as a JPEG and handed to the phone's share sheet. It used to be one line of
 * text. The image is what was on screen, so it says no more than the card:
 * the band, or the exact score only when the candidate turned that on.
 *
 * iOS takes the image and the caption together. Android's sheet takes a file
 * or text through these modules, not both, so there the image goes alone --
 * the card already says what the caption says. Only when the capture failed
 * (an older build without the view-shot native module) does the text go
 * instead, so Share never silently does nothing.
 */
import { Platform, Share } from 'react-native';
import * as Sharing from 'expo-sharing';
import { UI_SCORE_MAX } from '@/services/api/scoring';

export interface ShareCardInput {
  imageUri: string | null;
  showExact: boolean;
  score?: number;
  band?: string;
}

/** The caption: says no more than the card. */
export function cardCaption({ showExact, score, band }: Omit<ShareCardInput, 'imageUri'>): string {
  const bandStr = band ? `${band} band` : 'a verified Bharatpath Score';
  const scoreStr = showExact && score ? `${score}/${UI_SCORE_MAX} (${band ?? 'verified'})` : bandStr;
  return `I reached ${scoreStr} on BharatPath! Verify your Bharatpath Score and get discovered by top employers.`;
}

export async function shareBharatpathCard(input: ShareCardInput): Promise<void> {
  const message = cardCaption(input);
  try {
    if (input.imageUri) {
      if (Platform.OS === 'ios') {
        await Share.share({ url: input.imageUri, message });
        return;
      }
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(input.imageUri, {
          mimeType: 'image/jpeg',
          UTI: 'public.jpeg',
          dialogTitle: 'Share your Bharatpath Card',
        });
        return;
      }
    }
    await Share.share({ message });
  } catch {
    // User cancelled the share sheet.
  }
}

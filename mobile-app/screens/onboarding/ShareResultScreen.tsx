import { BrandWordmark } from "@/components/BrandWordmark";
import { CardArt } from '@/components/cards/CardArt';
import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Image,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ArrowLeft, CalendarBlank, ShareNetwork } from 'phosphor-react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';

/**
 * `score` and `bandName` come from `GET /candidate/score/me` via the caller.
 * Until a score exists the card shows a dash rather than a stand-in number -
 * see the note in `ScoreRevealScreen.tsx` for what has to run to produce one.
 *
 * `candidateField` and `candidateCity` are still placeholders. A city can be
 * read from `GET /candidate/profile`; the field of study has no endpoint and
 * would have to come from the confirmed resume version's education.
 */
export interface ShareResultScreenProps {
  score?: number;
  maxScore?: number;
  bandName?: string;
  candidateName?: string;
  candidateField?: string;
  candidateCity?: string;
  scoreDate?: string;
  onBack?: () => void;
  /** Share the card image, or use the score caption if image capture failed. */
  onShare?: (imageUri: string | null) => void | Promise<void>;
}

export function ShareResultScreen({
  score,
  maxScore = 1000,
  bandName,
  candidateName,
  candidateField,
  candidateCity,
  scoreDate,
  onBack,
  onShare,
}: ShareResultScreenProps) {
  const [sharing, setSharing] = useState(false);
  const cardRef = useRef<View>(null);
  // The number and band keep their share of the card, so on a narrow phone they stay under the picture.
  const scale = Math.min(1, (Math.min(useWindowDimensions().width, 420) - Spacing.lg * 2) / 335);
  const sized = (style: { fontSize: number; lineHeight: number }) => ({ fontSize: style.fontSize * scale, lineHeight: style.lineHeight * scale });

  // Capture the preview with the exact score and band.
  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      let imageUri: string | null = null;
      try {
        imageUri = await captureRef(cardRef, {
          format: 'jpg',
          quality: 0.95,
          result: 'tmpfile',
          fileName: 'bharatpath-card',
        });
      } catch {
        imageUri = null;
      }
      await onShare?.(imageUri);
    } finally {
      setSharing(false);
    }
  };

  const sanitizeField = (field?: string) => {
    if (!field) return '';
    return field
      .replace(/\s*[({\[]\s*$/, '')
      .replace(/[,·•|-]\s*$/, '')
      .trim();
  };

  const detailsParts = [candidateName, sanitizeField(candidateField), candidateCity]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p));
  const detailsLine = detailsParts.join(' · ');

  const formattedDate = scoreDate?.trim() || (() => {
    const now = new Date();
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return `${months[now.getMonth()]} ${now.getFullYear()}`;
  })();

  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Top Navigation Bar */}
          <View style={styles.topBar}>
            <Pressable
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.buttonPressed,
              ]}
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <ArrowLeft size={16} color={Colors.navy} weight="bold" />
            </Pressable>
            <Text style={styles.navTitle}>Share your Bharatpath Card</Text>
          </View>

          {/* Social Share Card - captured as the shared image. The wrapper
              paints the canvas colour so the JPEG's rounded corners are not
              black (JPEG has no transparency). */}
          <View ref={cardRef} collapsable={false} style={styles.captureFrame}>
            <View style={styles.shareCard}>
              <CardArt />

              {/* Top Brand Logo Row */}
              <View style={styles.brandRow}>
                {/* The logo's navy is lost on purple. */}
                <View style={styles.logoTile}>
                  <Image
                    source={require('../../assets/icons/bharatpath-icon.png')}
                    style={styles.logoMark}
                    resizeMode="contain"
                  />
                </View>
                <BrandWordmark style={styles.brandName} light />
              </View>

              <View style={styles.exactScoreContainer}>
                <View style={styles.scoreRow}>
                  <Text
                    style={[styles.bigScoreText, sized(styles.bigScoreText)]}
                    maxFontSizeMultiplier={1}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                  >
                    {score ?? '-'}
                  </Text>
                  <Text style={styles.maxScoreText} numberOfLines={1}>/ {maxScore}</Text>
                </View>
                <Text
                  style={[styles.revealedBandText, sized(styles.revealedBandText)]}
                  maxFontSizeMultiplier={1}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {bandName || 'Not scored yet'}
                </Text>
              </View>

              {/* Candidate Info Footer */}
              <View style={styles.metaContainer}>
                {detailsLine ? (
                  <Text
                    style={styles.candidateDetails}
                    numberOfLines={2}
                    ellipsizeMode="tail"
                  >
                    {detailsLine}
                  </Text>
                ) : null}
                <View style={styles.dateRow}>
                  <CalendarBlank size={15} color="#C9BCFB" />
                  <Text style={styles.dateMeta} numberOfLines={1}>
                    SCORED FROM MY RESUME · {formattedDate}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* Bottom Action: Share */}
          <View style={styles.actionButtonsRow}>
            <Pressable
              style={({ pressed }) => [
                styles.shareButton,
                pressed && styles.buttonPressed,
                sharing && styles.shareButtonBusy,
              ]}
              onPress={handleShare}
              disabled={sharing}
              accessibilityRole="button"
              accessibilityLabel="Share your Bharatpath Card as an image"
              accessibilityState={{ busy: sharing, disabled: sharing }}
            >
              {sharing ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <ShareNetwork size={18} color="#FFFFFF" weight="bold" />
              )}
              <Text style={styles.shareButtonText}>Share</Text>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFCF7', // Canvas background
  },
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.lg, // 20px
    paddingTop: Spacing.md, // 12px
    paddingBottom: Spacing.xxl, // 40px
    gap: Spacing.lg, // 20px
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md, // 12px
    paddingBottom: 4,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  navTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: Colors.navy, // #0A1931
    flex: 1,
  },
  captureFrame: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    // Fill the rounded corners with the page colour when capturing the JPEG.
    backgroundColor: '#FFFCF7',
  },
  shareCard: {
    width: '100%',
    backgroundColor: '#3D2AA4',
    borderRadius: 26,
    padding: 24,
    aspectRatio: 4 / 5,
    minHeight: 350,
    gap: 12,
    shadowColor: 'rgba(10, 25, 49, 0.4)',
    shadowOffset: { width: 0, height: 26 },
    shadowOpacity: 1,
    shadowRadius: 54,
    elevation: 8,
    overflow: 'hidden',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoTile: {
    padding: 5,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
  },
  logoMark: {
    width: 20,
    height: 20,
  },
  brandName: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 17,
    lineHeight: 21,
    letterSpacing: -0.2,
    color: '#FFFFFF',
  },
  exactScoreContainer: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  bigScoreText: {
    fontFamily: 'GeneralSans-Bold',
    flexShrink: 1,
    fontSize: 72,
    lineHeight: 84,
    letterSpacing: -2.5,
    color: '#FFFFFF',
  },
  maxScoreText: {
    fontFamily: 'SpaceMono-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#C9BCFB',
    paddingBottom: 13,
  },
  revealedBandText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.5,
    color: '#FFD95A',
  },
  metaContainer: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.2)',
    paddingTop: 12,
    gap: 4,
  },
  candidateDetails: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    lineHeight: 18,
    color: 'rgba(255, 255, 255, 0.9)',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateMeta: {
    flexShrink: 1,
    fontFamily: 'SpaceMono-Regular',
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.6,
    color: '#C9BCFB',
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md, // 12px
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
  },
  shareButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#5F4DB2',
    paddingVertical: 18,
    borderRadius: Radii.pill, // 999
  },
  shareButtonBusy: {
    opacity: 0.7,
  },
  shareButtonText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
});

import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ShareNetwork } from 'phosphor-react-native';
import { useAuthContext } from '@/context/AuthContext';
import { setRevealMark } from '@/services/storage/scoreReveal';
import { Radii } from '@/theme/tokens';
import { bandIndex, bandLabel, SCORE_BANDS, UI_SCORE_MAX } from '@/services/api/scoring';

/**
 * The first time a candidate sees a score: the number, a marker on a plain
 * track, and the band.
 *
 * It is drawn flat on purpose (design-system section 1), and it says nothing
 * about another band or about what would raise the score: the client
 * removed score explanation (2026-08-27, re-confirmed 2026-09-11). The design
 * mock-ups of a breakdown, with their stand-in numbers, went on 2026-12-22.
 *
 * With no score there is no number here, only a dash. A score needs a worker
 * and the Layer 1 model: see `ScoringScreen.tsx`.
 */
interface ScoreRevealScreenProps {
  score?: number;
  band?: string | null;
  onContinue?: () => void;
  onShare?: () => void;
}

/** How far below the score the count-up starts. */
const COUNT_UP_SPAN = 40;

export function ScoreRevealScreen({ score, band, onContinue, onShare }: ScoreRevealScreenProps) {
  // Shown once from Home, wherever they saw it first.
  const { session } = useAuthContext();
  useEffect(() => { if (score != null) void setRevealMark(session?.userId, 'seen'); }, [score, session?.userId]);
  const lowest = SCORE_BANDS[0].low;
  const from = score == null ? 0 : Math.max(lowest, score - COUNT_UP_SPAN);
  const [shown, setShown] = useState(from);
  const reached = band ? bandIndex(band) : 0;
  const position = score == null ? 0 : Math.min(1, Math.max(0, (score - lowest) / (UI_SCORE_MAX - lowest)));

  useEffect(() => {
    if (score == null) return;
    let current = from;
    const interval = setInterval(() => {
      current = Math.min(score, current + Math.max(1, Math.round((score - current) / 5)));
      setShown(current);
      if (current >= score) clearInterval(interval);
    }, 32);
    return () => clearInterval(interval);
  }, [score, from]);

  return (
    <View style={styles.root}>
      <StatusBar style="light" animated />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={styles.topSection}>
            <View style={styles.headerRow}>
              <Text style={styles.title}>Your Bharatpath Score</Text>
              {onShare && score != null ? (
                <Pressable
                  style={({ pressed }) => [styles.shareButton, pressed && styles.buttonPressed]}
                  onPress={onShare}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Share your Bharatpath Card"
                >
                  <ShareNetwork size={16} color="#FFFFFF" weight="bold" />
                </Pressable>
              ) : null}
            </View>

            <View
              style={styles.scoreSection}
              accessible
              accessibilityLabel={score == null ? 'Not scored yet' : `${score} out of ${UI_SCORE_MAX}`}
            >
              <Text style={styles.scoreNumberText}>{score == null ? '-' : shown}</Text>
              <Text style={styles.outOfText}>{score == null ? 'NOT SCORED YET' : `OUT OF ${UI_SCORE_MAX}`}</Text>
              {score == null ? null : (
                <View style={styles.track}>
                  <View style={[styles.marker, { left: `${position * 100}%` }]} />
                </View>
              )}
            </View>

            {score == null ? null : (
              <View style={styles.bandStatusSection}>
                <View style={styles.bandTitleRow}>
                  <Text style={styles.bandTitle}>{bandLabel(band)}</Text>
                  <View style={styles.bandBadge}>
                    <Text style={styles.bandBadgeText}>BAND {reached} OF {SCORE_BANDS.length}</Text>
                  </View>
                </View>
                <View style={styles.bandSegmentsRow}>
                  {SCORE_BANDS.map((row, index) => (
                    <View
                      key={row.code}
                      style={[styles.bandSegment, index < reached ? styles.segmentReached : styles.segmentAhead]}
                    />
                  ))}
                </View>
                <Text style={styles.bandNote}>Employers filter by band</Text>
              </View>
            )}
          </View>

          <View style={styles.whiteSheet}>
            <View style={styles.noteCard}>
              <Text style={styles.noteText}>
                {score == null
                  ? 'Your resume is confirmed, but no Bharatpath Score has been computed yet. Nothing is shown here until there is a real one.'
                  : 'This is the Bharatpath Score employers see, with your band. There is no category breakdown: it is shown as a single value.'}
              </Text>
            </View>
            <Pressable
              style={({ pressed }) => [styles.continueButton, pressed && styles.continuePressed]}
              onPress={onContinue}
              accessibilityRole="button"
            >
              <Text style={styles.continueText}>Continue</Text>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#5F4DB2' },
  safeArea: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  buttonPressed: { opacity: 0.8 },
  topSection: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 32,
    gap: 28,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    flex: 1,
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.8,
    color: '#FFFFFF',
  },
  shareButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 252, 247, 0.26)',
    backgroundColor: 'rgba(255, 252, 247, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreSection: { alignItems: 'center', gap: 8 },
  scoreNumberText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 72,
    lineHeight: 76,
    letterSpacing: -2.6,
    color: '#FFFFFF',
  },
  outOfText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.6,
    color: '#DCD6F4',
  },
  track: {
    width: '100%',
    height: 8,
    marginTop: 16,
    borderRadius: Radii.pill,
    backgroundColor: 'rgba(255, 252, 247, 0.18)',
  },
  marker: {
    position: 'absolute',
    top: -4,
    width: 16,
    height: 16,
    marginLeft: -8,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: '#D4AF37',
  },
  bandStatusSection: { gap: 10 },
  bandTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  bandTitle: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.7,
    color: '#FFFFFF',
  },
  bandBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    backgroundColor: 'rgba(244, 214, 133, 0.16)',
  },
  bandBadgeText: {
    fontFamily: 'GeneralSans-Bold',
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 1,
    color: '#F4D685',
  },
  bandSegmentsRow: { flexDirection: 'row', gap: 4 },
  bandSegment: { flex: 1, height: 5, borderRadius: Radii.pill },
  segmentReached: { backgroundColor: '#F4D685' },
  segmentAhead: { backgroundColor: 'rgba(255, 252, 247, 0.16)' },
  bandNote: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 12,
    lineHeight: 16,
    color: '#DCD6F4',
  },
  whiteSheet: {
    flex: 1,
    backgroundColor: '#FFFCF7',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 40,
    gap: 16,
  },
  noteCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    borderRadius: 20,
    padding: 16,
  },
  noteText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#3A4761',
  },
  continueButton: {
    minHeight: 54,
    borderRadius: Radii.pill,
    backgroundColor: '#5F4DB2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  continuePressed: { backgroundColor: '#4A3E8F' },
  continueText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
});

/**
 * BharatPath - Your Bharatpath Score (2026-12-15)
 *
 * The website's score page, in the app: the score out of 1000, its band and
 * the band strip, the note that there is no breakdown, when it was last
 * computed, and a way on. The app adds one thing the website does not have --
 * the shareable Bharatpath Card -- and links the same two short pages the
 * website has: "Bharatpath Score details" and "Update your resume".
 *
 * The strip is flat, never a red-to-green gauge (design-system §1), and shows
 * where the candidate stands and nothing about the next band: a distance to
 * it would be an explanation of the score.
 */
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { CaretRight, Info, ShieldCheck } from 'phosphor-react-native';
import { TopBar } from '@/components/navigation/TopBar';
import {
  bandLabel,
  getMyScore,
  getScoreScale,
  scoringErrorMessage,
  UI_SCORE_MAX,
  type CandidateScoreResponse,
  type ScoreScaleResponse,
} from '@/services/api/scoring';
import { isTemporaryFailure } from '@/services/profile/signUpProgress';
import {
  bandSegments,
  formatComputedAt,
  missingScore,
  SCORE_NOTE,
  SCORE_PAGE_TITLE,
  SCORE_DETAILS,
  SCORE_IMPROVE,
  scoreRoute,
  type MissingScore,
} from './score-view';

export interface ScoreScreenProps {
  onBack: () => void;
  /** Opens the shareable card for this score. */
  onShare: (score: CandidateScoreResponse) => void;
  onContinue: () => void;
  /** Where to ask for a score, or for a membership. */
  onOpen: (route: string) => void;
  onOpenDetails: () => void;
  onOpenImprove: () => void;
}

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; error: unknown; message: string }
  | { kind: 'ready'; score: CandidateScoreResponse; scale: ScoreScaleResponse | null };

export function ScoreScreen({ onBack, onShare, onContinue, onOpen, onOpenDetails, onOpenImprove }: ScoreScreenProps) {
  const [state, setState] = useState<Load>({ kind: 'loading' });
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    try {
      // The scale only draws the strip; the page is still the score without it.
      const [score, scale] = await Promise.all([getMyScore(), getScoreScale().catch(() => null)]);
      if (request.current === id) setState({ kind: 'ready', score, scale });
    } catch (error) {
      if (request.current === id) {
        const message = scoringErrorMessage(error, 'Could not load your Bharatpath Score.');
        // A dropped connection takes nothing away. A plan that has ended does.
        setState((was) => (was.kind === 'ready' && isTemporaryFailure(error) ? was : { kind: 'error', error, message }));
      }
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        request.current++;
      };
    }, [load]),
  );

  return (
    <View style={styles.root}>
      <StatusBar style="dark" animated />
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <TopBar title={SCORE_PAGE_TITLE} showBack onBackPress={onBack} />
        <ScrollView contentContainerStyle={styles.content}>
          {state.kind === 'loading' ? (
            <View accessibilityLabel="Loading Bharatpath Score" style={styles.center}>
              <ActivityIndicator color="#5F4DB2" />
            </View>
          ) : state.kind === 'ready' && state.score.status === 'READY' && state.score.value != null ? (
            <ReadyScore
              score={state.score}
              value={state.score.value}
              scale={state.scale}
              onShare={() => onShare(state.score)}
              onContinue={onContinue}
              onOpenDetails={onOpenDetails}
              onOpenImprove={onOpenImprove}
            />
          ) : (
            <NoScore
              missing={state.kind === 'error' ? missingScore(null, state.error) : missingScore(state.score.status)}
              reason={state.kind === 'error' ? state.message : undefined}
              onAction={(missing) => {
                if (missing.kind !== 'unavailable') return onOpen(scoreRoute(missing));
                setState({ kind: 'loading' });
                void load();
              }}
            />
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/** `reason` is what the server said, shown when we cannot say more than that. */
function NoScore({ missing, reason, onAction }: {
  missing: MissingScore;
  reason?: string;
  onAction: (missing: MissingScore) => void;
}) {
  return (
    <View style={[styles.card, { alignItems: 'center' }]}>
      <Text style={[styles.cardTitle, { textAlign: 'center' }]}>{missing.title}</Text>
      <Text style={[styles.body, { textAlign: 'center' }]}>
        {(missing.kind === 'unavailable' && reason) || missing.message}
      </Text>
      {missing.action ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onAction(missing)}
          style={[missing.kind === 'unavailable' ? styles.secondaryButton : styles.primaryButton, { alignSelf: 'stretch' }]}
        >
          <Text style={missing.kind === 'unavailable' ? styles.secondaryButtonText : styles.primaryButtonText}>
            {missing.action}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ReadyScore({
  score,
  value,
  scale,
  onShare,
  onContinue,
  onOpenDetails,
  onOpenImprove,
}: {
  score: CandidateScoreResponse;
  value: number;
  scale: ScoreScaleResponse | null;
  onShare: () => void;
  onContinue: () => void;
  onOpenDetails: () => void;
  onOpenImprove: () => void;
}) {
  const computed = formatComputedAt(score.computed_at);
  const segments = scale ? bandSegments(scale, score.band, value) : [];
  return (
    <>
      <View style={styles.hero} accessibilityLabel={`Bharatpath Score ${value} of ${UI_SCORE_MAX}`}>
        <View style={styles.valueRow}>
          <Text style={styles.value}>{value}</Text>
          <Text style={styles.valueMax}>/ {UI_SCORE_MAX}</Text>
        </View>
        <View style={styles.bandRow}>
          <ShieldCheck size={15} color="#F4D685" weight="bold" />
          <Text style={styles.bandText}>{bandLabel(score.band)} band</Text>
        </View>
        {segments.length ? (
          <View style={{ width: '100%', gap: 8 }}>
            <View style={styles.strip}>
              {segments.map((segment) => (
                <View
                  key={segment.band}
                  style={[styles.segment, { backgroundColor: segment.reached ? '#F4D685' : 'rgba(255,252,247,0.18)' }]}
                />
              ))}
            </View>
            <View style={styles.strip}>
              {segments.map((segment) => (
                <Text key={segment.band} style={styles.segmentLabel} numberOfLines={1}>
                  {bandLabel(segment.band)}
                </Text>
              ))}
            </View>
          </View>
        ) : null}
      </View>

      <View style={styles.note}>
        <Info size={16} color="#5F4DB2" weight="bold" />
        <Text style={styles.noteText}>{SCORE_NOTE}</Text>
      </View>
      {computed ? <Text style={styles.small}>Last computed {computed}</Text> : null}

      <Pressable accessibilityRole="button" onPress={onShare} style={styles.primaryButton}>
        <Text style={styles.primaryButtonText}>Share your Bharatpath Card</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onContinue} style={styles.secondaryButton}>
        <Text style={styles.secondaryButtonText}>Continue to home</Text>
      </Pressable>

      <View style={styles.links}>
        <ScoreLink label={SCORE_DETAILS.title} onPress={onOpenDetails} />
        <ScoreLink label={SCORE_IMPROVE.title} onPress={onOpenImprove} />
      </View>
    </>
  );
}

function ScoreLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && { opacity: 0.8 }]}
    >
      <Text style={styles.linkText}>{label}</Text>
      <CaretRight size={16} color="#5F6B80" weight="bold" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFCF7' },
  content: { padding: 20, gap: 14, paddingBottom: 40 },
  center: { paddingVertical: 60, alignItems: 'center' },
  hero: {
    alignItems: 'center',
    gap: 14,
    padding: 24,
    borderRadius: 24,
    backgroundColor: '#5F4DB2',
  },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  value: { fontSize: 64, lineHeight: 70, fontWeight: '800', letterSpacing: -2, color: 'white' },
  valueMax: { fontSize: 18, fontWeight: '500', color: '#E0DBF4' },
  bandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bandText: { fontSize: 13, color: '#E0DBF4' },
  strip: { flexDirection: 'row', gap: 6 },
  segment: { flex: 1, height: 6, borderRadius: 3 },
  segmentLabel: { flex: 1, fontSize: 11, color: '#E0DBF4', textAlign: 'center' },
  note: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    backgroundColor: '#F7F4EC',
  },
  noteText: { flex: 1, fontSize: 14, lineHeight: 21, color: '#3A4761' },
  small: { fontSize: 12, color: '#5F6B80' },
  body: { fontSize: 14, lineHeight: 21, color: '#5F6B80' },
  card: {
    gap: 10,
    padding: 20,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    backgroundColor: 'white',
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0A1931' },
  primaryButton: {
    alignItems: 'center',
    borderRadius: 999,
    backgroundColor: '#5F4DB2',
    paddingVertical: 15,
  },
  primaryButtonText: { fontSize: 15, fontWeight: '600', color: 'white' },
  secondaryButton: {
    alignSelf: 'stretch',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#DDD6C7',
    backgroundColor: 'white',
    paddingVertical: 14,
  },
  secondaryButtonText: { fontSize: 15, fontWeight: '600', color: '#0A1931' },
  links: { gap: 8, marginTop: 6 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    backgroundColor: 'white',
  },
  linkText: { flex: 1, fontSize: 15, fontWeight: '600', color: '#0A1931' },
});

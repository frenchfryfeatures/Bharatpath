import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { CandidateCard } from './CandidateCard';
import { TopBar } from '@/components/navigation/TopBar';
import {
  bandLabel,
  getMyScore,
  scoringErrorMessage,
  type CandidateScoreResponse,
} from '@/services/api/scoring';
import { isTemporaryFailure } from '@/services/profile/signUpProgress';
import {
  missingScore,
  SCORE_PAGE_TITLE,
  scoreRoute,
  type MissingScore,
} from './score-view';

export interface ScoreScreenProps {
  onBack: () => void;
  /** Where to ask for a score, or for a membership. */
  onOpen: (route: string) => void;
}

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; error: unknown; message: string }
  | { kind: 'ready'; score: CandidateScoreResponse };

export function ScoreScreen({ onBack, onOpen }: ScoreScreenProps) {
  const [state, setState] = useState<Load>({ kind: 'loading' });
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    try {
      const score = await getMyScore();
      if (request.current === id) setState({ kind: 'ready', score });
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

  if (state.kind === 'ready' && state.score.status === 'READY' && state.score.value != null) {
    return (
      <CandidateCard
        scoreNum={state.score.value}
        band={bandLabel(state.score.band) || 'Emerging'}
        onBack={onBack}
      />
    );
  }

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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFCF7' },
  content: { padding: 20, gap: 14, paddingBottom: 40 },
  center: { paddingVertical: 60, alignItems: 'center' },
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
});

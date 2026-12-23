import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ArrowLeft, CaretDown, CaretUp, Sparkle, WarningCircle } from 'phosphor-react-native';
import { describeFact, getResumeImport, savePrimaryResume, type ResumeImport } from '@/services/api/career';
import { confirmResumeVersion, getResumeScoringWindow, type ResumeScoringWindow } from '@/services/api/resume';
import { PAID_STEP, paidStep } from '@/services/profile/resumeStatus';
import { logger } from '@/utils/logger';

/**
 * The step after paying. Asking for the score is the main button, because it is
 * what was paid for and nobody can apply without one; it used to be a small
 * "Save and score" under "Save and continue" (2026-12-22). Saving alone stays a
 * choice, and the note says what a score costs.
 */
export function PaidScoringScreen({
  versionId,
  onConfirmed,
  onContinue,
  onBack,
}: {
  versionId: string;
  onContinue: () => void;
  onConfirmed: (confirmedAt: string) => void;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState<ResumeImport | null>(null);
  const [allowance, setAllowance] = useState<ResumeScoringWindow | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showChanges, setShowChanges] = useState(false);

  useEffect(() => {
    let active = true;
    setReview(null);
    setLoadFailed(false);
    getResumeImport(versionId)
      .then((value) => { if (active) setReview(value); })
      .catch(() => { if (active) setLoadFailed(true); });
    // Only words depend on this: the server decides when the score is asked for.
    getResumeScoringWindow()
      .then((value) => { if (active) setAllowance(value); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [versionId, attempt]);

  const offer = paidStep(allowance);
  const changes = Object.entries(review?.changes ?? {});

  const start = async (score: boolean) => {
    if (!review) return;
    setBusy(true);
    setError('');
    logger.step('PaidScoringScreen', `Saving resume version ${versionId}`, { score });
    try {
      await savePrimaryResume(versionId, review.revision);
      if (!score) return onContinue();
      const result = await confirmResumeVersion(versionId);
      logger.step('PaidScoringScreen', `Resume version confirmed: ${versionId}`, result);
      onConfirmed(result.confirmed_at);
    } catch (failure) {
      logger.error('PaidScoringScreen', `Failed to confirm resume version ${versionId}`, failure);
      setError(
        failure instanceof Error
          ? failure.message
          : 'Scoring could not start. Confirm your membership is active and try again.',
      );
      setAttempt((i) => i + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.screen}>
      <StatusBar style="dark" animated />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.icon}>
          <Sparkle size={30} color="#5F4DB2" weight="fill" />
        </View>
        <Text style={styles.title}>{PAID_STEP.title}</Text>
        <Text style={styles.subtitle}>{PAID_STEP.message}</Text>
        {review && !review.readable ? <Text style={styles.note}>{PAID_STEP.unreadable}</Text> : null}
        {review?.readable && changes.length > 0 ? (
          <View style={styles.changes}>
            <Pressable
              style={styles.changesToggle}
              onPress={() => setShowChanges((open) => !open)}
              accessibilityRole="button"
              accessibilityState={{ expanded: showChanges }}
            >
              <Text style={styles.changesTitle}>{PAID_STEP.changes}</Text>
              {showChanges
                ? <CaretUp size={16} color="#0A1931" weight="bold" />
                : <CaretDown size={16} color="#0A1931" weight="bold" />}
            </Pressable>
            {showChanges ? changes.map(([key, value]) => {
              const before = describeFact(value.before);
              return (
                <View key={key} style={styles.change}>
                  <Text style={styles.changeName}>{key.replace(/_/g, ' ')}</Text>
                  {before === 'None' ? null : <Text style={styles.changeText}>Before · {before}</Text>}
                  <Text style={styles.changeText}>
                    {before === 'None' ? '' : 'After · '}{describeFact(value.after)}
                  </Text>
                </View>
              );
            }) : null}
          </View>
        ) : null}
        {error || loadFailed ? (
          <View style={styles.error} accessibilityRole="alert">
            <WarningCircle size={18} color="#993A22" weight="fill" />
            <Text style={styles.errorText}>
              {error || 'We could not load your resume. Check your connection and try again.'}
            </Text>
          </View>
        ) : null}
        <Text style={styles.note}>{offer.note}</Text>
        <Pressable
          style={[styles.primary, (busy || (!review && !loadFailed)) && styles.disabled]}
          disabled={busy || (!review && !loadFailed)}
          accessibilityRole="button"
          onPress={() => (review ? void start(offer.canScore) : setAttempt((i) => i + 1))}
        >
          {busy || (!review && !loadFailed)
            ? <ActivityIndicator color="#FFFFFF" />
            : (
              <Text style={styles.primaryText}>
                {!review ? 'Try again' : offer.canScore ? PAID_STEP.score : PAID_STEP.save}
              </Text>
            )}
        </Pressable>
        {offer.canScore && review ? (
          <View>
            <Pressable
              style={styles.back}
              disabled={busy}
              accessibilityRole="button"
              onPress={() => void start(false)}
            >
              <Text style={styles.backText}>{PAID_STEP.skip}</Text>
            </Pressable>
            <Text style={[styles.note, styles.centred]}>{PAID_STEP.skipNote}</Text>
          </View>
        ) : null}
        <Pressable
          style={styles.back}
          onPress={onBack}
          disabled={busy}
          accessibilityRole="button"
        >
          <ArrowLeft size={18} color="#0A1931" weight="bold" />
          <Text style={styles.backText}>Back to review</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFCF7' },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 24,
    gap: 18,
  },
  note: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 19,
    color: '#5F6B80',
  },
  centred: { textAlign: 'center' },
  changes: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
  },
  changesToggle: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  changesTitle: {
    flex: 1,
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    lineHeight: 20,
    color: '#0A1931',
  },
  change: { paddingBottom: 14, gap: 2 },
  changeName: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 13,
    lineHeight: 18,
    color: '#0A1931',
    textTransform: 'capitalize',
  },
  changeText: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 13,
    lineHeight: 19,
    color: '#3A4761',
  },
  disabled: { opacity: 0.6 },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 28,
    lineHeight: 34,
    color: '#0A1931',
  },
  subtitle: {
    fontFamily: 'GeneralSans-Regular',
    fontSize: 15,
    lineHeight: 23,
    color: '#3A4761',
  },
  error: {
    flexDirection: 'row',
    gap: 10,
    borderRadius: 14,
    backgroundColor: '#FCEDE9',
    padding: 14,
  },
  errorText: {
    flex: 1,
    fontFamily: 'GeneralSans-Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#8F3B3B',
  },
  primary: {
    minHeight: 54,
    borderRadius: 28,
    backgroundColor: '#5F4DB2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontFamily: 'GeneralSans-Semibold',
    fontSize: 16,
    color: '#FFFFFF',
  },
  back: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  backText: {
    fontFamily: 'GeneralSans-Medium',
    fontSize: 14,
    color: '#0A1931',
  },
});

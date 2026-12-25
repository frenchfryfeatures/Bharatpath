import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  ArrowCounterClockwise,
  CheckCircle,
  Clock,
  Microphone,
  Square,
  Sparkle,
  UploadSimple,
  WarningCircle,
} from 'phosphor-react-native';
import { useInterviewSession } from '@/hooks/useInterviewSession';
import { Radii } from '@/theme/tokens';
import { VideoInterviewScreen } from './VideoInterviewScreen';
import { formatQuestionPrompt, formatTime } from '@/utils/interviewText';
import { QuestionAudioPlayer } from '@/components/interview/QuestionAudioPlayer';
import { StudentAudioPlayer } from '@/components/interview/StudentAudioPlayer';
import { InterviewerThinkingAnimation } from '@/components/interview/InterviewerThinkingAnimation';

interface Props {
  sessionId: string;
}

export function InterviewSessionScreen({ sessionId }: Props) {
  const router = useRouter();
  const interview = useInterviewSession(sessionId);
  const {
    session,
    loading,
    busy,
    saveStage,
    clipUri,
    durationMs,
    error,
    planEnded,
    seePlans,
    finishing,
    current,
    questionAudioOffered,
    questionHeard,
    savedCount,
    totalQuestions,
    allStored,
    isDone,
    maxDurationMs,
    isRecording,
    record,
    stop,
    retake,
    send,
    finish,
  } = interview;

  // Pulse animation for recording ring
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    if (isRecording) {
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.25,
            duration: 800,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1.0,
            duration: 800,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();
    } else {
      pulseAnim.setValue(1);
    }
    return () => loop?.stop();
  }, [pulseAnim, isRecording]);

  // The same interview with the camera on. Turning it off clears `camera`, and
  // the interview carries on here with the answer being recorded untouched.
  // The website build has no video interview yet.
  if (session?.camera && Platform.OS !== 'web') {
    return <VideoInterviewScreen interview={interview} camera={session.camera} />;
  }

  const progressPercent = totalQuestions > 0 ? (savedCount / totalQuestions) * 100 : 0;
  const timeFormatted = formatTime(interview.elapsedMs);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safe}>
      {/* Header bar */}
      <View style={styles.header}>
        <Pressable onPress={interview.leave} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Back">
          <ArrowLeft size={20} color="#0A1931" weight="bold" />
        </Pressable>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerEyebrow}>
            {current ? `QUESTION ${current.index + 1} OF ${totalQuestions}` : 'MOCK INTERVIEW'}
          </Text>
          {session ? (
            <Text style={styles.headerSubtitle}>
              {savedCount} of {totalQuestions} answers saved
            </Text>
          ) : null}
        </View>
        <View style={styles.headerRightSpacer} />
      </View>

      {/* Progress meter bar */}
      <View style={styles.meterContainer}>
        <View style={[styles.meterFill, { width: `${progressPercent}%` }]} />
      </View>

      {/* Main Content Area */}
      {busy ? (
        <View style={styles.centerContainer}>
          <InterviewerThinkingAnimation
            questionNumber={current ? current.index + 2 : undefined}
            stage={saveStage}
          />
        </View>
      ) : loading || (!session && !error) ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#5F4DB2" />
          <Text style={styles.loadingText}>Loading your interview session…</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {!session ? (
            <View style={[styles.card, styles.centerCard]}>
              <WarningCircle size={44} color="#993A22" weight="fill" />
              <Text style={styles.doneTitle}>
                {planEnded ? 'Your membership is not active' : 'Interview unavailable'}
              </Text>
              <Text style={styles.doneSubtitle}>{error}</Text>
              <Pressable
                style={({ pressed }) => [styles.primaryBtn, styles.mt16, pressed && styles.btnPressed]}
                onPress={planEnded ? seePlans : interview.reload}
                accessibilityRole="button"
              >
                <Text style={styles.primaryBtnText}>{planEnded ? 'See membership plans' : 'Try again'}</Text>
              </Pressable>
            </View>
          ) : current ? (
            <View style={styles.card}>
              {/* Question text */}
              <Text style={styles.questionPrompt}>{formatQuestionPrompt(current.prompt)}</Text>

              {questionAudioOffered && (
                <QuestionAudioPlayer
                  key={`${sessionId}-${current.index}`}
                  sessionId={sessionId}
                  index={current.index}
                  autoPlay={!questionHeard}
                />
              )}

              {/* Status chips */}
              <View style={styles.chipRow}>
                <View style={styles.chipNeutral}>
                  <Clock size={12} color="#5F6B80" weight="bold" />
                  <Text style={styles.chipTextNeutral}>{current.preparation_seconds}s to prepare</Text>
                </View>
                <View style={styles.chipWaiting}>
                  <Microphone size={12} color="#5F4DB2" weight="bold" />
                  <Text style={styles.chipTextWaiting}>Up to {current.answer_seconds}s to answer</Text>
                </View>
              </View>

              {/* Recording Box */}
              <View style={styles.recordingBox}>
                {isRecording ? (
                  <>
                    <View style={styles.pulsingMicWrapper}>
                      <Animated.View
                        style={[
                          styles.pulsingMicHalo,
                          { transform: [{ scale: pulseAnim }] },
                        ]}
                      />
                      <View style={styles.pulsingMicCore}>
                        <Microphone size={24} color="#FFFFFF" weight="fill" />
                      </View>
                    </View>

                    <Text style={styles.recordingStatusTitle}>Recording in progress. Speak clearly.</Text>
                    <Text style={styles.recordingTimerText}>
                      {timeFormatted} / {formatTime(maxDurationMs)}
                    </Text>

                    <Pressable
                      style={({ pressed }) => [styles.stopBtn, pressed && styles.btnPressed]}
                      onPress={stop}
                    >
                      <Square size={14} color="#0A1931" weight="fill" />
                      <Text style={styles.stopBtnText}>Stop recording</Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <View style={styles.idleMicCircle}>
                      <Microphone size={24} color="#5F4DB2" weight="fill" />
                    </View>
                    <Text style={styles.recordingHint}>
                      {clipUri ? 'Happy with it? Save, or record again.' : 'Press record when you are ready.'}
                    </Text>

                    {!clipUri && (
                      <Pressable
                        style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                        onPress={record}
                        disabled={busy}
                      >
                        <Microphone size={18} color="#FFFFFF" weight="fill" />
                        <Text style={styles.primaryBtnText}>Record answer</Text>
                      </Pressable>
                    )}
                  </>
                )}
              </View>

              {/* Recorded Audio Review & Actions */}
              {clipUri && !isRecording && (
                <View style={styles.reviewSection}>
                  <StudentAudioPlayer src={clipUri} knownDurationMs={durationMs} label="your answer" />

                  <View style={styles.actionButtonsRow}>
                    <Pressable
                      style={({ pressed }) => [styles.outlineBtn, pressed && styles.btnPressed]}
                      onPress={retake}
                      disabled={busy}
                    >
                      <ArrowCounterClockwise size={16} color="#0A1931" weight="bold" />
                      <Text style={styles.outlineBtnText}>Record again</Text>
                    </Pressable>

                    <Pressable
                      style={({ pressed }) => [
                        styles.primaryBtn,
                        styles.flex1,
                        pressed && styles.btnPressed,
                      ]}
                      onPress={() => void send()}
                      disabled={busy}
                    >
                      <UploadSimple size={18} color="#FFFFFF" weight="bold" />
                      <Text style={styles.primaryBtnText}>Save</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          ) : isDone ? (
            <View style={[styles.card, styles.centerCard]}>
              <CheckCircle size={44} color="#1F6B45" weight="fill" />
              <Text style={styles.doneTitle}>Interview completed</Text>
              <Text style={styles.doneSubtitle}>
                Nice work. Your performance report and feedback appear in your interview history.
              </Text>
              <Pressable
                style={({ pressed }) => [styles.primaryBtn, styles.mt16, pressed && styles.btnPressed]}
                onPress={() => router.replace({ pathname: '/interview-report', params: { sessionId } })}
              >
                <Text style={styles.primaryBtnText}>View interview report</Text>
              </Pressable>
            </View>
          ) : allStored ? (
            <View style={[styles.card, styles.centerCard]}>
              <CheckCircle size={44} color="#5F4DB2" weight="fill" />
              <Text style={styles.doneTitle}>All answers saved</Text>
              <Text style={styles.doneSubtitle}>Finish to complete the session and submit for evaluation.</Text>
              <Pressable
                style={({ pressed }) => [
                  styles.primaryBtn,
                  styles.mt16,
                  finishing && styles.disabled,
                  pressed && styles.btnPressed,
                ]}
                onPress={finish}
                disabled={finishing}
              >
                {finishing ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Finish interview</Text>
                )}
              </Pressable>
            </View>
          ) : (
            <View style={[styles.card, styles.centerCard]}>
              <Sparkle size={36} color="#5F4DB2" weight="fill" />
              <Text style={styles.doneTitle}>Your next question is ready</Text>
              <Text style={styles.doneSubtitle}>Tap below to retrieve the next adaptive question from the AI interviewer.</Text>
              <Pressable
                style={({ pressed }) => [styles.primaryBtn, styles.mt16, pressed && styles.btnPressed]}
                onPress={interview.askForNext}
              >
                <Text style={styles.primaryBtnText}>Get next question</Text>
              </Pressable>
            </View>
          )}

          {/* Error Banner */}
          {session && error && (
            <View style={styles.errorBanner}>
              <WarningCircle size={18} color="#993A22" weight="fill" />
              <Text style={styles.errorText}>{error}</Text>
              {planEnded ? (
                <Text accessibilityRole="button" onPress={seePlans} style={styles.plansLink}>See membership plans</Text>
              ) : null}
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}



const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#FFFCF7',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: Radii.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrap: {
    alignItems: 'center',
  },
  headerEyebrow: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0A1931',
    letterSpacing: 0.8,
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#5F6B80',
    fontWeight: '500',
    marginTop: 2,
  },
  headerRightSpacer: {
    width: 38,
  },
  meterContainer: {
    height: 5,
    backgroundColor: '#EBE5D8',
    width: '100%',
  },
  meterFill: {
    height: '100%',
    backgroundColor: '#5F4DB2',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.card,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E7E0D4',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  centerCard: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 20,
    textAlign: 'center',
  },
  questionPrompt: {
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 28,
    color: '#0A1931',
    letterSpacing: -0.3,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  chipNeutral: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F1EFE9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  chipTextNeutral: {
    fontSize: 11,
    fontWeight: '600',
    color: '#5F6B80',
  },
  chipWaiting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F2EFFB',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  chipTextWaiting: {
    fontSize: 11,
    fontWeight: '600',
    color: '#5F4DB2',
  },
  recordingBox: {
    marginTop: 20,
    backgroundColor: '#F7F4EC',
    borderRadius: Radii.tile,
    paddingHorizontal: 16,
    paddingVertical: 24,
    alignItems: 'center',
    gap: 12,
  },
  idleMicCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  pulsingMicWrapper: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulsingMicHalo: {
    position: 'absolute',
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(239, 68, 68, 0.25)',
  },
  pulsingMicCore: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingStatusTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0A1931',
  },
  recordingTimerText: {
    fontSize: 13,
    fontFamily: 'SpaceMono-Bold',
    color: '#DC2626',
  },
  recordingHint: {
    fontSize: 13,
    color: '#5F6B80',
    textAlign: 'center',
    fontWeight: '500',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#5F4DB2',
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: Radii.pill,
    shadowColor: '#5F4DB2',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  stopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: Radii.pill,
    marginTop: 4,
  },
  stopBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0A1931',
  },
  reviewSection: {
    marginTop: 16,
    gap: 14,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E7E0D4',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: Radii.pill,
  },
  outlineBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0A1931',
  },
  flex1: {
    flex: 1,
  },
  btnPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.97 }],
  },
  disabled: {
    opacity: 0.55,
  },
  mt16: {
    marginTop: 16,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  spinnerCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#F1EAF7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  busyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#0A1931',
    textAlign: 'center',
  },
  busySubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: '#3A4761',
    textAlign: 'center',
  },
  busyMuted: {
    fontSize: 12,
    color: '#5F6B80',
    textAlign: 'center',
    marginTop: 4,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#5F6B80',
    marginTop: 8,
  },
  doneTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#0A1931',
    marginTop: 10,
    textAlign: 'center',
  },
  doneSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: '#5F6B80',
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 10,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FDF2F0',
    borderWidth: 1,
    borderColor: '#F8D7D2',
    padding: 14,
    borderRadius: Radii.card,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
    color: '#993A22',
  },
  plansLink: {
    paddingVertical: 6,
    fontSize: 13,
    fontWeight: '600',
    color: '#5F4DB2',
  },
});
